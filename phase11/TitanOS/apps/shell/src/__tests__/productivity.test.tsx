import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getEventBus } from '@titan/core-event-bus';
import { TitanAPI, registerTitanModule, titanModuleRegistry } from '@titan/sdk';
import { useWindowStore, useWorkspaceStore } from '@titan/state';
import type { TitanEvent } from '@titan/types';
import { MonacoEditor } from '../components/notepad/MonacoEditor';
import { NotepadView } from '../views/NotepadView';
import { StickyNotesView } from '../views/StickyNotesView';
import { commandService } from '../services/command-service';
import { registerSdkModules } from '../services/sdk-modules';
import { searchService } from '../services/search-service';
import { getNotesService, initNotesService } from '../services/notes-service';
import {
  getStickyNotesService,
  initStickyNotesService,
} from '../services/sticky-notes-service';
import { AUTOSAVE_DELAY_MS, useNotesStore } from '../stores/notes-store';
import { useStickyStore } from '../stores/sticky-store';
import { renderWithProviders } from '../test/harness';

/**
 * Phase 7 productivity acceptance (016-MVP-Implementation-Roadmap):
 * Notepad (Monaco, File Save, Autosave, Search Notes) and Sticky Notes
 * (Create, Edit, Delete, Pin, Colour) over the Phase 3 repositories,
 * with persistent notes as the acceptance criterion. The jsdom runtime
 * is Node-backed, so the SQLite WASM engine opens and these tests run
 * against the real database, the real FTS5 search and the real
 * repositories - the same flow the desktop host uses.
 */

/** Monaco is mocked: the loader behavior is driven per-test. */
const monacoState = vi.hoisted(() => ({
  loadImpl: (): Promise<unknown> => Promise.reject(new Error('Monaco unavailable')),
}));

vi.mock('../components/notepad/monaco-loader', () => ({
  loadMonaco: () => monacoState.loadImpl(),
  monacoThemeForDocument: (): string => 'titan-light',
  formatToLanguage: (format: string): string => format.toLowerCase(),
}));

/** A faithful minimal IStandaloneCodeEditor for the ready-path tests. */
function makeFakeMonaco() {
  const listeners: Array<() => void> = [];
  const commands: Array<() => void> = [];
  const edits: Array<{ source: string; text: string | undefined }> = [];
  let modelValue = '';
  const editor = {
    onDidChangeModelContent: (callback: () => void) => {
      listeners.push(callback);
      return { dispose: () => undefined };
    },
    addCommand: (_keybinding: number, handler: () => void) => {
      commands.push(handler);
    },
    getModel: () => ({
      getValue: () => modelValue,
      getFullModelRange: () => ({ startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 }),
    }),
    executeEdits: (source: string, operations: Array<{ text: string }>) => {
      edits.push({ source, text: operations[0]?.text });
      modelValue = operations[0]?.text ?? modelValue;
    },
    pushUndoStop: () => undefined,
    dispose: () => undefined,
  };
  return {
    monaco: {
      editor: {
        create: (_container: HTMLElement, options: { value: string }) => {
          modelValue = options.value;
          return editor;
        },
        defineTheme: () => undefined,
        setTheme: () => undefined,
      },
      // KeyMod/KeyCode are top-level monaco exports.
      KeyMod: { CtrlCmd: 2048 },
      KeyCode: { KeyS: 49 },
    },
    listeners,
    commands,
    edits,
    setModelValue: (value: string) => {
      modelValue = value;
    },
  };
}

/** Boot the real notes + sticky platforms over the jsdom SQLite engine. */
async function startPlatform(): Promise<void> {
  await initNotesService();
  await initStickyNotesService();
}

/** Capture bus events of one type for assertions. */
function captureEvents(...types: string[]): { events: TitanEvent[]; stop: () => void } {
  const events: TitanEvent[] = [];
  const handler = (event: TitanEvent): void => {
    if (types.includes(event.type)) events.push(event);
  };
  const bus = getEventBus();
  for (const type of types) bus.subscribe(type, handler);
  return {
    events,
    stop: () => {
      for (const type of types) bus.unsubscribe(type, handler);
    },
  };
}

beforeEach(() => {
  useWorkspaceStore.getState().createWorkspace('Test Workspace');
});

afterEach(() => {
  vi.useRealTimers();
});

describe('notes platform (Phase 7: File Save, Autosave, Search)', () => {
  it('boots over SQLite (persisted) and loads the note list', async () => {
    await startPlatform();
    const service = getNotesService();
    expect(service).not.toBeNull();
    expect(service!.persisted).toBe(true);

    await useNotesStore.getState().createNote('First note');
    await useNotesStore.getState().createNote('Second note');
    const store = useNotesStore.getState();
    expect(store.notes).toHaveLength(2);
    expect(store.loaded).toBe(true);
    // Newest first (updated_at DESC, 007 section 28).
    expect(store.notes[0]?.title).toBe('Second note');
  });

  it('createNote publishes NOTE_CREATED on the shared bus', async () => {
    await startPlatform();
    const capture = captureEvents('NOTE_CREATED');
    await act(async () => {
      await useNotesStore.getState().createNote('Bus note');
    });
    expect(capture.events).toHaveLength(1);
    expect(capture.events[0]?.source).toBe('notes-service');
    expect(capture.events[0]?.payload).toMatchObject({
      noteId: useNotesStore.getState().notes[0]?.id,
      title: 'Bus note',
    });
    capture.stop();
  });

  it('edits mark the draft dirty, autosave writes after the debounce and publishes NOTE_UPDATED', async () => {
    vi.useFakeTimers();
    await startPlatform();
    const capture = captureEvents('NOTE_UPDATED');
    await act(async () => {
      await useNotesStore.getState().createNote('Autosave note');
    });
    const noteId = useNotesStore.getState().activeNoteId!;

    act(() => {
      useNotesStore.getState().editContent('The first draft');
    });
    expect(useNotesStore.getState().saveStatus).toBe('dirty');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    });
    expect(useNotesStore.getState().saveStatus).toBe('saved');
    expect(useNotesStore.getState().savedAt).not.toBeNull();
    expect(useNotesStore.getState().notes[0]?.content).toBe('The first draft');

    const service = getNotesService()!;
    expect((await service.getNote(noteId))?.content).toBe('The first draft');
    expect(capture.events).toHaveLength(1);
    expect(capture.events[0]?.payload).toMatchObject({ noteId });
    capture.stop();
  });

  it('switching notes flushes a dirty draft first - no lost keystrokes', async () => {
    vi.useFakeTimers();
    await startPlatform();
    await act(async () => {
      await useNotesStore.getState().createNote('Note A');
      await useNotesStore.getState().createNote('Note B');
    });
    const [first, second] = useNotesStore.getState().notes;
    await act(async () => {
      await useNotesStore.getState().selectNote(first!.id);
    });

    act(() => {
      useNotesStore.getState().editContent('last second edit');
    });
    // Switch before the 800 ms debounce elapses.
    await act(async () => {
      await useNotesStore.getState().selectNote(second!.id);
    });

    const service = getNotesService()!;
    expect((await service.getNote(first!.id))?.content).toBe('last second edit');
    expect(useNotesStore.getState().activeNoteId).toBe(second!.id);
    expect(useNotesStore.getState().saveStatus).toBe('idle');
  });

  it('content changes append version snapshots and publish NOTE_VERSION_CREATED', async () => {
    await startPlatform();
    const capture = captureEvents('NOTE_VERSION_CREATED');
    const service = getNotesService()!;
    const created = await service.createNote({ title: 'Versioned', format: 'MD' });
    await service.saveNote(created.id, { content: 'v2 content' });
    await service.saveNote(created.id, { content: 'v3 content' });

    const versions = await service.getVersions(created.id);
    expect(versions.map((version) => version.version)).toEqual([1, 2, 3]);
    expect(capture.events).toHaveLength(2);
    expect(capture.events[1]?.payload).toMatchObject({ noteId: created.id, version: 3 });
    capture.stop();
  });

  it('saveNow patches only the changed fields', async () => {
    await startPlatform();
    const capture = captureEvents('NOTE_UPDATED');
    const service = getNotesService()!;
    const created = await service.createNote({ title: 'Patch me', format: 'TXT' });
    await act(async () => {
      await useNotesStore.getState().refresh(service);
      await useNotesStore.getState().selectNote(created.id);
    });
    act(() => {
      useNotesStore.getState().editTitle('Patched title');
    });
    await act(async () => {
      await useNotesStore.getState().saveNow();
    });

    const saved = await service.getNote(created.id);
    expect(saved?.title).toBe('Patched title');
    expect(saved?.content).toBe(created.content);
    expect(useNotesStore.getState().saveStatus).toBe('saved');
    // Only the title changed: no NOTE_VERSION_CREATED (content untouched).
    expect(capture.events).toHaveLength(1);
    capture.stop();
  });

  it('an empty title saves as "Untitled" instead of failing validation', async () => {
    vi.useFakeTimers();
    await startPlatform();
    await act(async () => {
      await useNotesStore.getState().createNote('Named note');
    });
    act(() => {
      useNotesStore.getState().editTitle('   ');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    });
    expect(useNotesStore.getState().saveStatus).toBe('saved');
    expect(useNotesStore.getState().notes[0]?.title).toBe('Untitled');
  });

  it('searchNotes filters by content through SQLite FTS5', async () => {
    await startPlatform();
    const service = getNotesService()!;
    await service.createNote({
      title: 'Quarterly planning',
      format: 'TXT',
      content: 'alpha bravo charlie',
    });
    await service.createNote({
      title: 'Grocery list',
      format: 'TXT',
      content: 'delta echo foxtrot',
    });

    await act(async () => {
      await useNotesStore.getState().searchNotes('bravo');
    });
    expect(useNotesStore.getState().searchResults?.map((note) => note.title)).toEqual([
      'Quarterly planning',
    ]);

    // An empty query clears the filter.
    await act(async () => {
      await useNotesStore.getState().searchNotes('   ');
    });
    expect(useNotesStore.getState().searchResults).toBeNull();
  });

  it('deleteNote removes the note from the list, publish NOTE_DELETED, and restore brings it back', async () => {
    await startPlatform();
    const capture = captureEvents('NOTE_DELETED');
    const service = getNotesService()!;
    const created = await service.createNote({ title: 'Doomed', format: 'TXT' });
    await act(async () => {
      await useNotesStore.getState().refresh(service);
    });
    await act(async () => {
      await useNotesStore.getState().deleteNote(created.id);
    });
    expect(useNotesStore.getState().notes).toHaveLength(0);
    expect(capture.events).toHaveLength(1);
    // Soft delete: hidden from list, restorable (004 section 9).
    expect(await service.getNote(created.id)).toBeNull();
    const restored = await service.restoreNote(created.id);
    expect(restored?.id).toBe(created.id);
    capture.stop();
  });
});

describe('MonacoEditor (Phase 7: Monaco)', () => {
  it('degrades to a real textarea when Monaco cannot load - editing and autosave keep working', async () => {
    monacoState.loadImpl = (): Promise<never> =>
      Promise.reject(new Error('workers unavailable'));
    await startPlatform();
    await act(async () => {
      await useNotesStore.getState().createNote('Fallback note');
    });

    renderWithProviders(<NotepadView />);
    const textarea = await screen.findByTestId('notepad-fallback-editor');
    expect(screen.queryByTestId('notepad-monaco-editor')).toBeNull();

    await act(async () => {
      fireEvent.change(textarea, { target: { value: 'typed in the fallback' } });
    });
    expect(useNotesStore.getState().draftContent).toBe('typed in the fallback');
    expect(useNotesStore.getState().saveStatus).toBe('dirty');
  });

  it('loads Monaco, renders ready and propagates editor changes into the store', async () => {
    const fake = makeFakeMonaco();
    monacoState.loadImpl = () => Promise.resolve(fake.monaco);
    await startPlatform();
    await act(async () => {
      await useNotesStore.getState().createNote('Monaco note');
    });

    renderWithProviders(<NotepadView />);
    const surface = await screen.findByTestId('notepad-monaco-editor');
    await waitFor(() => expect(surface.getAttribute('data-editor-state')).toBe('ready'));
    expect(screen.queryByTestId('notepad-fallback-editor')).toBeNull();

    // Simulate typing: the model changes, the listeners fire, the store
    // receives the value (the same path the real editor takes).
    act(() => {
      fake.setModelValue('typed through monaco');
      for (const listener of fake.listeners) listener();
    });
    expect(useNotesStore.getState().draftContent).toBe('typed through monaco');
    expect(useNotesStore.getState().saveStatus).toBe('dirty');
  });

  it('syncs external value changes into the model but never rewrites emitted values', async () => {
    const fake = makeFakeMonaco();
    monacoState.loadImpl = () => Promise.resolve(fake.monaco);
    const onChange = vi.fn();
    const editorFor = (value: string) => (
      <MonacoEditor value={value} language="plaintext" ariaLabel="Editor" onChange={onChange} />
    );

    // MonacoEditor consumes no providers: a plain render keeps the tree
    // stable across rerenders (the same editor instance is kept).
    const view = render(editorFor('initial'));
    await waitFor(() =>
      expect(screen.getByTestId('notepad-monaco-editor').getAttribute('data-editor-state')).toBe(
        'ready',
      ),
    );

    // Same value (the controlled round-trip): no model write, cursor safe.
    view.rerender(editorFor('initial'));
    expect(fake.edits).toHaveLength(0);

    // External value change (note switch, restore): one model write.
    view.rerender(editorFor('replaced'));
    expect(fake.edits).toHaveLength(1);
    expect(fake.edits[0]?.text).toBe('replaced');
  });

  it('binds Ctrl/Cmd+S to onSave (016: File Save)', async () => {
    const fake = makeFakeMonaco();
    monacoState.loadImpl = () => Promise.resolve(fake.monaco);
    const onSave = vi.fn();

    renderWithProviders(
      <MonacoEditor
        value="x"
        language="plaintext"
        ariaLabel="Editor"
        onChange={vi.fn()}
        onSave={onSave}
      />,
    );
    await waitFor(() =>
      expect(screen.getByTestId('notepad-monaco-editor').getAttribute('data-editor-state')).toBe(
        'ready',
      ),
    );
    expect(fake.commands).toHaveLength(1);
    act(() => {
      fake.commands[0]!();
    });
    expect(onSave).toHaveBeenCalledTimes(1);
  });
});

describe('NotepadView (rendered app)', () => {
  it('renders the rail, editor and status bar; search drives the list', async () => {
    monacoState.loadImpl = (): Promise<never> => Promise.reject(new Error('no monaco'));
    await startPlatform();
    const service = getNotesService()!;
    await service.createNote({ title: 'Roadmap', format: 'MD', content: 'ship phase seven' });
    await service.createNote({ title: 'Reading', format: 'TXT', content: 'ship of theseus' });
    await act(async () => {
      await useNotesStore.getState().refresh(service);
    });

    renderWithProviders(<NotepadView />);
    expect(screen.getByTestId('notepad-view')).toBeDefined();
    // The first (newest) note auto-opens.
    expect(useNotesStore.getState().activeNoteId).toBe(useNotesStore.getState().notes[0]?.id);
    expect((await screen.findByTestId('notepad-fallback-editor') as HTMLTextAreaElement).value).toBe(
      'ship of theseus',
    );

    // FTS5 search narrows the rail and reports the result count.
    await act(async () => {
      fireEvent.change(screen.getByTestId('notepad-search'), { target: { value: 'phase seven' } });
    });
    await waitFor(() => {
      expect(screen.getAllByTestId('notepad-note-item')).toHaveLength(1);
    });
    expect(screen.getByTestId('notepad-note-item').textContent).toContain('Roadmap');
  });

  it('creates a note from the New note button and reports word count', async () => {
    monacoState.loadImpl = (): Promise<never> => Promise.reject(new Error('no monaco'));
    await startPlatform();
    renderWithProviders(<NotepadView />);

    await act(async () => {
      fireEvent.click(screen.getByTestId('notepad-new-note'));
    });
    expect(useNotesStore.getState().notes).toHaveLength(1);
    expect(useNotesStore.getState().notes[0]?.title).toBe('Untitled');

    const textarea = await screen.findByTestId('notepad-fallback-editor');
    await act(async () => {
      fireEvent.change(textarea, { target: { value: 'one two three four' } });
    });
    expect(screen.getByTestId('notepad-word-count').textContent).toContain('4 words');
  });
});

describe('Sticky Notes platform (Phase 7: Create, Edit, Delete, Pin, Colour)', () => {
  it('boots over SQLite and the board loads pinned-first', async () => {
    await startPlatform();
    const service = getStickyNotesService();
    expect(service).not.toBeNull();
    expect(service!.persisted).toBe(true);

    const first = await service!.createSticky({ title: 'Plain', color: 'yellow' });
    const pinned = await service!.createSticky({ title: 'Important', color: 'blue' });
    await service!.saveSticky(pinned.id, { pinned: true });
    await act(async () => {
      await useStickyStore.getState().refresh(service!);
    });
    const board = useStickyStore.getState().board;
    expect(board.map((sticky) => sticky.id)).toEqual([pinned.id, first.id]);
  });

  it('renders the board, creates a sticky from the toolbar and edits its content', async () => {
    await startPlatform();
    renderWithProviders(<StickyNotesView />);

    await act(async () => {
      fireEvent.click(screen.getByTestId('sticky-new'));
    });
    expect(screen.getByTestId('sticky-card')).toBeDefined();
    expect(useStickyStore.getState().board).toHaveLength(1);

    // Content edits commit on blur (016: Edit).
    const content = screen.getByTestId('sticky-card-content');
    await act(async () => {
      fireEvent.change(content, { target: { value: 'buy oat milk' } });
      fireEvent.blur(content);
    });
    expect(useStickyStore.getState().board[0]?.content).toBe('buy oat milk');
  });

  it('pin toggles reorder the board and update the toolbar count', async () => {
    await startPlatform();
    const service = getStickyNotesService()!;
    await service.createSticky({ title: 'A', color: 'yellow' });
    const pinned = await service.createSticky({ title: 'B', color: 'yellow' });
    await act(async () => {
      await useStickyStore.getState().refresh(service);
    });

    renderWithProviders(<StickyNotesView />);
    expect(screen.getByText('0 pinned')).toBeDefined();

    await act(async () => {
      fireEvent.click(within(screen.getByLabelText('Sticky note B')).getByTestId('sticky-pin'));
    });
    // The pinned sticky (B) surfaces first, the badge counts it.
    await waitFor(() => expect(useStickyStore.getState().board[0]?.id).toBe(pinned.id));
    await waitFor(() => expect(screen.getByText('1 pinned')).toBeDefined());
  });

  it('colour changes persist through the palette', async () => {
    await startPlatform();
    const service = getStickyNotesService()!;
    await service.createSticky({ title: 'Colour me', color: 'yellow' });
    await act(async () => {
      await useStickyStore.getState().refresh(service);
    });

    renderWithProviders(<StickyNotesView />);
    await act(async () => {
      fireEvent.click(screen.getByTestId('sticky-color-purple'));
    });
    const stickyId = useStickyStore.getState().board[0]!.id;
    await waitFor(() => expect(useStickyStore.getState().board[0]?.color).toBe('purple'));
    expect(
      (await getStickyNotesService()!.loadBoard()).find((entry) => entry.id === stickyId)?.color,
    ).toBe('purple');
  });

  it('move and resize persist the desktop geometry', async () => {
    await startPlatform();
    const service = getStickyNotesService()!;
    const created = await service.createSticky({ title: 'Geometry', color: 'green' });
    await act(async () => {
      await useStickyStore.getState().refresh(service);
    });

    await act(async () => {
      await useStickyStore.getState().moveSticky(created.id, 320, 180);
      await useStickyStore.getState().resizeSticky(created.id, 360, 300);
    });
    const board = await service.loadBoard();
    expect(board[0]?.positionX).toBe(320);
    expect(board[0]?.positionY).toBe(180);
    expect(board[0]?.width).toBe(360);
    expect(board[0]?.height).toBe(300);
  });

  it('delete removes the sticky from the board (hard delete)', async () => {
    await startPlatform();
    const service = getStickyNotesService()!;
    await service.createSticky({ title: 'Ephemeral', color: 'pink' });
    await act(async () => {
      await useStickyStore.getState().refresh(service);
    });

    renderWithProviders(<StickyNotesView />);
    await act(async () => {
      fireEvent.click(screen.getByTestId('sticky-delete'));
    });
    expect(useStickyStore.getState().board).toHaveLength(0);
    expect(await service.loadBoard()).toHaveLength(0);
  });
});

describe('TitanAPI.notes + global search + commands (integration surface)', () => {
  it('exposes the notes module over TitanAPI (003 section 18)', async () => {
    await startPlatform();
    registerSdkModules(getEventBus());

    const created = await TitanAPI.notes.create({ title: 'API note', format: 'TXT' });
    expect(created?.title).toBe('API note');

    const listed = await TitanAPI.notes.list();
    expect(listed.some((note) => note.id === created?.id)).toBe(true);

    const hit = await TitanAPI.notes.search('API note');
    expect(hit.map((note) => note.id)).toContain(created?.id);

    const removed = await TitanAPI.notes.remove(created!.id);
    expect(removed.ok).toBe(true);
    expect(await TitanAPI.notes.get(created!.id)).toBeNull();
  });

  it('unregistered consumers still learn notes shipped in Phase 7 (registry wiring)', () => {
    // The module registry knows 'notes' is live after registerSdkModules ran
    // in the previous test; registering again is a no-op (idempotent).
    registerSdkModules(getEventBus());
    expect(titanModuleRegistry.has('notes')).toBe(true);
    // The module registered by this file's SDK wiring is the shell's.
    const notes = (TitanAPI as unknown as { notes: unknown }).notes;
    expect(notes).toBeDefined();
    // Sanity: registerTitanModule still guards duplicates.
    expect(() => registerTitanModule('notes', {})).toThrow(/already registered/);
  });

  it('global search finds notes and opens the Notepad with the note selected', async () => {
    await startPlatform();
    const service = getNotesService()!;
    await service.createNote({ title: 'Giraffe habitat', format: 'TXT', content: 'savanna' });
    await act(async () => {
      await useNotesStore.getState().refresh(service);
    });

    const results = searchService.search('Giraffe', ['notes']);
    expect(results).toHaveLength(1);
    expect(results[0]?.title).toBe('Giraffe habitat');

    act(() => {
      results[0]!.action();
    });
    expect(useWindowStore.getState().isAppOpen('titan.notepad')).toBe(true);
    expect(useNotesStore.getState().activeNoteId).toBe(results[0]?.id);
  });

  it('the productivity commands open both apps from the palette', async () => {
    const opened: string[] = [];
    const unsubscribe = useWindowStore.subscribe((state) => {
      for (const tab of state.root.type === 'pane' ? state.root.tabs : []) {
        if (!opened.includes(tab.appId)) opened.push(tab.appId);
      }
    });

    expect(commandService.execute('app:open-notepad', { source: 'ui' }).ok).toBe(true);
    expect(commandService.execute('app:open-sticky-notes', { source: 'ui' }).ok).toBe(true);
    unsubscribe();

    expect(opened).toContain('titan.notepad');
    expect(opened).toContain('titan.sticky-notes');
  });
});
