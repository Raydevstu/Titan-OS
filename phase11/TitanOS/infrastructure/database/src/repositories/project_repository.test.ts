import { beforeEach, describe, expect, it } from 'vitest';
import { DatabaseClient } from '../client';
import { MIGRATIONS } from '../migrations/registry';
import { NodeSqliteDriver } from '../provider/node-driver';
import { StaticKeyProvider } from '../crypto/cipher';
import { InMemoryAuditSink } from './audit';
import { MilestoneRepository } from './milestone_repository';
import { ProjectRepository } from './project_repository';
import { SprintRepository } from './sprint_repository';

const TEST_KEY = new Uint8Array(32).fill(31);
const audit = new InMemoryAuditSink();
let client: DatabaseClient;
let projects: ProjectRepository;
let milestones: MilestoneRepository;
let sprints: SprintRepository;

beforeEach(async () => {
  client = await DatabaseClient.open({
    createDriver: () => new NodeSqliteDriver({ file: ':memory:' }),
    migrations: MIGRATIONS,
    databaseName: 'project-repo-test',
    keyProvider: new StaticKeyProvider(TEST_KEY),
  });
  projects = new ProjectRepository(client, audit);
  milestones = new MilestoneRepository(client, audit);
  sprints = new SprintRepository(client, audit);
  audit.clear();
});

describe('ProjectRepository (012 sections 6-9)', () => {
  it('creates projects with the 012 section 6 defaults', async () => {
    const project = await projects.createProject({ id: 'prj_1', name: 'Aurora launch' });
    expect(project.status).toBe('DRAFT');
    expect(project.priority).toBe('MEDIUM');
    expect(project.category).toBe('SOFTWARE');
    expect(project.workspaceId).toBe('');
    expect(project.deletedAt).toBeNull();
  });

  it('updates projects, keeps untouched fields and filters by status', async () => {
    await projects.createProject({ id: 'prj_1', name: 'Aurora', status: 'ACTIVE' });
    await projects.createProject({ id: 'prj_2', name: 'Borealis', status: 'DRAFT' });

    const updated = await projects.updateProject('prj_1', {
      name: 'Aurora launch',
      priority: 'HIGH',
      owner: 'titan-lead',
    });
    expect(updated?.name).toBe('Aurora launch');
    expect(updated?.priority).toBe('HIGH');
    expect(updated?.status).toBe('ACTIVE');

    const active = await projects.listProjects({ status: 'ACTIVE' });
    expect(active.map((project) => project.id)).toEqual(['prj_1']);
  });

  it('archives and restores projects (soft delete)', async () => {
    await projects.createProject({ id: 'prj_1', name: 'Aurora' });
    await projects.archiveProject('prj_1');
    expect(await projects.listProjects()).toHaveLength(0);
    expect(await projects.getProject('prj_1')).toBeNull();

    const restored = await projects.restoreProject('prj_1');
    expect(restored?.deletedAt).toBeNull();
    expect(await projects.listProjects()).toHaveLength(1);
  });

  it('searches projects through the FTS5 index (012 section 35)', async () => {
    await projects.createProject({ id: 'prj_1', name: 'Aurora launch', description: 'The agentic desktop platform' });
    await projects.createProject({ id: 'prj_2', name: 'Borealis notes' });
    const hits = await projects.searchProjects('aurora');
    expect(hits.map((hit) => hit.id)).toEqual(['prj_1']);
    const none = await projects.searchProjects('pineapples');
    expect(none).toHaveLength(0);
  });

  it('rejects invalid project payloads at the boundary (007 section 36)', async () => {
    await expect(projects.createProject({ id: 'prj_bad', name: '' })).rejects.toThrow();
    await expect(
      projects.updateProject('prj_1', { status: 'INVALID' as never }),
    ).rejects.toThrow();
  });
});

describe('MilestoneRepository (012 section 16)', () => {
  beforeEach(async () => {
    await projects.createProject({ id: 'prj_1', name: 'Aurora' });
  });

  it('creates, updates and orders milestones by target date', async () => {
    const now = Date.now();
    await milestones.createMilestone({ id: 'ms_2', projectId: 'prj_1', title: 'Beta', targetDate: now + 40 * 86_400_000 });
    await milestones.createMilestone({ id: 'ms_1', projectId: 'prj_1', title: 'Architecture complete', targetDate: now + 5 * 86_400_000 });
    const later = await milestones.createMilestone({ id: 'ms_3', projectId: 'prj_1', title: 'No date' });

    const list = await milestones.listMilestones('prj_1');
    expect(list.map((milestone) => milestone.id)).toEqual(['ms_1', 'ms_2', 'ms_3']);

    const reached = await milestones.updateMilestone('ms_1', { status: 'REACHED' });
    expect(reached?.status).toBe('REACHED');
    expect(later.targetDate).toBeNull();
  });

  it('removes milestones softly and they leave the live surface', async () => {
    await milestones.createMilestone({ id: 'ms_1', projectId: 'prj_1', title: 'MVP' });
    await milestones.removeMilestone('ms_1');
    expect(await milestones.listMilestones('prj_1')).toHaveLength(0);
    // Soft delete: the row is out of the live surface, not destroyed.
    expect(await milestones.getMilestone('ms_1')).toBeNull();
    const raw = client.get('SELECT deleted_at FROM milestones WHERE id = ?', ['ms_1']);
    expect(raw?.deleted_at).not.toBeNull();
  });
});

describe('SprintRepository (012 section 18)', () => {
  beforeEach(async () => {
    await projects.createProject({ id: 'prj_1', name: 'Aurora' });
  });

  it('creates sprints, validates the window and tracks the active sprint', async () => {
    const now = Date.now();
    await expect(
      sprints.createSprint({ id: 'sp_bad', projectId: 'prj_1', name: 'Broken', startDate: now + 1000, endDate: now }),
    ).rejects.toThrow();

    await sprints.createSprint({
      id: 'sp_1',
      projectId: 'prj_1',
      name: 'Sprint 1',
      startDate: now,
      endDate: now + 14 * 86_400_000,
    });
    expect((await sprints.listSprints('prj_1'))[0]?.status).toBe('PLANNED');

    await sprints.updateSprint('sp_1', { status: 'ACTIVE' });
    const active = await sprints.findActiveSprint('prj_1');
    expect(active?.id).toBe('sp_1');

    await sprints.updateSprint('sp_1', { status: 'COMPLETED' });
    expect(await sprints.findActiveSprint('prj_1')).toBeNull();
  });

  it('lists sprints ordered by start date', async () => {
    const now = Date.now();
    await sprints.createSprint({ id: 'sp_2', projectId: 'prj_1', name: 'Second', startDate: now + 14 * 86_400_000, endDate: now + 28 * 86_400_000 });
    await sprints.createSprint({ id: 'sp_1', projectId: 'prj_1', name: 'First', startDate: now, endDate: now + 7 * 86_400_000 });
    expect((await sprints.listSprints('prj_1')).map((sprint) => sprint.id)).toEqual(['sp_1', 'sp_2']);
  });
});
