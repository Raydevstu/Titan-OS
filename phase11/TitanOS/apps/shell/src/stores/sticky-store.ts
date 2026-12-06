import { create } from 'zustand';
import type { StickyColor, StickyNote } from '@titan/types';
import type { StickyNotesServiceRuntime } from '../services/sticky-notes-service';

/**
 * stickyStore - the reactive surface for the Sticky Notes board (016
 * Phase 7: Create / Edit / Delete / Pin / Colour). Every mutation goes
 * through the sticky notes service (persistence over the Phase 3
 * StickyNoteRepository with desktop geometry); the store keeps the
 * board pinned-first so the view always renders the same order the
 * repository persists.
 */
export interface StickyState {
  readonly board: readonly StickyNote[];
  readonly loaded: boolean;
  readonly error: string | null;
  /** Wired by refresh(); drives the mutations. */
  readonly service: StickyNotesServiceRuntime | null;
  /** Load the board from the service (boot + after operations). */
  refresh(service: StickyNotesServiceRuntime): Promise<void>;
  createSticky(color?: StickyColor): Promise<void>;
  editSticky(id: string, patch: { title?: string; content?: string }): Promise<void>;
  setColor(id: string, color: StickyColor): Promise<void>;
  togglePin(id: string): Promise<void>;
  /** Move a sticky to board coordinates (drag end). */
  moveSticky(id: string, positionX: number, positionY: number): Promise<void>;
  /** Resize a sticky (resize handle release). */
  resizeSticky(id: string, width: number, height: number): Promise<void>;
  deleteSticky(id: string): Promise<void>;
  reset(): void;
}

export const useStickyStore = create<StickyState>()((set, get) => ({
  board: [],
  loaded: false,
  error: null,
  service: null,

  refresh: async (service) => {
    try {
      const board = await service.loadBoard();
      set({ board, loaded: true, service, error: null });
    } catch (error) {
      set({ loaded: true, service, error: error instanceof Error ? error.message : String(error) });
    }
  },

  createSticky: async (color) => {
    const service = get().service;
    if (!service) return;
    try {
      const sticky = await service.createSticky({ title: 'Sticky note', color: color ?? 'yellow' });
      set({ board: sortBoard([sticky, ...get().board]), error: null });
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    }
  },

  editSticky: async (id, patch) => {
    const service = get().service;
    if (!service) return;
    try {
      const saved = await service.saveSticky(id, patch);
      if (saved) set({ board: sortBoard(replaceSticky(get().board, saved)), error: null });
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    }
  },

  setColor: async (id, color) => {
    const service = get().service;
    if (!service) return;
    try {
      const saved = await service.saveSticky(id, { color });
      if (saved) set({ board: replaceSticky(get().board, saved), error: null });
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    }
  },

  togglePin: async (id) => {
    const service = get().service;
    if (!service) return;
    const sticky = get().board.find((entry) => entry.id === id);
    if (!sticky) return;
    try {
      const saved = await service.saveSticky(id, { pinned: !sticky.pinned });
      if (saved) set({ board: sortBoard(replaceSticky(get().board, saved)), error: null });
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    }
  },

  moveSticky: async (id, positionX, positionY) => {
    const service = get().service;
    if (!service) return;
    try {
      const saved = await service.saveSticky(id, {
        positionX: Math.max(0, Math.round(positionX)),
        positionY: Math.max(0, Math.round(positionY)),
      });
      // Position changes keep the board order (updated_at moves the
      // sticky to the top only on content/pin edits); replace in place.
      if (saved) set({ board: replaceSticky(get().board, saved), error: null });
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    }
  },

  resizeSticky: async (id, width, height) => {
    const service = get().service;
    if (!service) return;
    try {
      const saved = await service.saveSticky(id, {
        width: Math.max(180, Math.round(width)),
        height: Math.max(140, Math.round(height)),
      });
      if (saved) set({ board: replaceSticky(get().board, saved), error: null });
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    }
  },

  deleteSticky: async (id) => {
    const service = get().service;
    if (!service) return;
    try {
      await service.deleteSticky(id);
      set({ board: get().board.filter((entry) => entry.id !== id), error: null });
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    }
  },

  reset: () => set({ board: [], loaded: false, error: null, service: null }),
}));

/** Replace one sticky in the board without reordering. */
function replaceSticky(board: readonly StickyNote[], next: StickyNote): StickyNote[] {
  return board.map((entry) => (entry.id === next.id ? next : entry));
}

/** Pinned first, then most recently updated - the repository's order. */
function sortBoard(board: readonly StickyNote[]): StickyNote[] {
  return [...board].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.updatedAt - a.updatedAt;
  });
}
