import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DatabaseClient,
  MIGRATIONS,
  MilestoneRepository,
  ProjectRepository,
  SprintRepository,
  StaticKeyProvider,
  TaskRepository,
} from '@titan/infrastructure-database';
import type { DatabaseImageStore } from '@titan/infrastructure-database';
import { NodeSqliteDriver } from '@titan/infrastructure-database/node';
import { ProjectEngine } from '@titan/core-project-engine';
import type { ProjectDataPort } from '@titan/types';

/**
 * Phase 9 project engine integration acceptance (016-MVP-Implementation-
 * Roadmap: Projects, Tasks, Milestones, Kanban, Roadmap, Dependencies;
 * gate: "Project Lifecycle Operational").
 *
 * These tests run against real database files on disk through the
 * NodeSqliteDriver (WAL mode) exactly like the desktop host would: the
 * Phase 9 repositories + the ProjectEngine prove the project
 * lifecycle, the Kanban workflow, dependency cycle rejection and the
 * roadmap timeline across a full client restart.
 */

const TEST_KEY = new Uint8Array(32).fill(31);
let workDir: string;

function dbFile(tag: string): string {
  return join(workDir, `titanos-p9-${tag}.db`);
}

function imageStoreFor(tag: string): DatabaseImageStore {
  // A file-backed image store mirrors the browser's IndexedDbImageStore
  // contract against real files (durability across "restarts").
  const path = join(workDir, `image-p9-${tag}.bin`);
  return {
    async load() {
      try {
        return new Uint8Array(readFileSync(path));
      } catch {
        return null;
      }
    },
    async save(_name: string, image: Uint8Array) {
      writeFileSync(path, image);
    },
    async remove() {
      rmSync(path, { force: true });
    },
  };
}

function openClient(tag: string, imageStore?: DatabaseImageStore): Promise<DatabaseClient> {
  return DatabaseClient.open({
    createDriver: () => new NodeSqliteDriver({ file: dbFile(tag) }),
    migrations: MIGRATIONS,
    databaseName: `titanos-p9-${tag}`,
    keyProvider: new StaticKeyProvider(TEST_KEY),
    ...(imageStore ? { imageStore } : {}),
  });
}

/** The four Phase 9 repositories bound to one client, as the shell wires them. */
class Repos {
  constructor(readonly client: DatabaseClient) {}
  get projects() {
    return new ProjectRepository(this.client, { record: () => undefined });
  }
  get tasks() {
    return new TaskRepository(this.client, { record: () => undefined });
  }
  get milestones() {
    return new MilestoneRepository(this.client, { record: () => undefined });
  }
  get sprints() {
    return new SprintRepository(this.client, { record: () => undefined });
  }
}

/** The shell's SqliteProjectPort, replayed over the repository handles. */
class Port implements ProjectDataPort {
  constructor(private readonly repos: Repos) {}

  async listProjects(filter = {}) { return this.repos.projects.listProjects(filter); }
  async getProject(id) { return this.repos.projects.getProject(id); }
  async createProject(input) { return this.repos.projects.createProject(input); }
  async updateProject(id, patch) { return this.repos.projects.updateProject(id, patch); }
  async removeProject(id) { return this.repos.projects.archiveProject(id); }
  async restoreProject(id) { return this.repos.projects.restoreProject(id); }
  async searchProjects(query, limit = 50) { return this.repos.projects.searchProjects(query, limit); }

  async listTasks(filter = {}) { return this.repos.tasks.listTasks(filter); }
  async getTask(id) { return this.repos.tasks.getTask(id); }
  async createTask(input) { return this.repos.tasks.createTask(input); }
  async updateTask(id, patch) { return this.repos.tasks.updateTask(id, patch); }
  async removeTask(id) { return this.repos.tasks.archiveTask(id); }
  async restoreTask(id) { return this.repos.tasks.restoreTask(id); }
  async searchTasks(query, limit = 50) { return this.repos.tasks.searchTasks(query, limit); }

  async listDependencies(projectId) { return this.repos.tasks.listDependencies(projectId); }
  async addDependency(dependency) { return this.repos.tasks.addDependency(dependency); }
  async removeDependency(id) { return this.repos.tasks.removeDependency(id); }

  async listMilestones(projectId) { return this.repos.milestones.listMilestones(projectId); }
  async getMilestone(id) { return this.repos.milestones.getMilestone(id); }
  async createMilestone(input) { return this.repos.milestones.createMilestone(input); }
  async updateMilestone(id, patch) { return this.repos.milestones.updateMilestone(id, patch); }
  async removeMilestone(id) { return this.repos.milestones.removeMilestone(id); }

  async listSprints(projectId) { return this.repos.sprints.listSprints(projectId); }
  async getSprint(id) { return this.repos.sprints.getSprint(id); }
  async createSprint(input) { return this.repos.sprints.createSprint(input); }
  async updateSprint(id, patch) { return this.repos.sprints.updateSprint(id, patch); }
  async removeSprint(id) { return this.repos.sprints.removeSprint(id); }

  async listAssignments(taskId) { return this.repos.tasks.listAssignments(taskId); }
  async addAssignment(assignment) { return this.repos.tasks.addAssignment(assignment); }
  async removeAssignment(id) { return this.repos.tasks.removeAssignment(id); }
}

beforeAll(() => {
  workDir = mkdtempSync(join(tmpdir(), 'titano-p9-'));
});

afterAll(() => {
  rmSync(workDir, { recursive: true, force: true });
});

describe('Phase 9 project engine integration', () => {
  it('creates the 0009_project schema on a fresh database', async () => {
    const client = await openClient('fresh');
    const tables = new Set(
      client
        .all("SELECT name FROM sqlite_master WHERE type IN ('table', 'view') ORDER BY name")
        .map((row) => String(row.name)),
    );
    for (const expected of [
      'projects', 'tasks', 'task_dependencies', 'milestones', 'sprints',
      'agent_assignments', 'projects_fts', 'tasks_fts',
    ]) {
      expect(tables.has(expected), `table ${expected} should exist`).toBe(true);
    }
    expect(client.migrations.status().latest).toBe('0011_marketplace');
    await client.close();
  });

  it('runs the project lifecycle end to end and survives a full client restart', async () => {
    const DAY = 86_400_000;
    const store = imageStoreFor('lifecycle');
    const client = await openClient('lifecycle', store);
    const repos = new Repos(client);
    const engine = new ProjectEngine({ data: new Port(repos) });

    // Project: DRAFT → ACTIVE.
    const project = await repos.projects.createProject({
      id: 'prj_aurora',
      name: 'Aurora launch',
      description: 'Ship the agentic desktop platform',
      status: 'DRAFT',
      priority: 'HIGH',
      category: 'SOFTWARE',
      owner: 'titan-lead',
    });
    await repos.projects.updateProject(project.id, { status: 'ACTIVE' });

    // Milestone + sprint first, so tasks can be scheduled into the
    // sprint and targeted at the milestone.
    const milestone = await repos.milestones.createMilestone({
      id: 'ms_mvp', projectId: project.id, title: 'MVP complete', targetDate: Date.now() + 30 * DAY,
    });
    const sprint = await repos.sprints.createSprint({
      id: 'sp_1', projectId: project.id, name: 'Sprint 1', startDate: Date.now() - 2 * DAY, endDate: Date.now() + 12 * DAY,
    });
    await repos.sprints.updateSprint(sprint.id, { status: 'ACTIVE' });
    await repos.milestones.updateMilestone(milestone.id, { status: 'IN_PROGRESS' });

    // Tasks: three tasks, one completed, one in progress, one blocked;
    // the first two are scheduled into the sprint.
    await repos.tasks.createTask({ id: 'tsk_schema', projectId: project.id, title: 'Design the project schema', priority: 'HIGH', sprintId: sprint.id, milestoneId: milestone.id });
    await repos.tasks.createTask({ id: 'tsk_api', projectId: project.id, title: 'Ship the REST API', priority: 'CRITICAL', dueDate: Date.now() + 5 * DAY, sprintId: sprint.id, milestoneId: milestone.id });
    await repos.tasks.createTask({ id: 'tsk_docs', projectId: project.id, title: 'Write the user docs', priority: 'TRIVIAL', status: 'BLOCKED' });
    await repos.tasks.updateTask('tsk_schema', { status: 'DONE' });
    await repos.tasks.updateTask('tsk_api', { status: 'IN_PROGRESS' });

    // Dependency: schema blocks the API; the cycle back is rejected.
    await repos.tasks.addDependency({
      id: 'dep_1', sourceTaskId: 'tsk_schema', targetTaskId: 'tsk_api', type: 'BLOCKS', createdAt: Date.now(),
    });
    await expect(
      repos.tasks.addDependency({ id: 'dep_2', sourceTaskId: 'tsk_api', targetTaskId: 'tsk_schema', type: 'BLOCKS', createdAt: Date.now() }),
    ).rejects.toThrow(/cycle/);

    // Agent assignment.
    await repos.tasks.addAssignment({
      id: 'asg_1', taskId: 'tsk_docs', agentId: 'research-agent', instructions: 'Survey documentation platforms', createdAt: Date.now(),
    });

    // Engine reads: progress, health, board, roadmap (Project Lifecycle Operational).
    const progress = await engine.computeProgress(project.id);
    expect(progress.doneTasks).toBe(1);
    expect(progress.totalTasks).toBe(3);
    expect(progress.taskCompletion).toBe(33);

    const health = await engine.computeHealth(project.id);
    // 23% completion + one of two open tasks blocked + no missed dates:
    // 23*0.55 + 50*0.2 + 100*0.15 + 100*0.1 = 48 -> the AT_RISK band
    // (012 section 37).
    expect(health.category).toBe('AT_RISK');
    expect(health.factors.blockedWork).toBe(1);

    const board = await engine.buildBoard(project.id);
    expect(board.find((column) => column.status === 'DONE')?.tasks.map((task) => task.id)).toEqual(['tsk_schema']);
    expect(board.find((column) => column.status === 'BLOCKED')?.tasks.map((task) => task.id)).toEqual(['tsk_docs']);

    const readiness = await engine.readinessMap(project.id);
    expect(readiness.get('tsk_api')).toBe(true);

    const roadmap = await engine.buildRoadmap(project.id, 'MONTHLY');
    expect(roadmap.groups.length).toBeGreaterThanOrEqual(1);

    const analytics = await engine.sprintAnalytics(sprint);
    // Two tasks are scheduled into the sprint; one of them is done.
    expect(analytics.totalTasks).toBe(2);
    expect(analytics.doneTasks).toBe(1);
    expect(analytics.completionRate).toBe(50);

    await client.flush();
    await client.close();

    // ---- Full client restart: reopen the same file, everything survives.
    const restarted = await openClient('lifecycle', store);
    expect(restarted.migrationsAppliedAtOpen).toHaveLength(0);
    const reposAfter = new Repos(restarted);
    const projectAfter = await reposAfter.projects.getProject('prj_aurora');
    expect(projectAfter?.status).toBe('ACTIVE');
    expect(projectAfter?.name).toBe('Aurora launch');

    const tasksAfter = await reposAfter.tasks.listTasks({ projectId: 'prj_aurora' });
    expect(tasksAfter).toHaveLength(3);
    expect(tasksAfter.find((task) => task.id === 'tsk_schema')?.status).toBe('DONE');

    const depsAfter = await reposAfter.tasks.listDependencies('prj_aurora');
    expect(depsAfter.map((edge) => edge.id)).toEqual(['dep_1']);

    const milestoneAfter = await reposAfter.milestones.getMilestone('ms_mvp');
    expect(milestoneAfter?.status).toBe('IN_PROGRESS');

    const sprintAfter = await reposAfter.sprints.findActiveSprint('prj_aurora');
    expect(sprintAfter?.id).toBe('sp_1');

    const assignmentsAfter = await reposAfter.tasks.listAssignments('tsk_docs');
    expect(assignmentsAfter.map((assignment) => assignment.agentId)).toEqual(['research-agent']);

    // FTS5 search survives the restart (012 section 35).
    const hits = await reposAfter.projects.searchProjects('aurora');
    expect(hits.map((hit) => hit.id)).toEqual(['prj_aurora']);
    const taskHits = await reposAfter.tasks.searchTasks('REST API');
    expect(taskHits.map((hit) => hit.id)).toEqual(['tsk_api']);

    await restarted.close();
  });

  it('archives projects softly and the engine degrades to the in-memory port without a database', async () => {
    const client = await openClient('archive');
    const repos = new Repos(client);
    await repos.projects.createProject({ id: 'prj_doomed', name: 'Doomed' });
    await repos.projects.archiveProject('prj_doomed');
    expect(await repos.projects.listProjects({})).toHaveLength(0);
    expect(await repos.projects.getProject('prj_doomed')).toBeNull();
    const restored = await repos.projects.restoreProject('prj_doomed');
    expect(restored?.deletedAt).toBeNull();
    await client.close();

    // No database: the in-memory port keeps the engine fully usable.
    const engine = new ProjectEngine({
      data: new (await import('@titan/core-project-engine')).InMemoryProjectDataPort(),
    });
    const project = await engine['data'].createProject({ id: 'prj_mem', name: 'Session work' });
    await engine['data'].createTask({ id: 'tsk_mem', projectId: project.id, title: 'Write the spec' });
    const board = await engine.buildBoard('prj_mem');
    expect(board.find((column) => column.status === 'BACKLOG')?.tasks).toHaveLength(1);
  });

  it('rolls back and re-applies schema steps on a real file', async () => {
    const client = await openClient('rollback');
    // Two steps back: the Phase 11 marketplace ledger and the Phase 10
    // agent tables disappear; projects stay.
    expect(client.migrations.rollback(2)).toEqual(['0011_marketplace', '0010_agent']);
    expect(
      client.get("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'agent_runs'")?.n,
    ).toBe(0);
    expect(
      client.get("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'marketplace_installs'")?.n,
    ).toBe(0);
    expect(
      client.get("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'projects'")?.n,
    ).toBe(1);
    // Two more steps back: the project tables disappear too.
    expect(client.migrations.rollback(2)).toEqual(['0009_project', '0008_memory']);
    expect(
      client.get("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'projects'")?.n,
    ).toBe(0);
    // Re-apply restores everything.
    expect(client.migrations.applyAll()).toHaveLength(4);
    expect(
      client.get("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'projects'")?.n,
    ).toBe(1);
    expect(
      client.get("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'agent_runs'")?.n,
    ).toBe(1);
    await client.close();
  });
});
