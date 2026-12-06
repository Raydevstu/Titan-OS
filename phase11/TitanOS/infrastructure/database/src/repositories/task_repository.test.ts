import { beforeEach, describe, expect, it } from 'vitest';
import { DatabaseClient } from '../client';
import { MIGRATIONS } from '../migrations/registry';
import { NodeSqliteDriver } from '../provider/node-driver';
import { StaticKeyProvider } from '../crypto/cipher';
import { InMemoryAuditSink } from './audit';
import { ProjectRepository } from './project_repository';
import { TaskRepository } from './task_repository';

const TEST_KEY = new Uint8Array(32).fill(31);
const audit = new InMemoryAuditSink();
let client: DatabaseClient;
let projects: ProjectRepository;
let tasks: TaskRepository;

beforeEach(async () => {
  client = await DatabaseClient.open({
    createDriver: () => new NodeSqliteDriver({ file: ':memory:' }),
    migrations: MIGRATIONS,
    databaseName: 'task-repo-test',
    keyProvider: new StaticKeyProvider(TEST_KEY),
  });
  projects = new ProjectRepository(client, audit);
  tasks = new TaskRepository(client, audit);
  audit.clear();
});

describe('TaskRepository (012 sections 10-13, 19)', () => {
  beforeEach(async () => {
    await projects.createProject({ id: 'prj_1', name: 'Aurora' });
  });

  it('creates tasks with defaults and positions them at the column end', async () => {
    const first = await tasks.createTask({ id: 'tsk_1', projectId: 'prj_1', title: 'Design schema' });
    const second = await tasks.createTask({ id: 'tsk_2', projectId: 'prj_1', title: 'Ship API' });
    expect(first.status).toBe('BACKLOG');
    expect(first.priority).toBe('MEDIUM');
    expect(first.type).toBe('FEATURE');
    expect(first.position).toBe(1);
    expect(second.position).toBe(2);
  });

  it('status changes reposition at the end of the target column', async () => {
    await tasks.createTask({ id: 'tsk_1', projectId: 'prj_1', title: 'Design schema' });
    await tasks.createTask({ id: 'tsk_2', projectId: 'prj_1', title: 'Already here', status: 'IN_PROGRESS' });
    const moved = await tasks.updateTask('tsk_1', { status: 'IN_PROGRESS' });
    expect(moved?.position).toBe(2);

    const inProgress = await tasks.listTasks({ projectId: 'prj_1', status: 'IN_PROGRESS' });
    expect(inProgress.map((task) => task.id)).toEqual(['tsk_2', 'tsk_1']);
  });

  it('lists tasks by project, status, assignee, sprint and milestone', async () => {
    await tasks.createTask({ id: 'tsk_1', projectId: 'prj_1', title: 'One', assignee: 'ada' });
    await tasks.createTask({ id: 'tsk_2', projectId: 'prj_1', title: 'Two', assignee: 'grace', sprintId: 'sp_1', milestoneId: 'ms_1' });
    await tasks.createTask({ id: 'tsk_3', projectId: 'prj_1', title: 'Three', assignee: 'ada', status: 'DONE' });

    expect((await tasks.listTasks({ projectId: 'prj_1' })).length).toBe(3);
    expect((await tasks.listTasks({ projectId: 'prj_1', assignee: 'ada' })).map((task) => task.id)).toEqual(['tsk_1', 'tsk_3']);
    expect((await tasks.listTasks({ projectId: 'prj_1', status: 'DONE' })).map((task) => task.id)).toEqual(['tsk_3']);
    expect((await tasks.listTasks({ projectId: 'prj_1', sprintId: 'sp_1' })).map((task) => task.id)).toEqual(['tsk_2']);
    expect((await tasks.listTasks({ projectId: 'prj_1', milestoneId: 'ms_1' })).map((task) => task.id)).toEqual(['tsk_2']);
  });

  it('archives and restores tasks; archived tasks leave the board', async () => {
    await tasks.createTask({ id: 'tsk_1', projectId: 'prj_1', title: 'Old work' });
    await tasks.archiveTask('tsk_1');
    expect(await tasks.listTasks({ projectId: 'prj_1' })).toHaveLength(0);
    expect((await tasks.getTask('tsk_1'))?.deletedAt).not.toBeNull();

    const restored = await tasks.restoreTask('tsk_1');
    expect(restored?.deletedAt).toBeNull();
    expect(await tasks.listTasks({ projectId: 'prj_1' })).toHaveLength(1);
  });

  it('searches tasks through the FTS5 index (012 section 35)', async () => {
    await tasks.createTask({ id: 'tsk_1', projectId: 'prj_1', title: 'Encrypt the vault', description: 'SQLCipher integration work' });
    await tasks.createTask({ id: 'tsk_2', projectId: 'prj_1', title: 'Polish the dock' });
    expect((await tasks.searchTasks('vault')).map((task) => task.id)).toEqual(['tsk_1']);
    expect((await tasks.searchTasks('sqlcipher')).map((task) => task.id)).toEqual(['tsk_1']);
    expect(await tasks.searchTasks('pineapples')).toHaveLength(0);
  });
});

describe('Task dependencies (012 sections 14-15)', () => {
  beforeEach(async () => {
    await projects.createProject({ id: 'prj_1', name: 'Aurora' });
    await tasks.createTask({ id: 'tsk_1', projectId: 'prj_1', title: 'Schema' });
    await tasks.createTask({ id: 'tsk_2', projectId: 'prj_1', title: 'API' });
    await tasks.createTask({ id: 'tsk_3', projectId: 'prj_1', title: 'Docs' });
  });

  it('adds and lists dependency edges for a project', async () => {
    await tasks.addDependency({ id: 'dep_1', sourceTaskId: 'tsk_1', targetTaskId: 'tsk_2', type: 'BLOCKS', createdAt: Date.now() });
    await tasks.addDependency({ id: 'dep_2', sourceTaskId: 'tsk_3', targetTaskId: 'tsk_2', type: 'RELATED', createdAt: Date.now() });
    const edges = await tasks.listDependencies('prj_1');
    expect(edges.map((edge) => edge.id)).toEqual(['dep_1', 'dep_2']);
  });

  it('rejects self edges and duplicates', async () => {
    await expect(
      tasks.addDependency({ id: 'dep_self', sourceTaskId: 'tsk_1', targetTaskId: 'tsk_1', type: 'BLOCKS', createdAt: Date.now() }),
    ).rejects.toThrow();
    await tasks.addDependency({ id: 'dep_1', sourceTaskId: 'tsk_1', targetTaskId: 'tsk_2', type: 'BLOCKS', createdAt: Date.now() });
    await expect(
      tasks.addDependency({ id: 'dep_1b', sourceTaskId: 'tsk_1', targetTaskId: 'tsk_2', type: 'BLOCKS', createdAt: Date.now() }),
    ).rejects.toThrow();
  });

  it('rejects edges that would create a cycle over BLOCKS/REQUIRES', async () => {
    await tasks.addDependency({ id: 'dep_1', sourceTaskId: 'tsk_1', targetTaskId: 'tsk_2', type: 'BLOCKS', createdAt: Date.now() });
    await tasks.addDependency({ id: 'dep_2', sourceTaskId: 'tsk_2', targetTaskId: 'tsk_3', type: 'REQUIRES', createdAt: Date.now() });
    // tsk_3 → tsk_1 closes the ring: rejected.
    await expect(
      tasks.addDependency({ id: 'dep_3', sourceTaskId: 'tsk_3', targetTaskId: 'tsk_1', type: 'BLOCKS', createdAt: Date.now() }),
    ).rejects.toThrow(/cycle/);
    // The informational edge is allowed to close the ring.
    await expect(
      tasks.addDependency({ id: 'dep_4', sourceTaskId: 'tsk_3', targetTaskId: 'tsk_1', type: 'RELATED', createdAt: Date.now() }),
    ).resolves.toBeTruthy();
    // Removing the middle edge opens the ring again.
    await tasks.removeDependency('dep_2');
    await expect(
      tasks.addDependency({ id: 'dep_5', sourceTaskId: 'tsk_3', targetTaskId: 'tsk_1', type: 'BLOCKS', createdAt: Date.now() }),
    ).resolves.toBeTruthy();
  });
});

describe('Agent assignments (012 sections 22-23)', () => {
  beforeEach(async () => {
    await projects.createProject({ id: 'prj_1', name: 'Aurora' });
    await tasks.createTask({ id: 'tsk_1', projectId: 'prj_1', title: 'Research benchmarks' });
  });

  it('records assignments with instructions and rejects duplicates', async () => {
    const assignment = await tasks.addAssignment({
      id: 'asg_1',
      taskId: 'tsk_1',
      agentId: 'research-agent',
      instructions: 'Survey the benchmark suites and report options.',
      createdAt: Date.now(),
    });
    expect(assignment.agentId).toBe('research-agent');

    const listed = await tasks.listAssignments('tsk_1');
    expect(listed.map((entry) => entry.id)).toEqual(['asg_1']);

    await expect(
      tasks.addAssignment({ id: 'asg_2', taskId: 'tsk_1', agentId: 'research-agent', instructions: 'again', createdAt: Date.now() }),
    ).rejects.toThrow();
  });

  it('removes assignments', async () => {
    await tasks.addAssignment({ id: 'asg_1', taskId: 'tsk_1', agentId: 'builder-agent', instructions: '', createdAt: Date.now() });
    await tasks.removeAssignment('asg_1');
    expect(await tasks.listAssignments('tsk_1')).toHaveLength(0);
  });
});
