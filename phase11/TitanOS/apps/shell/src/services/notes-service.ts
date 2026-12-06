/**
 * notes-service - the Notepad's persistence and event surface (Phase 7,
 * 016 Productivity Applications / 004-Database-Spec notes tables).
 *
 * App -> Service -> Repository -> Database (007 section 2): the Notepad
 * view and store never touch storage directly; this service owns the
 * NotesPort swap point - SqliteNotesPort over the Phase 3
 * NoteRepository (soft delete, version history, FTS5 search) when the
 * database is available, InMemoryNotesPort otherwise, so a persistence
 * failure degrades the notepad to in-session notes without bricking
 * it. Mutations publish the 005 note event catalog on the shared bus.
 */
import type {
  CreateNoteInput,
  Note,
  NoteFormat,
  NoteVersion,
  UpdateNoteInput,
} from '@titan/types';
import { getEventBus } from '@titan/core-event-bus';
import { createTitanId } from '@titan/state';
import { getLogger } from '@titan/logging';
import type { NoteRepository, Page } from '@titan/infrastructure-database';
import { getShellDatabase } from './database-service';
import { useNotesStore } from '../stores/notes-store';

const log = getLogger('notes-service');

/** Storage boundary the notepad consumes (the swap point). */
export interface NotesPort {
  list(): Promise<readonly Note[]>;
  findById(id: string): Promise<Note | null>;
  create(input: CreateNoteInput): Promise<Note>;
  update(id: string, patch: UpdateNoteInput): Promise<Note | null>;
  remove(id: string): Promise<void>;
  restore(id: string): Promise<Note | null>;
  search(query: string): Promise<readonly Note[]>;
  versions(noteId: string): Promise<readonly NoteVersion[]>;
}

/** Phase 3 NoteRepository adapter (SQLite: FTS5 search, versions, soft delete). */
class SqliteNotesPort implements NotesPort {
  constructor(private readonly repository: NoteRepository) {}

  async list(): Promise<readonly Note[]> {
    const page: Page<Note> = await this.repository.findNotes({}, { page: 1, pageSize: 100 });
    return page.items;
  }

  async findById(id: string): Promise<Note | null> {
    return this.repository.findById(id);
  }

  async create(input: CreateNoteInput): Promise<Note> {
    return this.repository.createNote(input);
  }

  async update(id: string, patch: UpdateNoteInput): Promise<Note | null> {
    return this.repository.updateNote(id, patch);
  }

  async remove(id: string): Promise<void> {
    return this.repository.deleteNote(id);
  }

  async restore(id: string): Promise<Note | null> {
    return this.repository.restoreNote(id);
  }

  async search(query: string): Promise<readonly Note[]> {
    const trimmed = query.trim();
    if (trimmed.length === 0) return this.list();
    const page: Page<Note> = await this.repository.searchNotes(trimmed, { page: 1, pageSize: 100 });
    return page.items;
  }

  async versions(noteId: string): Promise<readonly NoteVersion[]> {
    return this.repository.getVersions(noteId);
  }
}

/** In-memory fallback port (no database: notes live for this session). */
class InMemoryNotesPort implements NotesPort {
  private readonly notes = new Map<string, Note>();
  private readonly history = new Map<string, NoteVersion[]>();

  async list(): Promise<readonly Note[]> {
    return [...this.notes.values()]
      .filter((note) => note.deletedAt === null)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async findById(id: string): Promise<Note | null> {
    const note = this.notes.get(id);
    return note && note.deletedAt === null ? note : null;
  }

  async create(input: CreateNoteInput): Promise<Note> {
    const now = Date.now();
    const note: Note = {
      id: input.id,
      title: input.title,
      content: input.content,
      format: input.format,
      folderId: input.folderId ?? null,
      tags: input.tags ?? [],
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
    this.notes.set(note.id, note);
    this.history.set(note.id, [
      { id: `${note.id}:v1`, noteId: note.id, version: 1, content: note.content, createdAt: now },
    ]);
    return note;
  }

  async update(id: string, patch: UpdateNoteInput): Promise<Note | null> {
    const current = this.notes.get(id);
    if (!current || current.deletedAt !== null) return null;
    const next: Note = { ...current, ...patch, updatedAt: Date.now() };
    this.notes.set(id, next);
    if (patch.content !== undefined && patch.content !== current.content) {
      const history = this.history.get(id) ?? [];
      const version = history.length + 1;
      history.push({ id: `${id}:v${String(version)}`, noteId: id, version, content: next.content, createdAt: Date.now() });
      this.history.set(id, history);
    }
    return next;
  }

  async remove(id: string): Promise<void> {
    const current = this.notes.get(id);
    if (current) this.notes.set(id, { ...current, deletedAt: Date.now() });
  }

  async restore(id: string): Promise<Note | null> {
    const current = this.notes.get(id);
    if (!current) return null;
    const restored: Note = { ...current, deletedAt: null, updatedAt: Date.now() };
    this.notes.set(id, restored);
    return restored;
  }

  async search(query: string): Promise<readonly Note[]> {
    const needle = query.trim().toLowerCase();
    const live = await this.list();
    if (needle.length === 0) return live;
    return live.filter(
      (note) =>
        note.title.toLowerCase().includes(needle) ||
        note.content.toLowerCase().includes(needle),
    );
  }

  async versions(noteId: string): Promise<readonly NoteVersion[]> {
    return this.history.get(noteId) ?? [];
  }
}

export interface NotesServiceRuntime {
  readonly port: NotesPort;
  readonly persisted: boolean;
  listNotes(): Promise<readonly Note[]>;
  searchNotes(query: string): Promise<readonly Note[]>;
  getNote(id: string): Promise<Note | null>;
  getVersions(noteId: string): Promise<readonly NoteVersion[]>;
  createNote(input: { title: string; format: NoteFormat; content?: string }): Promise<Note>;
  saveNote(id: string, patch: UpdateNoteInput): Promise<Note | null>;
  deleteNote(id: string): Promise<void>;
  restoreNote(id: string): Promise<Note | null>;
}

let service: NotesServiceRuntime | null = null;
let servicePromise: Promise<NotesServiceRuntime> | null = null;

/**
 * Initialize the notes platform (boot stage, 008 section 3). Resolves
 * the port over the Phase 3 repositories and loads the note list into
 * the store so the Notepad opens instantly. Idempotent.
 */
export async function initNotesService(): Promise<NotesServiceRuntime> {
  if (service) return service;
  if (servicePromise) return servicePromise;
  servicePromise = (async () => {
    const database = await getShellDatabase();
    const port: NotesPort = database ? new SqliteNotesPort(database.notes) : new InMemoryNotesPort();
    if (!database) {
      log.warn('notes will not persist (no database)');
    }
    const runtime: NotesServiceRuntime = {
      port,
      persisted: database !== null,
      listNotes: () => port.list(),
      searchNotes: (query) => port.search(query),
      getNote: (id) => port.findById(id),
      getVersions: (noteId) => port.versions(noteId),
      createNote: async ({ title, format, content }) => {
        const note = await port.create({
          id: createTitanId('note'),
          title,
          content: content ?? '',
          format,
        });
        getEventBus().publish(
          'NOTE_CREATED',
          { noteId: note.id, title: note.title, format: note.format },
          { source: 'notes-service' },
        );
        return note;
      },
      saveNote: async (id, patch) => {
        const before = (await port.versions(id)).length;
        const saved = await port.update(id, patch);
        if (!saved) return null;
        getEventBus().publish(
          'NOTE_UPDATED',
          { noteId: saved.id, title: saved.title, format: saved.format },
          { source: 'notes-service' },
        );
        const versions = await port.versions(id);
        const latest = versions[versions.length - 1];
        if (versions.length > before && latest) {
          getEventBus().publish(
            'NOTE_VERSION_CREATED',
            { noteId: saved.id, version: latest.version },
            { source: 'notes-service' },
          );
        }
        return saved;
      },
      deleteNote: async (id) => {
        await port.remove(id);
        getEventBus().publish('NOTE_DELETED', { noteId: id }, { source: 'notes-service' });
      },
      restoreNote: async (id) => {
        const restored = await port.restore(id);
        if (restored) {
          getEventBus().publish(
            'NOTE_UPDATED',
            { noteId: restored.id, title: restored.title, format: restored.format },
            { source: 'notes-service' },
          );
        }
        return restored;
      },
    };
    service = runtime;
    await useNotesStore.getState().refresh(runtime);
    log.info('notes platform started', { persisted: database !== null });
    return service;
  })();
  return servicePromise;
}

/** The running notes service (null before initNotesService resolves). */
export function getNotesService(): NotesServiceRuntime | null {
  return service;
}

/** Test seam: drop the service and the store state. */
export function resetNotesServiceForTests(): void {
  service = null;
  servicePromise = null;
  useNotesStore.getState().reset();
}
