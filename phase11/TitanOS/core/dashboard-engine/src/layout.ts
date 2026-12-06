import type {
  DashboardLayoutDocument,
  DashboardLayoutWidget,
  WidgetPosition,
  WidgetSize,
} from '@titan/types';
import { LAYOUT_COLUMNS, REFRESH_POLICIES, type RefreshPolicy } from '@titan/types';
import { layoutDocumentSchema, widgetTypeSchema } from '@titan/validation';
import { LayoutDocumentError } from './errors';

/**
 * LayoutEngine - the 12-column grid model behind every dashboard
 * (011 section 20): placement, movement, resizing and overlap
 * resolution, all as pure functions over immutable layout documents
 * so the manager can persist exactly what the engine produced.
 */

/** Widget sort order: rows top to bottom, then columns left to right. */
export function sortWidgets(widgets: readonly DashboardLayoutWidget[]): DashboardLayoutWidget[] {
  return [...widgets].sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x);
}

/** Build a fresh layout document from widget records (version 1, 12 columns). */
export function buildLayout(widgets: readonly DashboardLayoutWidget[]): DashboardLayoutDocument {
  return { version: 1, columns: LAYOUT_COLUMNS, widgets: sortWidgets(widgets) };
}

/**
 * Parse an untrusted layout document (the persisted JSON column) into a
 * validated document; a missing document yields an empty layout.
 */
export function parseLayoutDocument(input: unknown): DashboardLayoutDocument {
  if (input === null || input === undefined) return buildLayout([]);
  const parsed = layoutDocumentSchema.safeParse(input);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; ');
    throw new LayoutDocumentError(issues);
  }
  return normalizeLayout(parsed.data);
}

/** Clamp sizes into the grid and resolve overlaps by re-placement (011 section 20). */
export function normalizeLayout(layout: DashboardLayoutDocument): DashboardLayoutDocument {
  const occupied: boolean[][] = [];
  const placed: DashboardLayoutWidget[] = [];
  for (const widget of sortWidgets(layout.widgets)) {
    const size = clampSize(widget.size);
    const position = clampPosition(widget.position, size);
    if (overlaps(occupied, position, size)) {
      // Overlap (persisted by an older version or hand-edited): the
      // widget re-places into the next free slot for its size.
      const free = findFreePosition(placed, size);
      markOccupied(occupied, free, size);
      placed.push({ ...widget, position: free, size });
      continue;
    }
    markOccupied(occupied, position, size);
    placed.push({ ...widget, position, size });
  }
  return buildLayout(placed);
}

/** First free grid slot for a size, scanning rows top to bottom. */
export function findFreePosition(
  widgets: readonly DashboardLayoutWidget[],
  size: WidgetSize,
): WidgetPosition {
  const occupied: boolean[][] = [];
  for (const widget of widgets) {
    markOccupied(occupied, widget.position, widget.size);
  }
  for (let y = 0; y < 512; y += 1) {
    for (let x = 0; x + size.w <= LAYOUT_COLUMNS; x += 1) {
      if (!overlaps(occupied, { x, y }, size)) return { x, y };
    }
  }
  return { x: 0, y: 0 };
}

/** Place a new widget with its desired size at the next free slot. */
export function placeWidget(
  widgets: readonly DashboardLayoutWidget[],
  widget: Omit<DashboardLayoutWidget, 'position'>,
): DashboardLayoutWidget {
  const size = clampSize(widget.size);
  return { ...widget, size, position: findFreePosition(widgets, size) };
}

/** The widget record with the given id, or null. */
export function findWidget(
  widgets: readonly DashboardLayoutWidget[],
  widgetId: string,
): DashboardLayoutWidget | null {
  return widgets.find((widget) => widget.id === widgetId) ?? null;
}

/**
 * Move a widget to a free position. When the target overlaps another
 * widget the move is rejected (the UI swaps positions instead).
 */
export function moveWidget(
  widgets: readonly DashboardLayoutWidget[],
  widgetId: string,
  position: WidgetPosition,
): DashboardLayoutWidget[] {
  const widget = findWidget(widgets, widgetId);
  if (!widget) return sortWidgets(widgets);
  const size = clampSize(widget.size);
  const target = clampPosition(position, size);
  const others = widgets.filter((entry) => entry.id !== widgetId);
  if (overlapsWidgets(others, target, size)) return sortWidgets(widgets);
  return sortWidgets([...others, { ...widget, position: target }]);
}

/** Swap the positions of two widgets (drag-and-drop semantics, 011 section 21). */
export function swapWidgets(
  widgets: readonly DashboardLayoutWidget[],
  firstId: string,
  secondId: string,
): DashboardLayoutWidget[] {
  const first = findWidget(widgets, firstId);
  const second = findWidget(widgets, secondId);
  if (!first || !second || firstId === secondId) return sortWidgets(widgets);
  return sortWidgets(
    widgets.map((widget) => {
      if (widget.id === firstId) return { ...widget, position: second.position };
      if (widget.id === secondId) return { ...widget, position: first.position };
      return widget;
    }),
  );
}

/**
 * Resize a widget, keeping it inside the 12-column grid; when the new
 * footprint overlaps a neighbour the widget re-places into a free slot.
 */
export function resizeWidget(
  widgets: readonly DashboardLayoutWidget[],
  widgetId: string,
  size: WidgetSize,
): DashboardLayoutWidget[] {
  const widget = findWidget(widgets, widgetId);
  if (!widget) return sortWidgets(widgets);
  const nextSize = clampSize(size);
  const others = widgets.filter((entry) => entry.id !== widgetId);
  const position = clampPosition(widget.position, nextSize);
  if (overlapsWidgets(others, position, nextSize)) {
    const moved = placeWidget(others, { ...widget, size: nextSize });
    return sortWidgets([...others, moved]);
  }
  return sortWidgets([...others, { ...widget, size: nextSize, position }]);
}

/** Update the non-geometry fields of a widget (policy, config). */
export function updateWidgetFields(
  widgets: readonly DashboardLayoutWidget[],
  widgetId: string,
  patch: { refreshPolicy?: RefreshPolicy; config?: unknown },
): DashboardLayoutWidget[] {
  return sortWidgets(
    widgets.map((widget) =>
      widget.id === widgetId
        ? {
            ...widget,
            ...(patch.refreshPolicy !== undefined ? { refreshPolicy: patch.refreshPolicy } : {}),
            ...(patch.config !== undefined ? { config: patch.config } : {}),
          }
        : widget,
    ),
  );
}

/** The default refresh policy for a widget type (realtime for live sources). */
export function defaultRefreshPolicy(input: unknown): RefreshPolicy {
  return REFRESH_POLICIES.includes(input as RefreshPolicy) ? (input as RefreshPolicy) : 'realtime';
}

/** Validate a widget type id shape before it reaches the registry. */
export function isValidWidgetType(widgetType: string): boolean {
  return widgetTypeSchema.safeParse(widgetType).success;
}

function clampSize(size: WidgetSize): WidgetSize {
  return {
    w: Math.min(Math.max(1, Math.round(size.w)), LAYOUT_COLUMNS),
    h: Math.min(Math.max(1, Math.round(size.h)), 6),
  };
}

function clampPosition(position: WidgetPosition, size: WidgetSize): WidgetPosition {
  return {
    x: Math.min(Math.max(0, Math.round(position.x)), Math.max(0, LAYOUT_COLUMNS - size.w)),
    y: Math.max(0, Math.round(position.y)),
  };
}

function overlapsWidgets(
  widgets: readonly DashboardLayoutWidget[],
  position: WidgetPosition,
  size: WidgetSize,
): boolean {
  const occupied: boolean[][] = [];
  for (const widget of widgets) {
    markOccupied(occupied, widget.position, widget.size);
  }
  return overlaps(occupied, position, size);
}

function overlaps(
  occupied: boolean[][],
  position: WidgetPosition,
  size: WidgetSize,
): boolean {
  for (let y = position.y; y < position.y + size.h; y += 1) {
    for (let x = position.x; x < position.x + size.w; x += 1) {
      if (occupied[y]?.[x]) return true;
    }
  }
  return false;
}

function markOccupied(
  occupied: boolean[][],
  position: WidgetPosition,
  size: WidgetSize,
): void {
  for (let y = position.y; y < position.y + size.h; y += 1) {
    occupied[y] ??= [];
    for (let x = position.x; x < position.x + size.w; x += 1) {
      occupied[y]![x] = true;
    }
  }
}
