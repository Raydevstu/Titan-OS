/**
 * sticky-notes-service - the Sticky Notes board's persistence surface
 * (Phase 7, 016 Productivity Applications / 004-Database-Spec section 6
 * sticky_notes with desktop geometry).
 *
 * App -> Service -> Repository -> Database (007 section 2): the Sticky
 * Notes view and store never touch storage directly; this service owns
 * the StickyNotesPort swap point - SqliteStickyNotesPort over the
 * Phase 3 StickyNoteRepository (pinned-first board ordering, color and
 * geometry) when the database is available, InMemoryStickyNotesPort
 * otherwise, so a persistence failure degrades the board to in-session
 * stickies without bricking it. The 005 event catalog defines no
 * sticky-note events; every mutation is still audited through the
 * repository's audit sink.
 */
import type {
  CreateStickyNoteInput,
  StickyColor,
  StickyNote,
  UpdateStickyNoteInput,
} from '@titan/types';
import { createTitanId } from '@titan/state';
import { getLogger } from '@titan/logging';
import type { StickyNoteRepository } from '@titan/infrastructure-database';
import { getShellDatabase } from './database-service';
import { useStickyStore } from '../stores/sticky-store';

const log = getLogger('sticky-notes-service');

/** Storage boundary the sticky board consumes (the swap point). */
export interface StickyNotesPort {
  board(): Promise<readonly StickyNote[]>;
  create(input: CreateStickyNoteInput): Promise<StickyNote>;
  update(id: string, patch: UpdateStickyNoteInput): Promise<StickyNote | null>;
  remove(id: string): Promise<void>;
}

/** Phase 3 StickyNoteRepository adapter (SQLite, pinned-first board). */
class SqliteStickyNotesPort implements StickyNotesPort {
  constructor(private readonly repository: StickyNoteRepository) {}

  async board(): Promise<readonly StickyNote[]> {
    return this.repository.listBoard();
  }

  async create(input: CreateStickyNoteInput): Promise<StickyNote> {
    return this.repository.createStickyNote(input);
  }

  async update(id: string, patch: UpdateStickyNoteInput): Promise<StickyNote | null> {
    return this.repository.updateStickyNote(id, patch);
  }

  async remove(id: string): Promise<void> {
    return this.repository.delete(id);
  }
}

/** In-memory fallback port (no database: stickies live for this session). */
class InMemoryStickyNotesPort implements StickyNotesPort {
  private readonly stickies = new Map<string, StickyNote>();

  async board(): Promise<readonly StickyNote[]> {
    return [...this.stickies.values()].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.updatedAt - a.updatedAt;
    });
  }

  async create(input: CreateStickyNoteInput): Promise<StickyNote> {
    const now = Date.now();
    const sticky: StickyNote = {
      id: input.id,
      title: input.title,
      content: input.content ?? '',
      color: input.color ?? 'yellow',
      positionX: input.positionX ?? 24,
      positionY: input.positionY ?? 24,
      width: input.width ?? 220,
      height: input.height ?? 220,
      pinned: input.pinned ?? false,
      createdAt: now,
      updatedAt: now,
    };
    this.stickies.set(sticky.id, sticky);
    return sticky;
  }

  async update(id: string, patch: UpdateStickyNoteInput): Promise<StickyNote | null> {
    const current = this.stickies.get(id);
    if (!current) return null;
    const next: StickyNote = { ...current, ...patch, updatedAt: Date.now() };
    this.stickies.set(id, next);
    return next;
  }

  async remove(id: string): Promise<void> {
    this.stickies.delete(id);
  }
}

export interface StickyNotesServiceRuntime {
  readonly port: StickyNotesPort;
  readonly persisted: boolean;
  loadBoard(): Promise<readonly StickyNote[]>;
  createSticky(input: { title: string; color: StickyColor }): Promise<StickyNote>;
  saveSticky(id: string, patch: UpdateStickyNoteInput): Promise<StickyNote | null>;
  deleteSticky(id: string): Promise<void>;
}

let service: StickyNotesServiceRuntime | null = null;
let servicePromise: Promise<StickyNotesServiceRuntime> | null = null;

/**
 * Initialize the sticky notes platform (boot stage, 008 section 3).
 * Resolves the port over the Phase 3 repository and loads the board
 * (pinned first) into the store. Idempotent.
 */
export async function initStickyNotesService(): Promise<StickyNotesServiceRuntime> {
  if (service) return service;
  if (servicePromise) return servicePromise;
  servicePromise = (async () => {
    const database = await getShellDatabase();
    const port: StickyNotesPort = database
      ? new SqliteStickyNotesPort(database.stickies)
      : new InMemoryStickyNotesPort();
    if (!database) {
      log.warn('sticky notes will not persist (no database)');
    }
    const runtime: StickyNotesServiceRuntime = {
      port,
      persisted: database !== null,
      loadBoard: () => port.board(),
      createSticky: async ({ title, color }) => {
        // Place new stickies on a 260px cascade grid so they never
        // stack on top of existing cards.
        const existing = await port.board();
        const index = existing.length;
        return port.create({
          id: createTitanId('sticky'),
          title,
          color,
          positionX: 24 + (index % 4) * 260,
          positionY: 24 + Math.floor(index / 4) * 280,
        });
      },
      saveSticky: (id, patch) => port.update(id, patch),
      deleteSticky: (id) => port.remove(id),
    };
    service = runtime;
    await useStickyStore.getState().refresh(runtime);
    log.info('sticky notes platform started', { persisted: database !== null });
    return service;
  })();
  return servicePromise;
}

/** The running sticky notes service (null before init resolves). */
export function getStickyNotesService(): StickyNotesServiceRuntime | null {
  return service;
}

/** Test seam: drop the service and the store state. */
export function resetStickyNotesServiceForTests(): void {
  service = null;
  servicePromise = null;
  useStickyStore.getState().reset();
}
