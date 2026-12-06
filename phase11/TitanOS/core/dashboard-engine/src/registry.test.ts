import { describe, expect, it } from 'vitest';
import type { WidgetDescriptor } from '@titan/types';
import { WidgetRegistry } from './registry';
import { InvalidWidgetDefinitionError } from './errors';

function descriptor(overrides: Partial<WidgetDescriptor> = {}): WidgetDescriptor {
  return {
    type: 'metrics.cpu',
    title: 'CPU Usage',
    description: 'Live CPU utilization',
    category: 'metrics',
    icon: 'cpu',
    dataSources: ['monitoring'],
    defaultSize: { w: 6, h: 2 },
    defaultRefresh: 'realtime',
    ...overrides,
  };
}

describe('WidgetRegistry (011 section 4)', () => {
  it('registers, resolves and lists widget descriptors', () => {
    const registry = new WidgetRegistry();
    registry.register(descriptor());
    expect(registry.has('metrics.cpu')).toBe(true);
    expect(registry.get('metrics.cpu')?.title).toBe('CPU Usage');
    expect(registry.get('metrics.missing')).toBeNull();
    expect(registry.list()).toHaveLength(1);
    expect(registry.size).toBe(1);
  });

  it('rejects invalid descriptors at the boundary', () => {
    const registry = new WidgetRegistry();
    // Undotted type id fails the schema.
    expect(() => registry.register(descriptor({ type: 'cpu' }))).toThrow(
      InvalidWidgetDefinitionError,
    );
    // Width beyond the 12-column grid fails the schema.
    expect(() => registry.register(descriptor({ defaultSize: { w: 13, h: 2 } }))).toThrow(
      InvalidWidgetDefinitionError,
    );
    // Unknown refresh policy fails the schema.
    expect(() => registry.register(descriptor({ defaultRefresh: 'hourly' as never }))).toThrow(
      InvalidWidgetDefinitionError,
    );
  });

  it('rejects duplicate widget types', () => {
    const registry = new WidgetRegistry();
    registry.register(descriptor());
    expect(() => registry.register(descriptor({ title: 'Other' }))).toThrow(/already registered/);
  });
});
