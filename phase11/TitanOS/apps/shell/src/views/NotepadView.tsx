import { useEffect } from 'react';
import { FilePlus2, Search, Trash2 } from 'lucide-react';
import type { NoteFormat } from '@titan/types';
import { Badge, Button, Panel } from '@titan/ui';
import { MonacoEditor } from '../components/notepad/MonacoEditor';
import { formatToLanguage } from '../components/notepad/monaco-loader';
import { useNotesStore } from '../stores/notes-store';

const NOTE_FORMATS: readonly NoteFormat[] = ['TXT', 'MD', 'JSON', 'HTML', 'YAML', 'XML'];

function formatTimestamp(epochMs: number): string {
  return new Date(epochMs).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * NotepadView - the Notepad productivity app (016 Phase 7: Monaco,
 * File Save, Autosave, Search Notes). The left rail lists and
 * full-text-searches notes over the Phase 3 NoteRepository (SQLite
 * FTS5); the editing surface is the Monaco Editor with a plain
 * textarea fallback, a debounced autosave (016: Autosave) and an
 * explicit Ctrl/Cmd+S save. All writes flow through the notes store ->
 * notes service -> NoteRepository (007 section 2).
 */
export function NotepadView() {
  const notes = useNotesStore((state) => state.notes);
  const activeNoteId = useNotesStore((state) => state.activeNoteId);
  const draftTitle = useNotesStore((state) => state.draftTitle);
  const draftContent = useNotesStore((state) => state.draftContent);
  const draftFormat = useNotesStore((state) => state.draftFormat);
  const saveStatus = useNotesStore((state) => state.saveStatus);
  const savedAt = useNotesStore((state) => state.savedAt);
  const saveError = useNotesStore((state) => state.saveError);
  const searchQuery = useNotesStore((state) => state.searchQuery);
  const searchResults = useNotesStore((state) => state.searchResults);
  const error = useNotesStore((state) => state.error);

  const selectNote = useNotesStore((state) => state.selectNote);
  const createNote = useNotesStore((state) => state.createNote);
  const editTitle = useNotesStore((state) => state.editTitle);
  const editContent = useNotesStore((state) => state.editContent);
  const editFormat = useNotesStore((state) => state.editFormat);
  const saveNow = useNotesStore((state) => state.saveNow);
  const deleteNote = useNotesStore((state) => state.deleteNote);
  const searchNotes = useNotesStore((state) => state.searchNotes);

  // First visit with notes present but nothing selected: open the newest.
  useEffect(() => {
    if (useNotesStore.getState().activeNoteId === null && notes.length > 0) {
      void selectNote(notes[0]!.id);
    }
  }, [notes, selectNote]);

  const listItems = searchResults ?? notes;
  const activeNote = notes.find((note) => note.id === activeNoteId) ?? null;
  const words = draftContent.trim().length === 0 ? 0 : draftContent.trim().split(/\s+/).length;
  const searching = searchQuery.trim().length > 0;

  const saveStatusText =
    saveStatus === 'saving'
      ? 'Saving…'
      : saveStatus === 'dirty'
        ? 'Unsaved changes'
        : saveStatus === 'error'
          ? 'Save failed — press Ctrl+S to retry'
          : saveStatus === 'saved' && savedAt !== null
            ? `All changes saved · ${formatTimestamp(savedAt)}`
            : 'All changes saved';

  return (
    <div
      data-testid="notepad-view"
      className="flex h-full w-full overflow-hidden"
      onKeyDown={(event) => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
          event.preventDefault();
          void saveNow();
        }
      }}
    >
      {/* Note rail: search (FTS5) + list + new note */}
      <aside
        aria-label="Notes list"
        className="flex w-72 shrink-0 flex-col border-r border-border bg-card"
      >
        <div className="border-b border-border p-3">
          <div className="relative">
            <Search
              size={13}
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
            />
            <input
              type="search"
              aria-label="Search notes"
              placeholder="Search notes…"
              data-testid="notepad-search"
              value={searchQuery}
              onChange={(event) => void searchNotes(event.target.value)}
              onKeyDown={(event) => {
                // Enter opens the best FTS5 hit (first result).
                if (event.key === 'Enter' && searchResults && searchResults.length > 0) {
                  void selectNote(searchResults[0]!.id);
                }
              }}
              className="h-8 w-full rounded-md border border-border bg-background pl-7 pr-2 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
          <Button
            size="sm"
            className="mt-2 w-full"
            data-testid="notepad-new-note"
            onClick={() => void createNote()}
          >
            <FilePlus2 size={14} /> New note
          </Button>
        </div>

        <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
          {listItems.length === 0 ? (
            <p
              data-testid="notepad-list-empty"
              className="px-3 py-6 text-center text-xs text-muted-foreground"
            >
              {searching ? 'No notes match this search.' : 'No notes yet — create one above.'}
            </p>
          ) : (
            <ul className="flex flex-col">
              {listItems.map((note) => (
                <li key={note.id}>
                  <button
                    type="button"
                    data-testid="notepad-note-item"
                    data-note-id={note.id}
                    onClick={() => void selectNote(note.id)}
                    className={`flex w-full flex-col gap-0.5 border-b border-border px-3 py-2.5 text-left transition-colors ${
                      note.id === activeNoteId ? 'bg-accent' : 'hover:bg-accent/50'
                    }`}
                  >
                    <span className="flex w-full items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-xs font-medium text-foreground">
                        {note.title}
                      </span>
                      <Badge variant="outline" className="shrink-0 text-[9px]">
                        {note.format}
                      </Badge>
                    </span>
                    <span className="flex w-full items-center justify-between gap-2 text-[10px] text-muted-foreground">
                      <span className="min-w-0 flex-1 truncate">
                        {note.content.trim().length === 0 ? 'Empty note' : note.content.trim()}
                      </span>
                      <span className="shrink-0">{formatTimestamp(note.updatedAt)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <p className="border-t border-border px-3 py-2 text-[10px] text-muted-foreground">
          {searching
            ? `${searchResults?.length ?? 0} result${searchResults?.length === 1 ? '' : 's'} for "${searchQuery.trim()}"`
            : `${notes.length} note${notes.length === 1 ? '' : 's'} · SQLite FTS5 search`}
        </p>
      </aside>

      {/* Editing surface */}
      <div className="flex min-w-0 flex-1 flex-col">
        {activeNote === null ? (
          <div className="flex h-full w-full items-center justify-center p-6">
            <Panel className="max-w-sm p-6 text-center" data-testid="notepad-empty-state">
              <h2 className="text-sm font-semibold text-foreground">No note open</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                {notes.length > 0
                  ? 'Pick a note from the list, or start a new one.'
                  : 'Create your first note — it persists to the TitanOS database.'}
              </p>
              <Button size="sm" className="mt-3" onClick={() => void createNote()}>
                <FilePlus2 size={14} /> Create note
              </Button>
            </Panel>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2 border-b border-border bg-card px-3 py-2">
              <input
                aria-label="Note title"
                data-testid="notepad-title"
                value={draftTitle}
                onChange={(event) => editTitle(event.target.value)}
                className="h-8 min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-2 text-sm font-medium text-foreground outline-none hover:border-border focus:border-border focus:ring-2 focus:ring-ring"
              />
              <select
                aria-label="Note format"
                data-testid="notepad-format"
                value={draftFormat}
                onChange={(event) => editFormat(event.target.value as NoteFormat)}
                className="h-8 shrink-0 rounded-md border border-border bg-background px-2 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
              >
                {NOTE_FORMATS.map((format) => (
                  <option key={format} value={format}>
                    {format}
                  </option>
                ))}
              </select>
              <Button
                size="sm"
                variant="outline"
                data-testid="notepad-save"
                disabled={saveStatus === 'saving'}
                onClick={() => void saveNow()}
              >
                Save now
              </Button>
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Delete ${activeNote.title}`}
                data-testid="notepad-delete"
                onClick={() => void deleteNote(activeNote.id)}
                className="text-destructive hover:bg-destructive/10 hover:text-destructive"
              >
                <Trash2 size={14} />
              </Button>
            </div>

            <div className="min-h-0 flex-1 p-3">
              <MonacoEditor
                value={draftContent}
                language={formatToLanguage(draftFormat)}
                ariaLabel={`Content of ${activeNote.title}`}
                onChange={editContent}
                onSave={() => void saveNow()}
              />
            </div>

            <div className="flex items-center gap-3 border-t border-border bg-card px-3 py-1.5 text-[10px] text-muted-foreground">
              <span
                data-testid="notepad-save-status"
                className={saveStatus === 'error' ? 'text-destructive' : undefined}
              >
                {saveStatusText}
              </span>
              {saveError ? (
                <span className="truncate text-destructive" data-testid="notepad-save-error">
                  {saveError}
                </span>
              ) : null}
              <span data-testid="notepad-word-count" className="ml-auto shrink-0">
                {words} {words === 1 ? 'word' : 'words'} · {draftContent.length} chars
              </span>
              <span className="shrink-0">Autosave · 800 ms</span>
            </div>
          </>
        )}

        {error ? (
          <p className="border-t border-destructive/30 bg-destructive/5 px-3 py-1 text-[10px] text-destructive" data-testid="notepad-error">
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}
