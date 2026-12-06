import { beforeEach, describe, expect, it } from 'vitest';
import { DatabaseClient } from '../client';
import { MIGRATIONS } from '../migrations/registry';
import { NodeSqliteDriver } from '../provider/node-driver';
import { StaticKeyProvider } from '../crypto/cipher';
import { InMemoryAuditSink } from './audit';
import { UserRepository } from './user_repository';
import { WorkspaceRepository } from './workspace_repository';
import { NoteRepository } from './note_repository';
import { StickyNoteRepository } from './sticky_note_repository';
import { DashboardRepository } from './dashboard_repository';
import { SqliteSessionStorage } from '../adapters/session-storage';
import { SqliteStateStorage } from '../adapters/state-storage';
import { MAX_PAGE_SIZE } from './pagination';
import type { WorkspaceSession } from '@titan/types';

const TEST_KEY = new Uint8Array(32).fill(11);
const audit = new InMemoryAuditSink();
let client: DatabaseClient;
let users: UserRepository;
let workspaces: WorkspaceRepository;
let notes: NoteRepository;
let stickies: StickyNoteRepository;
let dashboards: DashboardRepository;

beforeEach(async () => {
  client = await DatabaseClient.open({
    createDriver: () => new NodeSqliteDriver({ file: ':memory:' }),
    migrations: MIGRATIONS,
    databaseName: 'repo-test',
    keyProvider: new StaticKeyProvider(TEST_KEY),
  });
  users = new UserRepository(client, audit);
  workspaces = new WorkspaceRepository(client, audit);
  notes = new NoteRepository(client, audit);
  stickies = new StickyNoteRepository(client, audit);
  dashboards = new DashboardRepository(client, audit);
  audit.clear();
});

function sessionFixture(workspaceId: string): WorkspaceSession {
  return {
    workspaceId,
    root: {
      id: 'pane_1',
      type: 'pane',
      tabs: [
        { id: 'tab_1', windowId: 'win_1', appId: 'titan.welcome', title: 'Welcome', openedAt: 1 },
        { id: 'tab_2', windowId: 'win_2', appId: 'titan.settings', title: 'Settings', openedAt: 2 },
      ],
      activeTabId: 'tab_1',
    },
    floatingWindows: [],
    focusedPaneId: 'pane_1',
    savedAt: Date.now(),
  };
}

describe('UserRepository (007 section 20)', () => {
  it('seeds, reads and updates the local account', async () => {
    expect(await users.getUser()).toBeNull();
    const seeded = await users.ensureUser({
      id: 'user_1',
      username: 'ray',
      email: 'ray@titanos.dev',
      displayName: 'Ray',
      avatar: null,
      createdAt: 1,
      updatedAt: 1,
    });
    expect(seeded.id).toBe('user_1');
    expect((await users.getUser())?.username).toBe('ray');

    const updated = await users.updateUser({ displayName: 'Ray Titan' });
    expect(updated?.displayName).toBe('Ray Titan');
    expect((await users.getUser())?.displayName).toBe('Ray Titan');
    // ensureUser is idempotent.
    await users.ensureUser({ ...seeded, username: 'other' });
    expect((await users.getUser())?.username).toBe('ray');
  });

  it('encrypts settings values at rest and decrypts on read (004 section 12)', async () => {
    await users.setSetting('titan.api.key', 'super-secret-value', 'credentials');
    // Raw column is encrypted - not readable without the envelope.
    const rawRow = client.get('SELECT value FROM settings WHERE key = ?', ['titan.api.key']);
    expect(String(rawRow?.value)).not.toContain('super-secret-value');
    expect(String(rawRow?.value).startsWith('enc:v1:')).toBe(true);

    expect(await users.getSetting('titan.api.key')).toBe('super-secret-value');
    expect(await users.getSetting('missing.key')).toBeNull();

    await users.setSetting('titan.api.key', 'rotated', 'credentials');
    expect(await users.getSetting('titan.api.key')).toBe('rotated');
    expect((await users.listSettings('credentials')).length).toBe(1);

    await users.deleteSetting('titan.api.key');
    expect(await users.getSetting('titan.api.key')).toBeNull();
  });

  it('serves settings through the zustand state-storage adapter', async () => {
    const storage = new SqliteStateStorage(users);
    expect(await storage.getItem('titan.settings')).toBeNull();
    await storage.setItem('titan.settings', JSON.stringify({ theme: 'dark' }));
    expect(JSON.parse((await storage.getItem('titan.settings')) ?? '{}')).toEqual({ theme: 'dark' });
    await storage.removeItem('titan.settings');
    expect(await storage.getItem('titan.settings')).toBeNull();
  });
});

describe('WorkspaceRepository (007 section 21)', () => {
  it('creates, reads, updates and deletes workspaces', async () => {
    workspaces.createWorkspace({
      id: 'ws_1',
      name: 'Default',
      description: '',
      theme: 'titan-dark',
      createdAt: 1,
      updatedAt: 1,
    });
    workspaces.createWorkspace({
      id: 'ws_2',
      name: 'Research',
      description: 'lab',
      theme: 'titan-light',
      createdAt: 2,
      updatedAt: 2,
    });

    expect(workspaces.listWorkspaces().map((workspace) => workspace.id)).toEqual(['ws_1', 'ws_2']);
    expect(workspaces.getWorkspace('ws_1')?.name).toBe('Default');

    workspaces.updateWorkspace('ws_1', { name: 'Renamed', theme: 'titan-light' });
    expect(workspaces.getWorkspace('ws_1')?.name).toBe('Renamed');
    expect(workspaces.getWorkspace('ws_1')?.theme).toBe('titan-light');

    workspaces.deleteWorkspace('ws_1');
    expect(workspaces.getWorkspace('ws_1')).toBeNull();
    expect(workspaces.listWorkspaces()).toHaveLength(1);
  });

  it('persists sessions with derived opened-app summaries and restores them', () => {
    workspaces.createWorkspace({
      id: 'ws_1',
      name: 'Default',
      description: '',
      theme: 'titan-dark',
      createdAt: 1,
      updatedAt: 1,
    });
    const session = sessionFixture('ws_1');
    workspaces.saveSession('ws_1', session);

    const raw = client.get(
      'SELECT opened_apps, active_tabs, last_accessed FROM workspace_sessions WHERE workspace_id = ?',
      ['ws_1'],
    );
    expect(JSON.parse(String(raw?.opened_apps))).toEqual(['titan.welcome', 'titan.settings']);
    expect(JSON.parse(String(raw?.active_tabs))).toEqual(['tab_1']);
    expect(Number(raw?.last_accessed)).toBe(session.savedAt);

    const restored = workspaces.readSession('ws_1') as WorkspaceSession;
    expect(restored.root).toEqual(session.root);
    expect(restored.focusedPaneId).toBe('pane_1');

    // Upsert keeps a single row per workspace.
    workspaces.saveSession('ws_1', { ...session, savedAt: session.savedAt + 1 });
    expect(client.get('SELECT COUNT(*) AS n FROM workspace_sessions')?.n).toBe(1);
    expect(workspaces.sessionLastAccessed('ws_1')).toBe(session.savedAt + 1);

    workspaces.clearSession('ws_1');
    expect(workspaces.readSession('ws_1')).toBeNull();
    expect(workspaces.sessionLastAccessed('ws_1')).toBeNull();
  });

  it('cascades session deletion with the workspace (004 section 6)', () => {
    workspaces.createWorkspace({
      id: 'ws_1',
      name: 'Default',
      description: '',
      theme: 'titan-dark',
      createdAt: 1,
      updatedAt: 1,
    });
    workspaces.saveSession('ws_1', sessionFixture('ws_1'));
    workspaces.deleteWorkspace('ws_1');
    expect(client.get('SELECT COUNT(*) AS n FROM workspace_sessions')?.n).toBe(0);
  });

  it('satisfies the SessionStorage swap-point contract through SqliteSessionStorage', () => {
    workspaces.createWorkspace({
      id: 'ws_1',
      name: 'Default',
      description: '',
      theme: 'titan-dark',
      createdAt: 1,
      updatedAt: 1,
    });
    const storage = new SqliteSessionStorage(workspaces);
    const session = sessionFixture('ws_1');

    storage.write('ws_1', session);
    expect(storage.read('ws_1')).toEqual(session);
    storage.clear('ws_1');
    expect(storage.read('ws_1')).toBeNull();
  });

  it('stores and restores workspace layout documents', () => {
    workspaces.createWorkspace({
      id: 'ws_1',
      name: 'Default',
      description: '',
      theme: 'titan-dark',
      createdAt: 1,
      updatedAt: 1,
    });
    const layout = { columns: 3, rows: 2 };
    workspaces.saveLayout('ws_1', layout);
    expect(workspaces.restoreLayout('ws_1')).toEqual(layout);
  });
});

describe('NoteRepository (007 section 22)', () => {
  it('creates notes with version 1 snapshots', async () => {
    const note = await notes.createNote({
      id: 'note_1',
      title: 'Phase 3 plan',
      content: 'SQLite persistence layer',
      format: 'MD',
      tags: ['plan', 'p3'],
    });
    expect(note.title).toBe('Phase 3 plan');
    expect(note.tags).toEqual(['plan', 'p3']);
    expect(note.deletedAt).toBeNull();

    const versions = await notes.getVersions('note_1');
    expect(versions.map((version) => version.version)).toEqual([1]);
    expect(versions[0]?.content).toBe('SQLite persistence layer');
  });

  it('appends a version snapshot when content changes', async () => {
    await notes.createNote({ id: 'note_1', title: 'T', content: 'v1 text', format: 'TXT' });
    await notes.updateNote('note_1', { title: 'T2' });
    let versions = await notes.getVersions('note_1');
    expect(versions).toHaveLength(1); // title-only change: no snapshot

    await notes.updateNote('note_1', { content: 'v2 text' });
    versions = await notes.getVersions('note_1');
    expect(versions.map((version) => version.version)).toEqual([1, 2]);
    expect(versions[1]?.content).toBe('v2 text');
  });

  it('rejects invalid input before reaching SQL (007 section 36)', async () => {
    await expect(
      notes.createNote({ id: 'note_x', title: '', content: 'x', format: 'MD' }),
    ).rejects.toThrow(/title/);
    const badFormat = {
      id: 'note_x',
      title: 'ok',
      content: 'x',
      format: 'BINARY',
    } as unknown as Parameters<typeof notes.createNote>[0];
    await expect(notes.createNote(badFormat)).rejects.toThrow();
  });

  it('soft-deletes notes and excludes them until restored (004 section 9)', async () => {
    await notes.createNote({ id: 'note_1', title: 'Gone soon', content: 'x', format: 'MD' });
    await notes.deleteNote('note_1');
    expect(await notes.findById('note_1')).toBeNull();
    expect((await notes.findAll()).total).toBe(0);
    // The row still exists on disk (deleted_at set).
    expect(client.get("SELECT COUNT(*) AS n FROM notes WHERE deleted_at IS NOT NULL")?.n).toBe(1);

    const restored = await notes.restoreNote('note_1');
    expect(restored?.deletedAt).toBeNull();
    expect((await notes.findAll()).total).toBe(1);
  });

  it('searches live notes through FTS5 (004 section 8)', async () => {
    await notes.createNote({
      id: 'note_1',
      title: 'Rust performance',
      content: 'Tauri backend benchmarks on ARM',
      format: 'MD',
    });
    await notes.createNote({
      id: 'note_2',
      title: 'Grocery list',
      content: 'milk, eggs, benchmarks',
      format: 'TXT',
    });
    await notes.createNote({
      id: 'note_3',
      title: 'Archived',
      content: 'benchmarks history',
      format: 'TXT',
    });
    await notes.deleteNote('note_3');

    const page = await notes.searchNotes('benchmarks');
    expect(page.total).toBe(2);
    expect(page.items.map((note) => note.id).sort()).toEqual(['note_1', 'note_2']);

    const none = await notes.searchNotes('nonexistent-term');
    expect(none.total).toBe(0);
  });

  it('filters with query objects and paginates (007 sections 28, 35)', async () => {
    for (let index = 0; index < 7; index += 1) {
      await notes.createNote({
        id: `note_${String(index)}`,
        title: `Note ${String(index)}`,
        content: 'body',
        format: index % 2 === 0 ? 'MD' : 'TXT',
        folderId: index < 3 ? 'folder_1' : null,
      });
    }
    const mdPage = await notes.findNotes({ format: 'MD' });
    expect(mdPage.total).toBe(4);

    const folderPage = await notes.findNotes({ folderId: 'folder_1' });
    expect(folderPage.total).toBe(3);

    const paged = await notes.findNotes({}, { page: 1, pageSize: 5 });
    expect(paged.items).toHaveLength(5);
    expect(paged.page).toBe(1);
    const secondPage = await notes.findNotes({}, { page: 2, pageSize: 5 });
    expect(secondPage.items).toHaveLength(2);

    // pageSize is clamped to MAX_PAGE_SIZE (100).
    const clamped = await notes.findNotes({}, { page: 1, pageSize: 500 });
    expect(clamped.pageSize).toBe(MAX_PAGE_SIZE);
  });

  it('manages attachments', async () => {
    await notes.createNote({ id: 'note_1', title: 'With file', content: 'x', format: 'MD' });
    await notes.addAttachment({
      id: 'att_1',
      noteId: 'note_1',
      fileName: 'report.pdf',
      filePath: '/titan/attachments/report.pdf',
      fileSize: 2048,
      createdAt: 1,
    });
    const listed = await notes.listAttachments('note_1');
    expect(listed).toHaveLength(1);
    expect(listed[0]?.fileName).toBe('report.pdf');
    await notes.removeAttachment('att_1');
    expect(await notes.listAttachments('note_1')).toHaveLength(0);
  });
});

describe('StickyNoteRepository', () => {
  it('creates sticky notes with geometry defaults and moves them', async () => {
    const sticky = await stickies.createStickyNote({ id: 'sticky_1', title: 'Remember' });
    expect(sticky.color).toBe('yellow');
    expect(sticky.width).toBe(220);
    expect(sticky.pinned).toBe(false);

    const moved = await stickies.updateStickyNote('sticky_1', {
      positionX: 120,
      positionY: 80,
      pinned: true,
      color: 'pink',
    });
    expect(moved?.positionX).toBe(120);
    expect(moved?.pinned).toBe(true);
    expect(moved?.color).toBe('pink');
  });

  it('filters by color and pinned state (007 section 28)', async () => {
    await stickies.createStickyNote({ id: 'sticky_1', title: 'A', color: 'blue' });
    await stickies.createStickyNote({ id: 'sticky_2', title: 'B', color: 'pink', pinned: true });
    await stickies.createStickyNote({ id: 'sticky_3', title: 'C', color: 'pink' });

    const pink = await stickies.findStickyNotes({ color: 'pink' });
    expect(pink.total).toBe(2);
    const pinned = await stickies.findStickyNotes({ pinned: true });
    expect(pinned.total).toBe(1);
    expect(pinned.items[0]?.id).toBe('sticky_2');

    const board = await stickies.listBoard();
    expect(board[0]?.id).toBe('sticky_2'); // pinned first
  });

  it('deletes rows (no soft delete on this table)', async () => {
    await stickies.createStickyNote({ id: 'sticky_1', title: 'Temp' });
    await stickies.delete('sticky_1');
    expect(await stickies.findById('sticky_1')).toBeNull();
    expect(client.get('SELECT COUNT(*) AS n FROM sticky_notes')?.n).toBe(0);
  });
});

describe('DashboardRepository (007 section 26)', () => {
  it('creates dashboards, saves and loads JSON layouts', async () => {
    const dashboard = await dashboards.createDashboard({
      id: 'dash_1',
      name: 'Overview',
      description: 'main board',
    });
    expect(dashboard.layout ?? null).toBeNull();

    await dashboards.saveLayout('dash_1', { grid: [1, 2, 3] });
    expect(await dashboards.loadLayout('dash_1')).toEqual({ grid: [1, 2, 3] });

    const updated = await dashboards.updateDashboard('dash_1', { name: 'Overview v2' });
    expect(updated?.name).toBe('Overview v2');

    const page = await dashboards.listDashboards();
    expect(page.total).toBe(1);
  });

  it('places, updates, lists and removes widgets', async () => {
    await dashboards.createDashboard({ id: 'dash_1', name: 'Board' });
    await dashboards.createWidget({
      id: 'widget_1',
      dashboardId: 'dash_1',
      widgetType: 'system-metrics',
      widgetConfig: { refreshMs: 1000 },
      position: { x: 1, y: 0 },
      size: { w: 2, h: 1 },
    });
    await dashboards.createWidget({
      id: 'widget_2',
      dashboardId: 'dash_1',
      widgetType: 'clock',
    });

    let widgets = await dashboards.listWidgets('dash_1');
    expect(widgets.map((widget) => widget.id)).toEqual(['widget_1', 'widget_2']);
    expect(widgets[0]?.position).toEqual({ x: 1, y: 0 });
    expect(widgets[1]?.position).toEqual({ x: 0, y: 0 });

    await dashboards.updateWidget('widget_1', { position: { x: 3, y: 3 }, size: { w: 4, h: 2 } });
    widgets = await dashboards.listWidgets('dash_1');
    expect(widgets[0]?.position).toEqual({ x: 3, y: 3 });
    expect(widgets[0]?.size).toEqual({ w: 4, h: 2 });

    await dashboards.removeWidget('widget_2');
    expect(await dashboards.listWidgets('dash_1')).toHaveLength(1);
  });

  it('cascades widget deletion with the dashboard', async () => {
    await dashboards.createDashboard({ id: 'dash_1', name: 'Board' });
    await dashboards.createWidget({ id: 'widget_1', dashboardId: 'dash_1', widgetType: 'clock' });
    await dashboards.delete('dash_1');
    expect(client.get('SELECT COUNT(*) AS n FROM dashboard_widgets')?.n).toBe(0);
  });
});

describe('Audit integration (007 section 32)', () => {
  it('emits CREATE / UPDATE / DELETE / RESTORE records for repository operations', async () => {
    await notes.createNote({ id: 'note_1', title: 'T', content: 'x', format: 'MD' });
    await notes.updateNote('note_1', { title: 'T2' });
    await notes.deleteNote('note_1');
    await notes.restoreNote('note_1');

    const noteRecords = audit.entries.filter((record) => record.entity === 'note');
    expect(noteRecords.map((record) => record.action)).toEqual(['CREATE', 'UPDATE', 'DELETE', 'RESTORE']);
    for (const record of noteRecords) {
      expect(record.timestamp).toBeGreaterThan(0);
      expect(record.entityId).toBe('note_1');
    }
    // Version snapshots carry their own audit records.
    expect(audit.entries.some((record) => record.entity === 'note_version')).toBe(true);
  });
});
