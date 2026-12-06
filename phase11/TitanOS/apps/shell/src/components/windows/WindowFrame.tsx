import { useCallback, useEffect, useRef, useState } from 'react';
import { Maximize2, Minus, Pin, PinOff, RotateCcw, X } from 'lucide-react';
import type { Bounds, TitanWindow } from '@titan/types';
import { useWindowStore } from '@titan/state';
import { AppHost } from '../../host/AppHost';

interface WindowFrameProps {
  window: TitanWindow;
  /** zIndex within the floating layer. */
  zIndex: number;
  /** Workspace area dimensions used to clamp movement. */
  areaSize: { width: number; height: number };
}

/**
 * WindowFrame - floating window chrome (002 section 6 Floating mode):
 * drag by header, resize by corner handle, pin, maximize/restore, close.
 * Movement is clamped to the workspace area so windows never get lost.
 */
export function WindowFrame({ window: floatingWindow, zIndex, areaSize }: WindowFrameProps) {
  const focusWindow = useWindowStore((state) => state.focusWindow);
  const moveWindow = useWindowStore((state) => state.moveWindow);
  const resizeWindow = useWindowStore((state) => state.resizeWindow);
  const maximizeWindow = useWindowStore((state) => state.maximizeWindow);
  const restoreWindow = useWindowStore((state) => state.restoreWindow);

  const dragOffset = useRef<{ x: number; y: number } | null>(null);
  const resizeStart = useRef<{ x: number; y: number; bounds: Bounds } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [resizing, setResizing] = useState(false);

  const onPointerMove = useCallback(
    (event: PointerEvent) => {
      if (dragOffset.current) {
        const maxX = Math.max(0, areaSize.width - 120);
        const maxY = Math.max(0, areaSize.height - 40);
        moveWindow(
          floatingWindow.id,
          Math.min(event.clientX - dragOffset.current.x, maxX),
          Math.min(event.clientY - dragOffset.current.y, maxY),
        );
      } else if (resizeStart.current) {
        const start = resizeStart.current;
        const width = Math.max(280, start.bounds.width + (event.clientX - start.x));
        const height = Math.max(180, start.bounds.height + (event.clientY - start.y));
        resizeWindow(floatingWindow.id, { ...start.bounds, width, height });
      }
    },
    [areaSize.height, areaSize.width, floatingWindow.id, moveWindow, resizeWindow],
  );

  const stopPointer = useCallback(() => {
    dragOffset.current = null;
    resizeStart.current = null;
    setDragging(false);
    setResizing(false);
  }, []);

  useEffect(() => {
    if (!dragging && !resizing) return;
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', stopPointer);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', stopPointer);
    };
  }, [dragging, onPointerMove, resizing, stopPointer]);

  if (floatingWindow.isMaximized) {
    return (
      <div
        role="dialog"
        aria-label={floatingWindow.title}
        style={{ zIndex }}
        className="absolute inset-2 flex flex-col overflow-hidden rounded-lg border border-border bg-card shadow-2xl"
        onPointerDown={() => focusWindow(floatingWindow.id)}
      >
        <WindowHeader
          window={floatingWindow}
          onMaximizeToggle={() => restoreWindow(floatingWindow.id)}
        />
        <div className="relative min-h-0 flex-1">
          <AppHost appId={floatingWindow.appId} />
        </div>
      </div>
    );
  }

  return (
    <div
      role="dialog"
      aria-label={floatingWindow.title}
      style={{ zIndex, left: floatingWindow.bounds.x, top: floatingWindow.bounds.y, width: floatingWindow.bounds.width, height: floatingWindow.bounds.height }}
      className="absolute flex flex-col overflow-hidden rounded-lg border border-border bg-card shadow-2xl"
      onPointerDown={() => focusWindow(floatingWindow.id)}
    >
      <WindowHeader
        window={floatingWindow}
        onMaximizeToggle={() => maximizeWindow(floatingWindow.id)}
        onDragStart={(event) => {
          dragOffset.current = {
            x: event.clientX - floatingWindow.bounds.x,
            y: event.clientY - floatingWindow.bounds.y,
          };
          setDragging(true);
        }}
      />
      <div className="relative min-h-0 flex-1">
        <AppHost appId={floatingWindow.appId} />
      </div>
      <div
        role="separator"
        aria-label={`Resize ${floatingWindow.title}`}
        onPointerDown={(event) => {
          event.preventDefault();
          resizeStart.current = { x: event.clientX, y: event.clientY, bounds: floatingWindow.bounds };
          setResizing(true);
        }}
        className="absolute bottom-0 right-0 h-4 w-4 cursor-nwse-resize"
      >
        <div className="absolute bottom-1 right-1 h-2 w-2 border-b-2 border-r-2 border-muted-foreground/40" />
      </div>
    </div>
  );
}

function WindowHeader({
  window,
  onMaximizeToggle,
  onDragStart,
}: {
  window: TitanWindow;
  onMaximizeToggle: () => void;
  onDragStart?: (event: React.PointerEvent) => void;
}) {
  const closeWindow = useWindowStore((state) => state.closeWindow);
  const togglePinWindow = useWindowStore((state) => state.togglePinWindow);

  return (
    <div
      className="flex h-9 shrink-0 select-none items-center gap-2 border-b border-border bg-muted/50 px-2.5"
      onPointerDown={(event) => {
        if ((event.target as HTMLElement).closest('button')) return;
        onDragStart?.(event);
      }}
    >
      <span className="truncate text-xs font-medium text-foreground">{window.title}</span>
      {window.isPinned ? <Pin size={11} className="shrink-0 text-primary" /> : null}
      <div className="ml-auto flex items-center gap-0.5">
        <HeaderButton label={window.isPinned ? 'Unpin window' : 'Pin window'} onClick={() => togglePinWindow(window.id)}>
          {window.isPinned ? <PinOff size={12} /> : <Pin size={12} />}
        </HeaderButton>
        <HeaderButton label="Minimize" onClick={() => undefined}>
          <Minus size={12} />
        </HeaderButton>
        <HeaderButton
          label={window.isMaximized ? 'Restore window' : 'Maximize window'}
          onClick={onMaximizeToggle}
        >
          {window.isMaximized ? <RotateCcw size={12} /> : <Maximize2 size={12} />}
        </HeaderButton>
        <HeaderButton label="Close window" onClick={() => closeWindow(window.id)} danger>
          <X size={12} />
        </HeaderButton>
      </div>
    </div>
  );
}

function HeaderButton({
  label,
  onClick,
  danger = false,
  children,
}: {
  label: string;
  onClick: () => void;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`flex h-6 w-6 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground ${
        danger ? 'hover:bg-destructive/15 hover:text-destructive' : ''
      }`}
    >
      {children}
    </button>
  );
}
