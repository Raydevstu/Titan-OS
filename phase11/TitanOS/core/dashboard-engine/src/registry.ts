import type { WidgetDescriptor } from '@titan/types';
import { widgetDescriptorSchema } from '@titan/validation';
import { InvalidWidgetDefinitionError } from './errors';

/**
 * WidgetRegistry - the catalog of installable widget types
 * (011 section 4 Widget Registry). Descriptors are validated at
 * registration time; the shell registers the system widgets at boot
 * and later phases extend the same registry (plugins register their
 * own widget types through the SDK).
 */
export class WidgetRegistry {
  private readonly descriptors = new Map<string, WidgetDescriptor>();

  /** Register a widget type (idempotent per unique type id). */
  register(descriptor: WidgetDescriptor): void {
    const parsed = widgetDescriptorSchema.safeParse(descriptor);
    if (!parsed.success) {
      const issues = parsed.error.issues
        .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
        .join('; ');
      throw new InvalidWidgetDefinitionError('descriptor', issues);
    }
    if (this.descriptors.has(parsed.data.type)) {
      throw new InvalidWidgetDefinitionError(
        'descriptor',
        `widget type "${parsed.data.type}" is already registered`,
      );
    }
    this.descriptors.set(parsed.data.type, parsed.data);
  }

  /** Whether a widget type is installable. */
  has(widgetType: string): boolean {
    return this.descriptors.has(widgetType);
  }

  /** The descriptor for a type, or null for unregistered types. */
  get(widgetType: string): WidgetDescriptor | null {
    return this.descriptors.get(widgetType) ?? null;
  }

  /** Every registered descriptor in registration order. */
  list(): readonly WidgetDescriptor[] {
    return [...this.descriptors.values()];
  }

  /** Number of registered widget types. */
  get size(): number {
    return this.descriptors.size;
  }
}
