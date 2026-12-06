import { describe, expect, it } from 'vitest';
import type { DashboardLayoutWidget } from '@titan/types';
import {
  buildLayout,
  findFreePosition,
  isValidWidgetType,
  moveWidget,
  parseLayoutDocument,
  placeWidget,
  resizeWidget,
  sortWidgets,
  swapWidgets,
  updateWidgetFields,
} from './layout';
import { LayoutDocumentError } from './errors';

function widget(id: string, x: number, y: number, w = 4, h = 1): DashboardLayoutWidget {
  return {
    id,
    widgetType: 'metrics.cpu',
    position: { x, y },
    size: { w, h },
    refreshPolicy: 'realtime',
  };
}

describe('LayoutEngine - 12-column grid (011 section 20)', () => {
  it('sorts widgets row-major and builds versioned documents', () => {
    const layout = buildLayout([widget('b', 6, 1), widget('a', 0, 0)]);
    expect(layout.version).toBe(1);
    expect(layout.columns).toBe(12);
    expect(layout.widgets.map((entry) => entry.id)).toEqual(['a', 'b']);
  });

  it('finds the first free slot for a size', () => {
    const placed = [widget('a', 0, 0, 12, 1)];
    expect(findFreePosition(placed, { w: 6, h: 1 })).toEqual({ x: 0, y: 1 });
    expect(findFreePosition([], { w: 6, h: 2 })).toEqual({ x: 0, y: 0 });
  });

  it('places new widgets at the next free slot', () => {
    const first = placeWidget([], widget('a', 0, 99, 6, 1));
    expect(first.position).toEqual({ x: 0, y: 0 });
    const second = placeWidget([first], widget('b', 0, 99, 6, 1));
    expect(second.position).toEqual({ x: 6, y: 0 });
  });

  it('moves widgets to free positions and rejects overlapping ones', () => {
    const a = widget('a', 0, 0, 6, 1);
    const b = widget('b', 6, 0, 6, 1);
    const moved = moveWidget([a, b], 'b', { x: 0, y: 2 });
    expect(moved.find((entry) => entry.id === 'b')?.position).toEqual({ x: 0, y: 2 });
    // Target overlaps widget a at (0,0): the move is rejected.
    const rejected = moveWidget([a, b], 'b', { x: 2, y: 0 });
    expect(rejected.find((entry) => entry.id === 'b')?.position).toEqual({ x: 6, y: 0 });
  });

  it('swaps two widgets (drag-and-drop semantics)', () => {
    const a = widget('a', 0, 0, 6, 1);
    const b = widget('b', 6, 0, 6, 1);
    const swapped = swapWidgets([a, b], 'a', 'b');
    expect(swapped.find((entry) => entry.id === 'a')?.position).toEqual({ x: 6, y: 0 });
    expect(swapped.find((entry) => entry.id === 'b')?.position).toEqual({ x: 0, y: 0 });
    // Swapping a widget with itself is a no-op.
    expect(swapWidgets([a, b], 'a', 'a').map((entry) => entry.id)).toEqual(['a', 'b']);
  });

  it('resizes inside the 12-column grid and re-places on collision', () => {
    const a = widget('a', 0, 0, 6, 1);
    const b = widget('b', 6, 0, 6, 1);
    // Growing a to 12 columns would swallow b: a is re-placed below.
    const grown = resizeWidget([a, b], 'a', { w: 12, h: 1 });
    expect(grown.find((entry) => entry.id === 'a')?.position).toEqual({ x: 0, y: 1 });
    // Shrinking b keeps its position.
    const shrunk = resizeWidget([a, b], 'b', { w: 3, h: 1 });
    expect(shrunk.find((entry) => entry.id === 'b')?.position).toEqual({ x: 6, y: 0 });
    // Oversize inputs clamp to the grid.
    const clamped = resizeWidget([a], 'a', { w: 99, h: 99 });
    expect(clamped.find((entry) => entry.id === 'a')?.size).toEqual({ w: 12, h: 6 });
  });

  it('updates refresh policy and config in place', () => {
    const updated = updateWidgetFields([widget('a', 0, 0)], 'a', {
      refreshPolicy: '30s',
      config: { title: 'Custom' },
    });
    expect(updated[0]?.refreshPolicy).toBe('30s');
    expect(updated[0]?.config).toEqual({ title: 'Custom' });
  });

  it('parses valid documents and normalizes overlaps', () => {
    const layout = buildLayout([
      widget('a', 0, 0, 6, 1),
      widget('b', 3, 0, 6, 1), // overlaps a
    ]);
    const parsed = parseLayoutDocument(JSON.parse(JSON.stringify(layout)));
    const ids = parsed.widgets.map((entry) => entry.id);
    expect(ids).toEqual(['a', 'b']);
    // a keeps (0,0); b overlapped and re-placed to the next free slot.
    expect(parsed.widgets.find((entry) => entry.id === 'b')?.position).toEqual({ x: 6, y: 0 });
  });

  it('rejects invalid persisted documents', () => {
    expect(() => parseLayoutDocument({ version: 2, columns: 12, widgets: [] })).toThrow(
      LayoutDocumentError,
    );
    expect(() =>
      parseLayoutDocument({ version: 1, columns: 10, widgets: [] }),
    ).toThrow(LayoutDocumentError);
    expect(() =>
      parseLayoutDocument({
        version: 1,
        columns: 12,
        widgets: [{ id: 'a', widgetType: 'cpu', position: { x: 0, y: 0 }, size: { w: 1, h: 1 }, refreshPolicy: 'realtime' }],
      }),
    ).toThrow(LayoutDocumentError);
  });

  it('accepts null / undefined documents as empty layouts', () => {
    expect(parseLayoutDocument(null).widgets).toEqual([]);
    expect(parseLayoutDocument(undefined).widgets).toEqual([]);
  });

  it('validates widget type ids', () => {
    expect(isValidWidgetType('metrics.cpu')).toBe(true);
    expect(isValidWidgetType('cpu')).toBe(false);
    expect(isValidWidgetType('Metrics.CPU')).toBe(false);
  });

  it('sortWidgets orders rows before columns', () => {
    const sorted = sortWidgets([widget('x', 6, 1), widget('a', 6, 0), widget('b', 0, 0)]);
    expect(sorted.map((entry) => entry.id)).toEqual(['b', 'a', 'x']);
  });
});
