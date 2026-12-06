import { Plus } from 'lucide-react';
import type { StickyColor } from '@titan/types';
import { Badge, Button, Panel } from '@titan/ui';
import { STICKY_COLORS, STICKY_COLOR_ORDER, StickyCard } from '../components/sticky/StickyCard';
import { useStickyStore } from '../stores/sticky-store';

/**
 * StickyNotesView - the Sticky Notes productivity app (016 Phase 7:
 * Create, Edit, Delete, Pin, Colour). A free-form board: every sticky
 * keeps its own desktop geometry (position, size) persisted through
 * the Phase 3 StickyNoteRepository, pinned stickies float first. All
 * writes flow through the sticky store -> sticky service ->
 * repository (007 section 2).
 */
export function StickyNotesView() {
  const board = useStickyStore((state) => state.board);
  const loaded = useStickyStore((state) => state.loaded);
  const error = useStickyStore((state) => state.error);
  const createSticky = useStickyStore((state) => state.createSticky);
  const editSticky = useStickyStore((state) => state.editSticky);
  const setColor = useStickyStore((state) => state.setColor);
  const togglePin = useStickyStore((state) => state.togglePin);
  const moveSticky = useStickyStore((state) => state.moveSticky);
  const resizeSticky = useStickyStore((state) => state.resizeSticky);
  const deleteSticky = useStickyStore((state) => state.deleteSticky);

  const pinnedCount = board.filter((sticky) => sticky.pinned).length;
  const boardWidth = Math.max(960, ...board.map((sticky) => sticky.positionX + sticky.width + 48));
  const boardHeight = Math.max(560, ...board.map((sticky) => sticky.positionY + sticky.height + 48));

  return (
    <div data-testid="sticky-notes-view" className="flex h-full w-full flex-col overflow-hidden">
      {/* Toolbar */}
      <div className="flex shrink-0 items-center gap-2 border-b border-border bg-card px-4 py-2.5">
        <Button size="sm" data-testid="sticky-new" onClick={() => void createSticky()}>
          <Plus size={14} /> New sticky
        </Button>
        <div
          className="flex items-center gap-1.5"
          role="group"
          aria-label="New sticky colour"
        >
          {STICKY_COLOR_ORDER.map((color) => (
            <button
              key={color}
              type="button"
              aria-label={`New sticky in ${color}`}
              data-testid={`sticky-new-${color}`}
              title={`New ${color} sticky`}
              onClick={() => void createSticky(color)}
              className="h-4 w-4 rounded-full border border-border transition-transform hover:scale-125"
              style={{ backgroundColor: STICKY_COLORS[color] }}
            />
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Badge variant="outline">
            {board.length} sticky{board.length === 1 ? '' : 's'}
          </Badge>
          <Badge variant={pinnedCount > 0 ? 'default' : 'secondary'}>
            {pinnedCount} pinned
          </Badge>
        </div>
      </div>

      {/* Board */}
      <div className="scrollbar-thin min-h-0 flex-1 overflow-auto bg-muted/40 p-4">
        {loaded && board.length === 0 ? (
          <div className="flex h-full items-center justify-center">
            <Panel className="max-w-sm p-6 text-center" data-testid="sticky-empty-state">
              <h2 className="text-sm font-semibold text-foreground">No sticky notes yet</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Create your first sticky — it keeps its board position, size, colour and pin
                state across restarts.
              </p>
              <Button size="sm" className="mt-3" onClick={() => void createSticky()}>
                <Plus size={14} /> Create sticky
              </Button>
            </Panel>
          </div>
        ) : (
          <div
            data-testid="sticky-board"
            className="relative rounded-lg border border-border bg-card/40"
            style={{ width: boardWidth, height: boardHeight }}
          >
            {board.map((sticky) => (
              <StickyCard
                key={sticky.id}
                sticky={sticky}
                onEdit={(id, patch) => void editSticky(id, patch)}
                onMove={(id, x, y) => void moveSticky(id, x, y)}
                onResize={(id, w, h) => void resizeSticky(id, w, h)}
                onTogglePin={(id) => void togglePin(id)}
                onSetColor={(id, color: StickyColor) => void setColor(id, color)}
                onDelete={(id) => void deleteSticky(id)}
              />
            ))}
          </div>
        )}
      </div>

      {error ? (
        <p
          className="shrink-0 border-t border-destructive/30 bg-destructive/5 px-4 py-1 text-[10px] text-destructive"
          data-testid="sticky-error"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}
