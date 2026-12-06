import { create } from 'zustand';
import type { Note, NoteFormat } from '@titan/types';
import type { NotesServiceRuntime } from '../services/notes-service';

/** Autosave debounce window (016 Phase 7: Autosave) in milliseconds. */
export const AUTOSAVE_DELAY_MS = 800;

/** Lifecycle of the active note's pending changes. */
export type NoteSaveStatus = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

/**
 * notesStore - the reactive surface for the Notepad app (016 Phase 7:
 * Monaco + File Save + Autosave + Search). Mutations go through the
 * notes service (persistence + the 005 note event catalog); the store
 * owns the active note's draft and the debounced autosave timer, so
 * the editor never writes to SQLite on every keystroke. Switching
 * notes flushes a pending draft first - keystrokes are never dropped.
 */
export interface NotesState {
  readonly notes: readonly Note[];
  readonly activeNoteId: string | null;
  /** Draft title/content/format of the active note (the editor's truth). */
  readonly draftTitle: string;
  readonly draftContent: string;
  readonly draftFormat: NoteFormat;
  readonly saveStatus: NoteSaveStatus;
  readonly savedAt: number | null;
  readonly saveError: string | null;
  /** Non-empty when the search box drives the note list (FTS5). */
  readonly searchQuery: string;
  readonly searchResults: readonly Note[] | null;
  readonly loaded: boolean;
  readonly error: string | null;
  /** Wired by refresh(); drives the autosave timer. */
  readonly service: NotesServiceRuntime | null;
  /** Load the note list from the service (boot + after operations). */
  refresh(service: NotesServiceRuntime): Promise<void>;
  selectNote(id: string): Promise<void>;
  createNote(title?: string): Promise<void>;
  editTitle(title: string): void;
  editContent(content: string): void;
  editFormat(format: NoteFormat): void;
  /** Write the draft now (Ctrl+S, autosave timer, note switch). */
  saveNow(): Promise<void>;
  deleteNote(id: string): Promise<void>;
  /** Full-text search (SQLite FTS5); an empty query clears the filter. */
  searchNotes(query: string): Promise<void>;
  reset(): void;
}

/** Module-level autosave timer so drafts survive store re-renders. */
let autosaveTimer: ReturnType<typeof setTimeout> | null = null;

export function cancelAutosaveTimer(): void {
  if (autosaveTimer) clearTimeout(autosaveTimer);
  autosaveTimer = null;
}

export const useNotesStore = create<NotesState>()((set, get) => ({
  notes: [],
  activeNoteId: null,
  draftTitle: '',
  draftContent: '',
  draftFormat: 'TXT',
  saveStatus: 'idle',
  savedAt: null,
  saveError: null,
  searchQuery: '',
  searchResults: null,
  loaded: false,
  error: null,
  service: null,

  refresh: async (service) => {
    try {
      const notes = await service.listNotes();
      set({ notes, loaded: true, service, error: null });
    } catch (error) {
      set({
        loaded: true,
        service,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  },

  selectNote: async (id) => {
    // A dirty draft must not be lost when the user switches notes.
    if (get().saveStatus === 'dirty') {
      await get().saveNow();
    }
    const note = get().notes.find((entry) => entry.id === id);
    if (!note) return;
    cancelAutosaveTimer();
    set({
      activeNoteId: note.id,
      draftTitle: note.title,
      draftContent: note.content,
      draftFormat: note.format,
      saveStatus: 'idle',
      saveError: null,
    });
  },

  createNote: async (title) => {
    const service = get().service;
    if (!service) return;
    try {
      const note = await service.createNote({
        title: title && title.trim().length > 0 ? title.trim() : 'Untitled',
        format: get().draftFormat,
      });
      set({
        notes: [note, ...get().notes],
        activeNoteId: note.id,
        draftTitle: note.title,
        draftContent: note.content,
        saveStatus: 'idle',
        saveError: null,
        error: null,
      });
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    }
  },

  editTitle: (title) => {
    if (get().activeNoteId === null) return;
    set({ draftTitle: title, saveStatus: 'dirty', saveError: null });
    scheduleAutosave();
  },

  editContent: (content) => {
    if (get().activeNoteId === null) return;
    set({ draftContent: content, saveStatus: 'dirty', saveError: null });
    scheduleAutosave();
  },

  editFormat: (format) => {
    if (get().activeNoteId === null) return;
    set({ draftFormat: format, saveStatus: 'dirty', saveError: null });
    scheduleAutosave();
  },

  saveNow: async () => {
    const state = get();
    const { service, activeNoteId, draftTitle, draftContent, draftFormat } = state;
    if (!service || !activeNoteId || state.saveStatus === 'saving') return;
    const note = state.notes.find((entry) => entry.id === activeNoteId);
    if (!note) return;
    cancelAutosaveTimer();
    // The schema requires a non-empty title; a cleared title saves as
    // "Untitled" instead of silently keeping the previous title.
    const nextTitle = draftTitle.trim().length > 0 ? draftTitle.trim() : 'Untitled';
    set({ saveStatus: 'saving', saveError: null });
    try {
      const saved = await service.saveNote(activeNoteId, {
        ...(nextTitle !== note.title ? { title: nextTitle } : {}),
        ...(draftContent !== note.content ? { content: draftContent } : {}),
        ...(draftFormat !== note.format ? { format: draftFormat } : {}),
      });
      const merged: Note = saved ?? { ...note, title: nextTitle };
      set({
        notes: [merged, ...get().notes.filter((entry) => entry.id !== merged.id)].sort(
          (a, b) => b.updatedAt - a.updatedAt,
        ),
        draftTitle: merged.title,
        saveStatus: 'saved',
        savedAt: Date.now(),
        saveError: null,
      });
    } catch (error) {
      set({
        saveStatus: 'error',
        saveError: error instanceof Error ? error.message : String(error),
      });
    }
  },

  deleteNote: async (id) => {
    const service = get().service;
    if (!service) return;
    try {
      await service.deleteNote(id);
      const remaining = get().notes.filter((entry) => entry.id !== id);
      const wasActive = get().activeNoteId === id;
      cancelAutosaveTimer();
      if (wasActive) {
        const next = remaining[0] ?? null;
        set({
          notes: remaining,
          activeNoteId: next?.id ?? null,
          draftTitle: next?.title ?? '',
          draftContent: next?.content ?? '',
          draftFormat: next?.format ?? 'TXT',
          saveStatus: 'idle',
          saveError: null,
          error: null,
        });
      } else {
        set({ notes: remaining, error: null });
      }
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    }
  },

  searchNotes: async (query) => {
    const service = get().service;
    const trimmed = query.trim();
    set({ searchQuery: query });
    if (!service || trimmed.length === 0) {
      set({ searchResults: null });
      return;
    }
    try {
      const results = await service.searchNotes(trimmed);
      set({ searchResults: results, error: null });
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    }
  },

  reset: () => {
    cancelAutosaveTimer();
    set({
      notes: [],
      activeNoteId: null,
      draftTitle: '',
      draftContent: '',
      draftFormat: 'TXT',
      saveStatus: 'idle',
      savedAt: null,
      saveError: null,
      searchQuery: '',
      searchResults: null,
      loaded: false,
      error: null,
      service: null,
    });
  },
}));

/** Schedule the debounced autosave write (016 Phase 7: Autosave). */
function scheduleAutosave(): void {
  if (autosaveTimer) clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(() => {
    autosaveTimer = null;
    void useNotesStore.getState().saveNow();
  }, AUTOSAVE_DELAY_MS);
}
