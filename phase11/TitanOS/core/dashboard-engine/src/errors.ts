/**
 * Dashboard Engine error taxonomy (011-Dashboard-and-Widget-Engine-Spec).
 * Every failure the engine can raise carries a descriptive message so
 * the shell can surface it honestly instead of degrading silently.
 */

/** A widget type was requested that the registry does not know. */
export class WidgetTypeNotRegisteredError extends Error {
  constructor(widgetType: string) {
    super(`Widget type "${widgetType}" is not registered`);
    this.name = 'WidgetTypeNotRegisteredError';
  }
}

/** A placed widget id could not be resolved in the current layout. */
export class WidgetNotFoundError extends Error {
  constructor(widgetId: string, dashboardId: string) {
    super(`Widget "${widgetId}" does not exist on dashboard "${dashboardId}"`);
    this.name = 'WidgetNotFoundError';
  }
}

/** A dashboard id could not be resolved. */
export class DashboardNotFoundError extends Error {
  constructor(dashboardId: string) {
    super(`Dashboard "${dashboardId}" does not exist`);
    this.name = 'DashboardNotFoundError';
  }
}

/** A layout document failed schema validation or grid rules. */
export class LayoutDocumentError extends Error {
  constructor(reason: string) {
    super(`Invalid dashboard layout: ${reason}`);
    this.name = 'LayoutDocumentError';
  }
}

/** An illegal widget lifecycle operation was attempted (011 section 18). */
export class WidgetStateError extends Error {
  constructor(widgetId: string, state: string, operation: string) {
    super(`Widget "${widgetId}" in state "${state}" cannot ${operation}`);
    this.name = 'WidgetStateError';
  }
}

/** A template id was requested that does not exist (011 section 23). */
export class TemplateNotFoundError extends Error {
  constructor(templateId: string) {
    super(`Dashboard template "${templateId}" does not exist`);
    this.name = 'TemplateNotFoundError';
  }
}

/** A widget descriptor or template failed registration validation. */
export class InvalidWidgetDefinitionError extends Error {
  constructor(kind: 'descriptor' | 'template', issues: string) {
    super(`Invalid widget ${kind}: ${issues}`);
    this.name = 'InvalidWidgetDefinitionError';
  }
}
