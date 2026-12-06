/**
 * SprintRepository - sprints (012-Project-and-Work-Management-Engine-
 * Spec section 18): time-boxed execution windows with the PLANNED →
 * ACTIVE → COMPLETED lifecycle. Soft-deleted like every entity.
 */
import type {
  CreateSprintInput,
  Sprint,
  SprintStatus,
  UpdateSprintInput,
} from '@titan/types';
import {
  createSprintInputSchema,
  sprintSchema,
  updateSprintInputSchema,
} from '@titan/validation';
import type { DatabaseClient } from '../client';
import type { AuditSink } from './audit';
import { BaseRepository } from './base_repository';
import type { SqlRow } from '../provider/driver';
import { integerOrNull, text } from './rows';

const SPRINT_COLUMNS =
  'id, project_id, name, start_date, end_date, status, created_at, updated_at, deleted_at';

export class SprintRepository extends BaseRepository<Sprint> {
  constructor(client: DatabaseClient, audit: AuditSink) {
    super(client, audit, {
      table: 'sprints',
      columns: [
        'id', 'project_id', 'name', 'start_date', 'end_date',
        'status', 'created_at', 'updated_at', 'deleted_at',
      ],
      entityName: 'sprint',
      softDelete: true,
      schema: sprintSchema,
      mapRow: mapSprintRow,
      mapEntity: (sprint) => [
        sprint.id,
        sprint.projectId,
        sprint.name,
        sprint.startDate,
        sprint.endDate,
        sprint.status,
        sprint.createdAt,
        sprint.updatedAt,
        sprint.deletedAt,
      ],
    });
  }

  /** Create a sprint (window must end after it starts). */
  async createSprint(input: CreateSprintInput): Promise<Sprint> {
    const payload = createSprintInputSchema.parse(input);
    const now = Date.now();
    return this.create({
      id: payload.id,
      projectId: payload.projectId,
      name: payload.name,
      startDate: payload.startDate,
      endDate: payload.endDate,
      status: payload.status ?? 'PLANNED',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
  }

  /** Update a sprint; undefined fields keep their current values. */
  async updateSprint(id: string, patch: UpdateSprintInput): Promise<Sprint | null> {
    const payload = updateSprintInputSchema.parse(patch);
    const current = await this.findById(id);
    if (!current) return null;
    return this.update(id, {
      ...current,
      ...(payload.name !== undefined ? { name: payload.name } : {}),
      ...(payload.startDate !== undefined ? { startDate: payload.startDate } : {}),
      ...(payload.endDate !== undefined ? { endDate: payload.endDate } : {}),
      ...(payload.status !== undefined ? { status: payload.status } : {}),
      ...(payload.deletedAt !== undefined ? { deletedAt: payload.deletedAt } : {}),
    });
  }

  /** Remove a sprint (soft delete). */
  async removeSprint(id: string): Promise<void> {
    await this.delete(id);
  }

  /** One sprint, any state (check deletedAt). */
  async getSprint(id: string): Promise<Sprint | null> {
    return this.findById(id);
  }

  /** A project's live sprints ordered by start date (012 section 18). */
  async listSprints(projectId: string): Promise<readonly Sprint[]> {
    const rows = this.client.all(
      `SELECT ${SPRINT_COLUMNS} FROM sprints
       WHERE project_id = ? AND deleted_at IS NULL
       ORDER BY start_date ASC, id ASC`,
      [projectId],
    );
    return rows.map((row) => mapSprintRow(row));
  }

  /** A project's currently ACTIVE sprint, if any (012 section 18). */
  async findActiveSprint(projectId: string): Promise<Sprint | null> {
    const row = this.client.get(
      `SELECT ${SPRINT_COLUMNS} FROM sprints
       WHERE project_id = ? AND status = 'ACTIVE' AND deleted_at IS NULL
       ORDER BY start_date ASC LIMIT 1`,
      [projectId],
    );
    return row ? mapSprintRow(row) : null;
  }
}

function mapSprintRow(row: SqlRow): Sprint {
  return {
    id: text(row, 'id'),
    projectId: text(row, 'project_id'),
    name: text(row, 'name'),
    startDate: Number(row.start_date),
    endDate: Number(row.end_date),
    status: text(row, 'status') as SprintStatus,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    deletedAt: integerOrNull(row, 'deleted_at'),
  };
}
