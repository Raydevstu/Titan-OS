import type { DashboardTemplateDescriptor } from '@titan/types';

/**
 * Built-in dashboard templates (011 section 23). The System Operations
 * template is the Phase 6 template: it places the CPU/RAM/Disk
 * monitoring widgets (016 roadmap Phase 6 widget set) fed live by the
 * Phase 5 monitoring pipeline. The remaining template categories from
 * the spec (Project Management, Agent Operations, Development,
 * Research, Productivity, Benchmarking) arrive with the phases that
 * own their data sources (016: memory, projects, agents, benchmarks).
 */
export const SYSTEM_OPERATIONS_TEMPLATE: DashboardTemplateDescriptor = {
  id: 'system-operations',
  name: 'System Operations',
  description: 'Live CPU, RAM and disk widgets fed by the monitoring pipeline',
  category: 'system',
  widgets: [
    { widgetType: 'metrics.cpu', size: { w: 6, h: 2 }, refreshPolicy: 'realtime' },
    { widgetType: 'metrics.ram', size: { w: 6, h: 2 }, refreshPolicy: 'realtime' },
    { widgetType: 'metrics.disk', size: { w: 12, h: 2 }, refreshPolicy: 'realtime' },
  ],
};

/** Every built-in template, in catalog order. */
export const DASHBOARD_TEMPLATES: readonly DashboardTemplateDescriptor[] = [
  SYSTEM_OPERATIONS_TEMPLATE,
];

/** Resolve a template by id (011 section 23). */
export function findDashboardTemplate(id: string): DashboardTemplateDescriptor | null {
  return DASHBOARD_TEMPLATES.find((template) => template.id === id) ?? null;
}
