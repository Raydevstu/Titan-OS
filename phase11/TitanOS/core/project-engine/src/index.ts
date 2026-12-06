/**
 * @titan/core-project-engine - the Phase 9 work orchestration domain
 * logic (012-Project-and-Work-Management-Engine-Spec): progress, risk,
 * health, Kanban board, roadmap timeline, sprint analytics and
 * dependency cycle detection over the ProjectDataPort swap point.
 */
export {
  ProjectEngine,
  BOARD_STATUSES,
  STALLED_AFTER_DAYS,
  buildBoard,
  computeHealth,
  createsCycle,
  progressOf,
  assessRisk,
  buildRoadmap,
  isTaskReady,
  readinessMap,
  sprintAnalytics,
} from './engine';
export type { ProjectEngineOptions } from './engine';
export { InMemoryProjectDataPort } from './in-memory';
