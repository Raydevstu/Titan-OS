/**
 * TaskRepository - tasks, dependencies, agent assignments and FTS5
 * search (012-Project-and-Work-Management-Engine-Spec sections 10-15,
 * 22-23). Tasks are soft-deleted; `position` keeps the Kanban order
 * stable per status column (012 section 19). Dependencies are typed,
 * directed edges (012 section 14) and the scheduling edges (BLOCKS /
 * REQUIRES) are cycle-checked before insert - a cyclic dependency
 * graph can never be persisted.
 */
import type {
  AgentAssignment,
  CreateTaskInput,
  ListTasksFilter,
  Task,
  TaskDependency,
  TaskDependencyType,
  TaskPriority,
  TaskStatus,
  TaskType,
  UpdateTaskInput,
} from '@titan/types';
import {
  agentAssignmentSchema,
  createTaskInputSchema,
  taskDependencySchema,
  taskSchema,
  updateTaskInputSchema,
} from '@titan/validation';
import type { DatabaseClient } from '../client';
import type { AuditSink } from './audit';
import { BaseRepository } from './base_repository';
import type { SqlRow } from '../provider/driver';
import { numberOrNull, text, textOrNull } from './rows';

const TASK_COLUMNS =
  'id, project_id, title, description, status, priority, task_type, assignee, ' +
  'estimate, due_date, sprint_id, milestone_id, position, created_at, updated_at, deleted_at';

/** Same columns, qualified for queries joining tasks_fts. */
const TASK_COLUMNS_QUALIFIED = TASK_COLUMNS.split(', ')
  .map((column) => `t.${column}`)
  .join(', ');

/** Dependency types that create scheduling order (012 section 14). */
const SCHEDULING_DEPENDENCY_TYPES: readonly string[] = ['BLOCKS', 'REQUIRES'];

export class TaskRepository extends BaseRepository<Task> {
  constructor(client: DatabaseClient, audit: AuditSink) {
    super(client, audit, {
      table: 'tasks',
      columns: [
        'id', 'project_id', 'title', 'description', 'status', 'priority', 'task_type',
        'assignee', 'estimate', 'due_date', 'sprint_id', 'milestone_id', 'position',
        'created_at', 'updated_at', 'deleted_at',
      ],
      entityName: 'task',
      softDelete: true,
      schema: taskSchema,
      mapRow: mapTaskRow,
      mapEntity: (task) => [
        task.id,
        task.projectId,
        task.title,
        task.description,
        task.status,
        task.priority,
        task.type,
        task.assignee,
        task.estimate,
        task.dueDate,
        task.sprintId,
        task.milestoneId,
        task.position,
        task.createdAt,
        task.updatedAt,
        task.deletedAt,
      ],
    });
  }

  /** Create a task at the end of its status column (012 section 19). */
  async createTask(input: CreateTaskInput): Promise<Task> {
    const payload = createTaskInputSchema.parse(input);
    const now = Date.now();
    const status = payload.status ?? 'BACKLOG';
    const position = await this.nextPosition(payload.projectId, status);
    return this.create({
      id: payload.id,
      projectId: payload.projectId,
      title: payload.title,
      description: payload.description ?? '',
      status,
      priority: payload.priority ?? 'MEDIUM',
      type: payload.type ?? 'FEATURE',
      assignee: payload.assignee ?? '',
      estimate: payload.estimate ?? null,
      dueDate: payload.dueDate ?? null,
      sprintId: payload.sprintId ?? null,
      milestoneId: payload.milestoneId ?? null,
      position,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
  }

  /** Update a task; status changes reposition at the end of the new column. */
  async updateTask(id: string, patch: UpdateTaskInput): Promise<Task | null> {
    const payload = updateTaskInputSchema.parse(patch);
    const current = await this.getTask(id);
    if (!current) return null;
    let position = current.position;
    if (payload.status !== undefined && payload.status !== current.status) {
      position = patch.position ?? (await this.nextPosition(current.projectId, payload.status));
    } else if (patch.position !== undefined) {
      position = patch.position;
    }
    return this.update(id, {
      ...current,
      ...(payload.title !== undefined ? { title: payload.title } : {}),
      ...(payload.description !== undefined ? { description: payload.description } : {}),
      ...(payload.status !== undefined ? { status: payload.status } : {}),
      ...(payload.priority !== undefined ? { priority: payload.priority } : {}),
      ...(payload.type !== undefined ? { type: payload.type } : {}),
      ...(payload.assignee !== undefined ? { assignee: payload.assignee } : {}),
      ...(payload.estimate !== undefined ? { estimate: payload.estimate } : {}),
      ...(payload.dueDate !== undefined ? { dueDate: payload.dueDate } : {}),
      ...(payload.sprintId !== undefined ? { sprintId: payload.sprintId } : {}),
      ...(payload.milestoneId !== undefined ? { milestoneId: payload.milestoneId } : {}),
      ...(payload.deletedAt !== undefined ? { deletedAt: payload.deletedAt } : {}),
      position,
    });
  }

  /** Archive a task (soft delete). */
  async archiveTask(id: string): Promise<void> {
    await this.delete(id);
  }

  /** Restore an archived task. */
  async restoreTask(id: string): Promise<Task | null> {
    return this.restore(id);
  }

  /** One task, any state (check deletedAt). */
  async getTask(id: string): Promise<Task | null> {
    return this.findById(id);
  }

  /** List tasks filtered by project / status / assignee / sprint / milestone. */
  async listTasks(filter: ListTasksFilter = {}): Promise<readonly Task[]> {
    const conditions: string[] = [];
    const params: (string | number)[] = [];
    if (!filter.includeArchived) conditions.push('deleted_at IS NULL');
    if (filter.projectId) {
      conditions.push('project_id = ?');
      params.push(filter.projectId);
    }
    if (filter.status) {
      conditions.push('status = ?');
      params.push(filter.status);
    }
    if (filter.assignee) {
      conditions.push('assignee = ?');
      params.push(filter.assignee);
    }
    if (filter.sprintId) {
      conditions.push('sprint_id = ?');
      params.push(filter.sprintId);
    }
    if (filter.milestoneId) {
      conditions.push('milestone_id = ?');
      params.push(filter.milestoneId);
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const limit = Math.max(1, Math.min(filter.limit ?? 2000, 5000));
    const rows = this.client.all(
      `SELECT ${TASK_COLUMNS} FROM tasks ${where}
       ORDER BY status ASC, position ASC, id ASC LIMIT ?`,
      [...params, limit],
    );
    return rows.map((row) => mapTaskRow(row));
  }

  /**
   * Keyword search over the FTS5 index (012 section 35: tasks are
   * searchable). The query is quoted so user input cannot break MATCH
   * syntax.
   */
  async searchTasks(query: string, limit = 50): Promise<readonly Task[]> {
    const trimmed = query.trim();
    if (trimmed.length === 0) return [];
    const match = `"${trimmed.replace(/"/g, '""')}"`;
    const rows = this.client.all(
      `SELECT ${TASK_COLUMNS_QUALIFIED}
       FROM tasks_fts f JOIN tasks t ON t.rowid = f.rowid
       WHERE tasks_fts MATCH ? AND t.deleted_at IS NULL
       ORDER BY rank LIMIT ?`,
      [match, Math.max(1, Math.min(limit, 200))],
    );
    return rows.map((row) => mapTaskRow(row));
  }

  /** Next free position at the end of a status column. */
  async nextPosition(projectId: string, status: TaskStatus): Promise<number> {
    const row = this.client.get(
      `SELECT MAX(position) AS max FROM tasks WHERE project_id = ? AND status = ? AND deleted_at IS NULL`,
      [projectId, status],
    );
    return (Number(row?.max ?? 0) || 0) + 1;
  }

  // ------------------------------------------------------------------
  // Dependencies (012 sections 14-15)
  // ------------------------------------------------------------------

  /** Every dependency edge in a project, oldest first. */
  async listDependencies(projectId: string): Promise<readonly TaskDependency[]> {
    const rows = this.client.all(
      `SELECT d.id, d.source_task_id, d.target_task_id, d.dependency_type, d.created_at
       FROM task_dependencies d
       JOIN tasks t ON t.id = d.source_task_id
       WHERE t.project_id = ?
       ORDER BY d.created_at ASC`,
      [projectId],
    );
    return rows.map((row) => ({
      id: text(row, 'id'),
      sourceTaskId: text(row, 'source_task_id'),
      targetTaskId: text(row, 'target_task_id'),
      type: text(row, 'dependency_type') as TaskDependencyType,
      createdAt: Number(row.created_at),
    }));
  }

  /**
   * Add a dependency edge. Cycles over the scheduling edges (BLOCKS /
   * REQUIRES) are rejected before insert - `target → … → source` is a
   * walk that must not close. Duplicate and self edges are rejected by
   * the schema / the unique index.
   */
  async addDependency(dependency: TaskDependency): Promise<TaskDependency> {
    const validated = taskDependencySchema.parse(dependency);
    if (SCHEDULING_DEPENDENCY_TYPES.includes(validated.type)) {
      if (await this.wouldCycle(validated.sourceTaskId, validated.targetTaskId)) {
        throw new Error(
          `dependency rejected - it would create a cycle (${validated.sourceTaskId} → ${validated.targetTaskId})`,
        );
      }
    }
    this.client.withTransaction(['task_dependencies'], () => {
      this.client.run(
        `INSERT INTO task_dependencies (id, source_task_id, target_task_id, dependency_type, created_at)
         VALUES (?, ?, ?, ?, ?)`,
        [
          validated.id,
          validated.sourceTaskId,
          validated.targetTaskId,
          validated.type,
          validated.createdAt,
        ],
      );
    });
    this.audit.record({
      entity: 'task_dependency',
      entityId: validated.id,
      action: 'CREATE',
      timestamp: Date.now(),
    });
    return validated;
  }

  /** Remove a dependency edge. */
  async removeDependency(id: string): Promise<void> {
    this.client.withTransaction(['task_dependencies'], () => {
      this.client.run('DELETE FROM task_dependencies WHERE id = ?', [id]);
    });
    this.audit.record({
      entity: 'task_dependency',
      entityId: id,
      action: 'DELETE',
      timestamp: Date.now(),
    });
  }

  /** Whether adding source → target closes a scheduling cycle. */
  private async wouldCycle(sourceTaskId: string, targetTaskId: string): Promise<boolean> {
    // Adding source → target cycles when target already reaches source
    // through existing scheduling edges (walk the successors of target).
    const visited = new Set<string>([targetTaskId]);
    const queue = [targetTaskId];
    while (queue.length > 0) {
      const current = queue.shift() as string;
      if (current === sourceTaskId) return true;
      const successors = this.client.all(
        `SELECT target_task_id FROM task_dependencies
         WHERE source_task_id = ? AND dependency_type IN ('BLOCKS', 'REQUIRES')`,
        [current],
      );
      for (const row of successors) {
        const next = text(row, 'target_task_id');
        if (!visited.has(next)) {
          visited.add(next);
          queue.push(next);
        }
      }
    }
    return false;
  }

  // ------------------------------------------------------------------
  // Agent assignments (012 sections 22-23)
  // ------------------------------------------------------------------

  /** Assignments recorded against one task. */
  async listAssignments(taskId: string): Promise<readonly AgentAssignment[]> {
    const rows = this.client.all(
      `SELECT id, task_id, agent_id, instructions, created_at
       FROM agent_assignments WHERE task_id = ? ORDER BY created_at ASC`,
      [taskId],
    );
    return rows.map((row) => ({
      id: text(row, 'id'),
      taskId: text(row, 'task_id'),
      agentId: text(row, 'agent_id'),
      instructions: text(row, 'instructions'),
      createdAt: Number(row.created_at),
    }));
  }

  /** Add an agent assignment (validated; duplicates throw). */
  async addAssignment(assignment: AgentAssignment): Promise<AgentAssignment> {
    const validated = agentAssignmentSchema.parse(assignment);
    this.client.withTransaction(['agent_assignments'], () => {
      this.client.run(
        `INSERT INTO agent_assignments (id, task_id, agent_id, instructions, created_at)
         VALUES (?, ?, ?, ?, ?)`,
        [
          validated.id,
          validated.taskId,
          validated.agentId,
          validated.instructions,
          validated.createdAt,
        ],
      );
    });
    this.audit.record({
      entity: 'agent_assignment',
      entityId: validated.id,
      action: 'CREATE',
      timestamp: Date.now(),
    });
    return validated;
  }

  /** Remove an agent assignment. */
  async removeAssignment(id: string): Promise<void> {
    this.client.withTransaction(['agent_assignments'], () => {
      this.client.run('DELETE FROM agent_assignments WHERE id = ?', [id]);
    });
    this.audit.record({
      entity: 'agent_assignment',
      entityId: id,
      action: 'DELETE',
      timestamp: Date.now(),
    });
  }
}

function mapTaskRow(row: SqlRow): Task {
  return {
    id: text(row, 'id'),
    projectId: text(row, 'project_id'),
    title: text(row, 'title'),
    description: text(row, 'description'),
    status: text(row, 'status') as TaskStatus,
    priority: text(row, 'priority') as TaskPriority,
    type: text(row, 'task_type') as TaskType,
    assignee: text(row, 'assignee'),
    estimate: numberOrNull(row, 'estimate'),
    dueDate: row.due_date === null || row.due_date === undefined ? null : Number(row.due_date),
    sprintId: textOrNull(row, 'sprint_id'),
    milestoneId: textOrNull(row, 'milestone_id'),
    position: Number(row.position ?? 0),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    deletedAt: row.deleted_at === null || row.deleted_at === undefined ? null : Number(row.deleted_at),
  };
}
