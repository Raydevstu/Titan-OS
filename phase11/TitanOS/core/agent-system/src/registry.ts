import type { AgentCapability, AgentDefinition } from '@titan/types';

/**
 * AgentRegistry - the catalog of agents available for delegation
 * (016-MVP-Implementation-Roadmap Phase 10: Agent Registry).
 *
 * The registry is the in-memory authority the router and supervisor
 * consult synchronously; the shell service seeds it with the built-in
 * agents at boot and persists enable/disable toggles through the
 * AgentDataPort so the user's choices survive restarts. Registering
 * the same id twice is idempotent (the newer definition wins).
 */
export class AgentRegistry {
  private readonly agents = new Map<string, AgentDefinition>();

  /** Register (or refresh) an agent definition. Idempotent per id. */
  register(agent: AgentDefinition): void {
    this.agents.set(agent.id, { ...agent });
  }

  /** Drop an agent (unregister). No-op when unknown. */
  unregister(id: string): void {
    this.agents.delete(id);
  }

  /** True when the id is registered. */
  has(id: string): boolean {
    return this.agents.has(id);
  }

  /** One agent definition, or undefined. */
  get(id: string): AgentDefinition | undefined {
    const agent = this.agents.get(id);
    return agent ? { ...agent } : undefined;
  }

  /** Every registered agent in stable registration order. */
  list(): readonly AgentDefinition[] {
    return [...this.agents.values()].map((agent) => ({ ...agent }));
  }

  /** Every enabled agent (the router's candidate set). */
  listEnabled(): readonly AgentDefinition[] {
    return this.list().filter((agent) => agent.enabled);
  }

  /** Flip the enabled toggle; returns the updated definition or null. */
  setEnabled(id: string, enabled: boolean): AgentDefinition | null {
    const current = this.agents.get(id);
    if (!current) return null;
    const next: AgentDefinition = { ...current, enabled, updatedAt: Date.now() };
    this.agents.set(id, next);
    return { ...next };
  }

  /** Agents declaring a capability (enabled ones first). */
  findByCapability(capability: AgentCapability): readonly AgentDefinition[] {
    return this.list()
      .filter((agent) => agent.capabilities.includes(capability))
      .sort((a, b) => Number(b.enabled) - Number(a.enabled));
  }

  /** Test seam: drop every registration. */
  clear(): void {
    this.agents.clear();
  }
}
