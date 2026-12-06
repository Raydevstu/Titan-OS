/**
 * SqliteSessionStorage - the Phase 3 swap point for the core
 * workspace-engine's SessionStorage contract (008 sections 18+26):
 * crash-recovery sessions move from localStorage to the
 * workspace_sessions table.
 *
 * TypeScript structural typing keeps the layering clean: this adapter
 * satisfies core's SessionStorage interface without infrastructure
 * importing core (007 section 2: infrastructure sits below core).
 */
import type { WorkspaceSession } from '@titan/types';
import type { WorkspaceRepository } from '../repositories/workspace_repository';

/** Structural implementation of core SessionStorage (read/write/clear). */
export class SqliteSessionStorage {
  constructor(private readonly repository: WorkspaceRepository) {}

  /** Parse and return the persisted session, or null. */
  read(workspaceId: string): unknown {
    return this.repository.readSession(workspaceId);
  }

  /** Persist the session (synchronous upsert into workspace_sessions). */
  write(workspaceId: string, session: WorkspaceSession): void {
    this.repository.saveSession(workspaceId, session);
  }

  /** Drop the persisted session. */
  clear(workspaceId: string): void {
    this.repository.clearSession(workspaceId);
  }
}
