import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DatabaseClient,
  MIGRATIONS,
  NoteRepository,
  StaticKeyProvider,
  StickyNoteRepository,
} from '@titan/infrastructure-database';
import type { DatabaseImageStore } from '@titan/infrastructure-database';
import { NodeSqliteDriver } from '@titan/infrastructure-database/node';

/**
 * Phase 7 productivity integration acceptance (016-MVP-Implementation-
 * Roadmap: Notepad - Monaco, File Save, Autosave, Search Notes; Sticky
 * Notes - Create, Edit, Delete, Pin; acceptance: Persistent Notes).
 *
 * These tests run against real database files on disk through the
 * NodeSqliteDriver (WAL mode) exactly like the desktop host would: the
 * Phase 3 NoteRepository (version history, FTS5 search, soft delete +
 * restore) and StickyNoteRepository (geometry, pin, colour) prove the
 * 016 "Persistent Notes" criterion across a full client restart.
 */

const TEST_KEY = new Uint8Array(32).fill(29);
let workDir: string;

function dbFile(tag: string): string {
  return join(workDir, `titanos-p7-${tag}.db`);
}

function imageStoreFor(tag: string): DatabaseImageStore {
  // A file-backed image store mirrors the browser's IndexedDbImageStore
  // contract against real files (durability across "restarts").
  const path = join(workDir, `image-p7-${tag}.bin`);
  return {
    async load() {
      try {
        return new Uint8Array(readFileSync(path));
      } catch {
        return null;
      }
    },
    async save(_name: string, image: Uint8Array) {
      writeFileSync(path, image);
    },
    async remove() {
      rmSync(path, { force: true });
    },
  };
}

function openClient(tag: string, imageStore?: DatabaseImageStore): Promise<DatabaseClient> {
  return DatabaseClient.open({
    createDriver: () => new NodeSqliteDriver({ file: dbFile(tag) }),
    migrations: MIGRATIONS,
    databaseName: `titanos-p7-${tag}`,
    keyProvider: new StaticKeyProvider(TEST_KEY),
    ...(imageStore ? { imageStore } : {}),
  });
}

beforeAll(() => {
  workDir = mkdtempSync(join(tmpdir(), 'titanos-phase7-'));
});

afterAll(() => {
  rmSync(workDir, { recursive: true, force: true });
});

describe('Phase 7 notes integration (Notepad persistence)', () => {
  it('create + update append version snapshots (File Save -> version history)', async () => {
    const client = await openClient('notes-versions');
    const notes = new NoteRepository(client, clientStubAudit());
    const created = await notes.createNote({
      id: 'note_v1',
      title: 'Roadmap',
      content: 'first draft',
      format: 'MD',
    });
    expect(created.content).toBe('first draft');

    await notes.updateNote(created.id, { content: 'second draft' });
    await notes.updateNote(created.id, { content: 'third draft' });

    const versions = await notes.getVersions(created.id);
    expect(versions.map((version) => version.version)).toEqual([1, 2, 3]);
    expect(versions[2]?.content).toBe('third draft');
    await client.close();
  });

  it('FTS5 search matches note content and excludes soft-deleted notes (Search Notes)', async () => {
    const client = await openClient('notes-fts');
    const notes = new NoteRepository(client, clientStubAudit());
    await notes.createNote({
      id: 'note_fts_a',
      title: 'Quarterly planning',
      content: 'giraffe savanna ecosystem notes',
      format: 'TXT',
    });
    await notes.createNote({
      id: 'note_fts_b',
      title: 'Reading list',
      content: 'ship of theseus paradox',
      format: 'TXT',
    });

    const hits = await notes.searchNotes('giraffe');
    expect(hits.items.map((note) => note.id)).toEqual(['note_fts_a']);

    // Soft-delete the only giraffe note: search no longer returns it.
    await notes.deleteNote('note_fts_a');
    expect((await notes.searchNotes('giraffe')).total).toBe(0);
    // ...but a restore brings it straight back (004 section 9).
    await notes.restoreNote('note_fts_a');
    expect((await notes.searchNotes('giraffe')).total).toBe(1);
    await client.close();
  });

  it('notes survive a full client restart (016 acceptance: Persistent Notes)', async () => {
    const first = await openClient('notes-restart', imageStoreFor('notes-restart'));
    const notes = new NoteRepository(first, clientStubAudit());
    await notes.createNote({
      id: 'note_persist',
      title: 'Autosave survivor',
      content: 'typed through the editor',
      format: 'MD',
    });
    await notes.updateNote('note_persist', { content: 'autosaved at 800ms', title: 'Autosave survivor' });
    await first.close();

    // Restart: a fresh client + repository over the same file.
    const second = await openClient('notes-restart', imageStoreFor('notes-restart'));
    const revived = new NoteRepository(second, clientStubAudit());
    const page = await revived.findNotes({});
    const note = page.items.find((entry) => entry.id === 'note_persist');
    expect(note?.title).toBe('Autosave survivor');
    expect(note?.content).toBe('autosaved at 800ms');
    // The version history persisted with it.
    const versions = await revived.getVersions('note_persist');
    expect(versions.length).toBe(2);
    await second.close();
  });
});

describe('Phase 7 sticky notes integration (board persistence)', () => {
  it('create, edit, pin, recolour and move update the persisted geometry', async () => {
    const client = await openClient('sticky-crud');
    const stickies = new StickyNoteRepository(client, clientStubAudit());
    const created = await stickies.createStickyNote({
      id: 'sticky_a',
      title: 'Shopping',
      color: 'yellow',
    });
    expect(created.positionX).toBe(24);

    await stickies.updateStickyNote('sticky_a', { pinned: true, color: 'purple' });
    await stickies.updateStickyNote('sticky_a', { content: 'oat milk', positionX: 310, positionY: 145, width: 320, height: 240 });

    const board = await stickies.listBoard();
    expect(board[0]?.pinned).toBe(true);
    expect(board[0]?.color).toBe('purple');
    expect(board[0]?.content).toBe('oat milk');
    expect(board[0]?.positionX).toBe(310);
    expect(board[0]?.width).toBe(320);

    // Pinned-first ordering (007 section 28 / 004 section 6).
    await stickies.createStickyNote({ id: 'sticky_b', title: 'Unpinned', color: 'blue' });
    const ordered = await stickies.listBoard();
    expect(ordered.map((sticky) => sticky.id)).toEqual(['sticky_a', 'sticky_b']);
    await client.close();
  });

  it('the sticky board survives a restart; delete removes rows for good', async () => {
    const first = await openClient('sticky-restart', imageStoreFor('sticky-restart'));
    const stickies = new StickyNoteRepository(first, clientStubAudit());
    await stickies.createStickyNote({ id: 'sticky_keep', title: 'Pin me', color: 'pink', pinned: true });
    await stickies.createStickyNote({ id: 'sticky_drop', title: 'Ephemeral', color: 'blue' });
    await stickies.delete('sticky_drop');
    await first.close();

    const second = await openClient('sticky-restart', imageStoreFor('sticky-restart'));
    const revived = new StickyNoteRepository(second, clientStubAudit());
    const board = await revived.listBoard();
    // Hard delete: only the pinned sticky remains, geometry and colour intact.
    expect(board.map((sticky) => sticky.id)).toEqual(['sticky_keep']);
    expect(board[0]?.pinned).toBe(true);
    expect(board[0]?.color).toBe('pink');
    await second.close();
  });
});

/** Minimal no-op audit sink (audit assertions live in the Phase 3 suite). */
function clientStubAudit() {
  return {
    record(): void {
      /* audit coverage: infrastructure/database/src/repositories/repositories.test.ts */
    },
  };
}
