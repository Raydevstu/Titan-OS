import { useEffect, useRef, useState } from 'react';
import { GripVertical, Pin, PinOff, Trash2 } from 'lucide-react';
import type { StickyColor, StickyNote } from '@titan/types';

/** Pastel palette per sticky color (004 section 6), dark text on all. */
export const STICKY_COLORS: Readonly<Record<StickyColor, string>> = {
  yellow: '#fde68a',
  blue: '#bfdbfe',
  green: '#bbf7d0',
  pink: '#fbcfe8',
  purple: '#ddd6fe',
  orange: '#fed7aa',
};

export const STICKY_COLOR_ORDER: readonly StickyColor[] = [
  'yellow',
  'blue',
  'green',
  'pink',
  'purple',
  'orange',
];

interface PointerOrigin {
  readonly pointerId: number;
  readonly startX: number;
  readonly startY: number;
  readonly originX: number;
  readonly originY: number;
  readonly originW: number;
  readonly originH: number;
}

export interface StickyCardProps {
  readonly sticky: StickyNote;
  readonly onEdit: (id: string, patch: { title?: string; content?: string }) => void;
  readonly onMove: (id: string, positionX: number, positionY: number) => void;
  readonly onResize: (id: string, width: number, height: number) => void;
  readonly onTogglePin: (id: string) => void;
  readonly onSetColor: (id: string, color: StickyColor) => void;
  readonly onDelete: (id: string) => void;
}

/** Minimum sticky geometry the store clamps writes to. */
const MIN_WIDTH = 180;
const MIN_HEIGHT = 140;

/**
 * StickyCard - one sticky note on the board (016 Phase 7: Create,
 * Edit, Delete, Pin, Colour). The card is a real desktop widget: the
 * header drags it and the bottom-right handle resizes it (pointer
 * capture, live in-card preview, persisted on release - SQLite is
 * never written on pointermove). Title and content commit on blur, so
 * keystrokes are batched, never lost.
 */
export function StickyCard({
  sticky,
  onEdit,
  onMove,
  onResize,
  onTogglePin,
  onSetColor,
  onDelete,
}: StickyCardProps) {
  const [drag, setDrag] = useState<PointerOrigin | null>(null);
  const [resize, setResize] = useState<PointerOrigin | null>(null);
  const [delta, setDelta] = useState<{ readonly x: number; readonly y: number } | null>(null);
  const [draftTitle, setDraftTitle] = useState(sticky.title);
  const [draftContent, setDraftContent] = useState(sticky.content);
  const headerRef = useRef<HTMLDivElement>(null);
  const resizeRef = useRef<HTMLDivElement>(null);

  // Store-driven title/content changes reset the drafts (external
  // updates, board reloads); committed edits land as equal values, so
  // an in-progress edit is never clobbered.
  useEffect(() => {
    setDraftTitle(sticky.title);
  }, [sticky.title]);
  useEffect(() => {
    setDraftContent(sticky.content);
  }, [sticky.content]);

  const commitTitle = (): void => {
    const next = draftTitle.trim();
    if (next.length === 0) {
      setDraftTitle(sticky.title);
      return;
    }
    if (next !== sticky.title) onEdit(sticky.id, { title: next });
  };

  const commitContent = (): void => {
    if (draftContent !== sticky.content) onEdit(sticky.id, { content: draftContent });
  };

  const startDrag = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    event.preventDefault();
    headerRef.current?.setPointerCapture(event.pointerId);
    setDrag({
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: sticky.positionX,
      originY: sticky.positionY,
      originW: sticky.width,
      originH: sticky.height,
    });
    setDelta({ x: 0, y: 0 });
  };

  const moveDrag = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (drag?.pointerId !== event.pointerId) return;
    setDelta({ x: event.clientX - drag.startX, y: event.clientY - drag.startY });
  };

  const endDrag = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (drag?.pointerId !== event.pointerId) return;
    headerRef.current?.releasePointerCapture(event.pointerId);
    onMove(
      sticky.id,
      Math.max(0, Math.round(drag.originX + (event.clientX - drag.startX))),
      Math.max(0, Math.round(drag.originY + (event.clientY - drag.startY))),
    );
    setDrag(null);
    setDelta(null);
  };

  const startResize = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    resizeRef.current?.setPointerCapture(event.pointerId);
    setResize({
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: sticky.positionX,
      originY: sticky.positionY,
      originW: sticky.width,
      originH: sticky.height,
    });
    setDelta({ x: 0, y: 0 });
  };

  const moveResize = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (resize?.pointerId !== event.pointerId) return;
    setDelta({ x: event.clientX - resize.startX, y: event.clientY - resize.startY });
  };

  const endResize = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (resize?.pointerId !== event.pointerId) return;
    resizeRef.current?.releasePointerCapture(event.pointerId);
    onResize(
      sticky.id,
      Math.max(MIN_WIDTH, Math.round(resize.originW + (event.clientX - resize.startX))),
      Math.max(MIN_HEIGHT, Math.round(resize.originH + (event.clientY - resize.startY))),
    );
    setResize(null);
    setDelta(null);
  };

  // Live geometry: in-card preview during a gesture, persisted values at rest.
  const positionX = Math.max(0, Math.round(sticky.positionX + (drag ? delta?.x ?? 0 : 0)));
  const positionY = Math.max(0, Math.round(sticky.positionY + (drag ? delta?.y ?? 0 : 0)));
  const width = Math.max(MIN_WIDTH, Math.round(sticky.width + (resize ? delta?.x ?? 0 : 0)));
  const height = Math.max(MIN_HEIGHT, Math.round(sticky.height + (resize ? delta?.y ?? 0 : 0)));

  return (
    <section
      data-testid="sticky-card"
      data-sticky-id={sticky.id}
      aria-label={`Sticky note ${sticky.title}`}
      className="absolute flex select-none flex-col rounded-lg border border-black/10 shadow-md"
      style={{
        left: positionX,
        top: positionY,
        width,
        height,
        backgroundColor: STICKY_COLORS[sticky.color],
        zIndex: sticky.pinned ? 30 : drag !== null ? 40 : 20,
      }}
    >
      {/* Header: drag handle, title, pin, delete */}
      <div
        ref={headerRef}
        aria-label={`Move ${sticky.title}`}
        data-testid="sticky-drag-handle"
        className="flex cursor-grab items-center gap-1 border-b border-black/10 px-2 py-1.5"
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={() => onTogglePin(sticky.id)}
      >
        <GripVertical size={13} className="shrink-0 text-black/40" aria-hidden />
        <input
          aria-label="Sticky title"
          data-testid="sticky-card-title"
          value={draftTitle}
          onChange={(event) => setDraftTitle(event.target.value)}
          onBlur={commitTitle}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              commitTitle();
              (event.target as HTMLInputElement).blur();
            }
          }}
          onPointerDown={(event) => event.stopPropagation()}
          className="h-6 min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 text-xs font-semibold text-black/80 outline-none hover:border-black/10 focus:border-black/20"
        />
        <button
          type="button"
          aria-label={sticky.pinned ? `Unpin ${sticky.title}` : `Pin ${sticky.title}`}
          data-testid="sticky-pin"
          title={sticky.pinned ? 'Unpin' : 'Pin'}
          onClick={() => onTogglePin(sticky.id)}
          onPointerDown={(event) => event.stopPropagation()}
          className={`shrink-0 rounded p-1 transition-colors hover:bg-black/10 ${
            sticky.pinned ? 'text-black/80' : 'text-black/35'
          }`}
        >
          {sticky.pinned ? <Pin size={13} /> : <PinOff size={13} />}
        </button>
        <button
          type="button"
          aria-label={`Delete ${sticky.title}`}
          data-testid="sticky-delete"
          title="Delete"
          onClick={() => onDelete(sticky.id)}
          onPointerDown={(event) => event.stopPropagation()}
          className="shrink-0 rounded p-1 text-black/35 transition-colors hover:bg-black/10 hover:text-black/70"
        >
          <Trash2 size={13} />
        </button>
      </div>

      {/* Color palette */}
      <div
        className="flex items-center gap-1 px-2 py-1"
        role="group"
        aria-label={`Colour of ${sticky.title}`}
      >
        {STICKY_COLOR_ORDER.map((color) => (
          <button
            key={color}
            type="button"
            aria-label={`Set colour ${color}`}
            data-testid={`sticky-color-${color}`}
            data-active-color={sticky.color === color}
            onClick={() => onSetColor(sticky.id, color)}
            className="h-3 w-3 rounded-full border border-black/20 transition-transform hover:scale-125"
            style={{ backgroundColor: STICKY_COLORS[color] }}
          />
        ))}
      </div>

      {/* Content */}
      <textarea
        aria-label="Sticky content"
        data-testid="sticky-card-content"
        value={draftContent}
        onChange={(event) => setDraftContent(event.target.value)}
        onBlur={commitContent}
        className="scrollbar-thin h-full w-full flex-1 resize-none rounded-b-lg bg-transparent p-2 text-xs leading-5 text-black/80 outline-none"
      />

      {/* Resize handle */}
      <div
        ref={resizeRef}
        aria-label={`Resize ${sticky.title}`}
        data-testid="sticky-resize-handle"
        className="absolute bottom-0 right-0 h-4 w-4 cursor-nwse-resize rounded-bl-md rounded-tr-lg"
        style={{
          background:
            'linear-gradient(135deg, transparent 0 50%, rgba(0,0,0,0.18) 50% 60%, transparent 60% 70%, rgba(0,0,0,0.18) 70% 80%, transparent 80%)',
        }}
        onPointerDown={startResize}
        onPointerMove={moveResize}
        onPointerUp={endResize}
        onPointerCancel={endResize}
      />
    </section>
  );
}
