/**
 * ProjectRepository - projects, FTS5 search and soft delete / restore
 * (007 section 19 / 012-Project-and-Work-Management-Engine-Spec
 * sections 6-9). Projects own the Phase 9 lifecycle: DRAFT → PLANNED →
 * ACTIVE → … → COMPLETED, with deleted_at doubling as the ARCHIVED
 * terminal state, exactly like notes and memories.
 */
import type {
  CreateProjectInput,
  ListProjectsFilter,
  Project,
  ProjectCategory,
  ProjectPriority,
  ProjectStatus,
  UpdateProjectInput,
} from '@titan/types';
import {
  createProjectInputSchema,
  projectSchema,
  updateProjectInputSchema,
} from '@titan/validation';
import type { DatabaseClient } from '../client';
import type { AuditSink } from './audit';
import { BaseRepository } from './base_repository';
import type { SqlRow } from '../provider/driver';
import { integerOrNull, text } from './rows';

const PROJECT_COLUMNS =
  'id, name, description, status, priority, category, owner, workspace_id, created_at, updated_at, deleted_at';

/** Same columns, qualified for queries joining projects_fts. */
const PROJECT_COLUMNS_QUALIFIED = PROJECT_COLUMNS.split(', ')
  .map((column) => `p.${column}`)
  .join(', ');

export class ProjectRepository extends BaseRepository<Project> {
  constructor(client: DatabaseClient, audit: AuditSink) {
    super(client, audit, {
      table: 'projects',
      columns: [
        'id', 'name', 'description', 'status', 'priority', 'category',
        'owner', 'workspace_id', 'created_at', 'updated_at', 'deleted_at',
      ],
      entityName: 'project',
      softDelete: true,
      schema: projectSchema,
      mapRow: mapProjectRow,
      mapEntity: (project) => [
        project.id,
        project.name,
        project.description,
        project.status,
        project.priority,
        project.category,
        project.owner,
        project.workspaceId,
        project.createdAt,
        project.updatedAt,
        project.deletedAt,
      ],
    });
  }

  /** Create a project with the 012 section 6 defaults. */
  async createProject(input: CreateProjectInput): Promise<Project> {
    const payload = createProjectInputSchema.parse(input);
    const now = Date.now();
    return this.create({
      id: payload.id,
      name: payload.name,
      description: payload.description ?? '',
      status: payload.status ?? 'DRAFT',
      priority: payload.priority ?? 'MEDIUM',
      category: payload.category ?? 'SOFTWARE',
      owner: payload.owner ?? '',
      workspaceId: payload.workspaceId ?? '',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
  }

  /** Update a project; undefined fields keep their current values. */
  async updateProject(id: string, patch: UpdateProjectInput): Promise<Project | null> {
    const payload = updateProjectInputSchema.parse(patch);
    const current = await this.findById(id);
    if (!current) return null;
    return this.update(id, {
      ...current,
      ...(payload.name !== undefined ? { name: payload.name } : {}),
      ...(payload.description !== undefined ? { description: payload.description } : {}),
      ...(payload.status !== undefined ? { status: payload.status } : {}),
      ...(payload.priority !== undefined ? { priority: payload.priority } : {}),
      ...(payload.category !== undefined ? { category: payload.category } : {}),
      ...(payload.owner !== undefined ? { owner: payload.owner } : {}),
      ...(payload.workspaceId !== undefined ? { workspaceId: payload.workspaceId } : {}),
      ...(payload.deletedAt !== undefined ? { deletedAt: payload.deletedAt } : {}),
    });
  }

  /** Archive a project (soft delete; the terminal ARCHIVED state). */
  async archiveProject(id: string): Promise<void> {
    await this.delete(id);
  }

  /** Restore an archived project. */
  async restoreProject(id: string): Promise<Project | null> {
    return this.restore(id);
  }

  /** One project, any state (check deletedAt). */
  async getProject(id: string): Promise<Project | null> {
    return this.findById(id);
  }

  /** List projects filtered by status / category / workspace (012 section 6). */
  async listProjects(filter: ListProjectsFilter = {}): Promise<readonly Project[]> {
    const conditions: string[] = [];
    const params: (string | number)[] = [];
    if (!filter.includeArchived) conditions.push('deleted_at IS NULL');
    if (filter.status) {
      conditions.push('status = ?');
      params.push(filter.status);
    }
    if (filter.category) {
      conditions.push('category = ?');
      params.push(filter.category);
    }
    if (filter.workspaceId) {
      conditions.push('workspace_id = ?');
      params.push(filter.workspaceId);
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const limit = Math.max(1, Math.min(filter.limit ?? 500, 2000));
    const rows = this.client.all(
      `SELECT ${PROJECT_COLUMNS} FROM projects ${where}
       ORDER BY updated_at DESC, id ASC LIMIT ?`,
      [...params, limit],
    );
    return rows.map((row) => mapProjectRow(row));
  }

  /**
   * Keyword search over the FTS5 index (012 section 35: projects are
   * searchable). The query is quoted so user input cannot break MATCH
   * syntax.
   */
  async searchProjects(query: string, limit = 50): Promise<readonly Project[]> {
    const trimmed = query.trim();
    if (trimmed.length === 0) return [];
    const match = `"${trimmed.replace(/"/g, '""')}"`;
    const rows = this.client.all(
      `SELECT ${PROJECT_COLUMNS_QUALIFIED}
       FROM projects_fts f JOIN projects p ON p.rowid = f.rowid
       WHERE projects_fts MATCH ? AND p.deleted_at IS NULL
       ORDER BY rank LIMIT ?`,
      [match, Math.max(1, Math.min(limit, 200))],
    );
    return rows.map((row) => mapProjectRow(row));
  }
}

function mapProjectRow(row: SqlRow): Project {
  return {
    id: text(row, 'id'),
    name: text(row, 'name'),
    description: text(row, 'description'),
    status: text(row, 'status') as ProjectStatus,
    priority: text(row, 'priority') as ProjectPriority,
    category: text(row, 'category') as ProjectCategory,
    owner: text(row, 'owner'),
    workspaceId: text(row, 'workspace_id'),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    deletedAt: integerOrNull(row, 'deleted_at'),
  };
}
