/**
 * @titan/core-agent-system - the Phase 10 Agent System (016-MVP-
 * Implementation-Roadmap: Agent Registry, Supervisor, Task Router,
 * Context Builder, Agent Runtime; initial agents Research / Builder /
 * Memory / Monitoring; acceptance gate: Agent Delegation Works).
 * Pure domain logic over the AgentDataPort + AgentToolkitPort swap
 * points; no SQL, no event bus, no service imports (007 section 2).
 */
export { AgentRegistry } from './registry';
export { TaskRouter, inferCapabilities, CAPABILITY_KEYWORDS } from './router';
export type { RouteOutcome, RouterLoad } from './router';
export { ContextBuilder, objectiveKeywords } from './context';
export type { ContextSources } from './context';
export {
  AgentRuntime,
  RunCancelledError,
  RunTimeoutError,
} from './runtime';
export type {
  StepEmitter,
  StepHooks,
  AgentArtifactInput,
  AgentExecution,
  AgentExecutionEnv,
  ExecuteOptions,
  ExecuteResult,
} from './runtime';
export { AgentSupervisor } from './supervisor';
export type { DelegateOutcome, SupervisorEvent, SupervisorListener, AgentSupervisorOptions } from './supervisor';
export {
  builtInAgents,
  builtInExecutions,
  researchExecution,
  builderExecution,
  memoryExecution,
  monitoringExecution,
} from './agents';
export { InMemoryAgentDataPort } from './in-memory';
