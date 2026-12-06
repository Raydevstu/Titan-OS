/**
 * MilestoneRepository - milestones (012-Project-and-Work-Management-
 * Engine-Spec section 16): major achievements with target dates and
 * the PLANNED → IN_PROGRESS → REACHED lifecycle. Soft-deleted like
 * every Phase 3+ entity.
 */
import type {
  CreateMilestoneInput,
  Milestone,
  MilestoneStatus,
  UpdateMilestoneInput,
} from '@titan/types';
import {
  createMilestoneInputSchema,
  milestoneSchema,
  updateMilestoneInputSchema,
} from '@titan/validation';
import type { DatabaseClient } from '../client';
import type { AuditSink } from './audit';
import { BaseRepository } from './base_repository';
import type { SqlRow } from '../provider/driver';
import { integerOrNull, text } from './rows';

const MILESTONE_COLUMNS =
  'id, project_id, title, description, target_date, status, created_at, updated_at, deleted_at';

export class MilestoneRepository extends BaseRepository<Milestone> {
  constructor(client: DatabaseClient, audit: AuditSink) {
    super(client, audit, {
      table: 'milestones',
      columns: [
        'id', 'project_id', 'title', 'description', 'target_date',
        'status', 'created_at', 'updated_at', 'deleted_at',
      ],
      entityName: 'milestone',
      softDelete: true,
      schema: milestoneSchema,
      mapRow: mapMilestoneRow,
      mapEntity: (milestone) => [
        milestone.id,
        milestone.projectId,
        milestone.title,
        milestone.description,
        milestone.targetDate,
        milestone.status,
        milestone.createdAt,
        milestone.updatedAt,
        milestone.deletedAt,
      ],
    });
  }

  /** Create a milestone with the 012 section 16 defaults. */
  async createMilestone(input: CreateMilestoneInput): Promise<Milestone> {
    const payload = createMilestoneInputSchema.parse(input);
    const now = Date.now();
    return this.create({
      id: payload.id,
      projectId: payload.projectId,
      title: payload.title,
      description: payload.description ?? '',
      targetDate: payload.targetDate ?? null,
      status: payload.status ?? 'PLANNED',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
  }

  /** Update a milestone; undefined fields keep their current values. */
  async updateMilestone(id: string, patch: UpdateMilestoneInput): Promise<Milestone | null> {
    const payload = updateMilestoneInputSchema.parse(patch);
    const current = await this.findById(id);
    if (!current) return null;
    return this.update(id, {
      ...current,
      ...(payload.title !== undefined ? { title: payload.title } : {}),
      ...(payload.description !== undefined ? { description: payload.description } : {}),
      ...(payload.targetDate !== undefined ? { targetDate: payload.targetDate } : {}),
      ...(payload.status !== undefined ? { status: payload.status } : {}),
      ...(payload.deletedAt !== undefined ? { deletedAt: payload.deletedAt } : {}),
    });
  }

  /** Remove a milestone (soft delete). */
  async removeMilestone(id: string): Promise<void> {
    await this.delete(id);
  }

  /** One milestone, any state (check deletedAt). */
  async getMilestone(id: string): Promise<Milestone | null> {
    return this.findById(id);
  }

  /** A project's live milestones ordered by target date (012 section 16). */
  async listMilestones(projectId: string): Promise<readonly Milestone[]> {
    const rows = this.client.all(
      `SELECT ${MILESTONE_COLUMNS} FROM milestones
       WHERE project_id = ? AND deleted_at IS NULL
       ORDER BY target_date IS NULL, target_date ASC, created_at ASC`,
      [projectId],
    );
    return rows.map((row) => mapMilestoneRow(row));
  }
}

function mapMilestoneRow(row: SqlRow): Milestone {
  return {
    id: text(row, 'id'),
    projectId: text(row, 'project_id'),
    title: text(row, 'title'),
    description: text(row, 'description'),
    targetDate: integerOrNull(row, 'target_date'),
    status: text(row, 'status') as MilestoneStatus,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    deletedAt: integerOrNull(row, 'deleted_at'),
  };
}
