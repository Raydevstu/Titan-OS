/**
 * database-service - the shell's persistence bootstrap (Phase 3,
 * 007-Database-Migrations-and-Repository-Layer-Spec).
 *
 * App -> Service -> Repository -> Database (007 section 2 DATABASE
 * RULES): this service is the only shell module that touches the
 * persistence package directly. It opens the DatabaseClient on a real
 * SQLite engine (official SQLite WASM in the webview, image persisted
 * to IndexedDB), applies migrations, runs health checks, publishes
 * database events on the bus and exposes the repositories.
 *
 * Failure policy: if the database cannot open, the shell keeps
 * booting with the localStorage fallbacks from Phase 2 (sessions and
 * settings), so persistence-layer problems degrade, they never brick
 * the shell.
 */
import {
  AgentRepository,
  BackupService,
  DatabaseClient,
  DatabaseHealthCheck,
  DashboardRepository,
  GeneratedKeyProvider,
  IndexedDbBackupStore,
  IndexedDbImageStore,
  InMemoryAuditSink,
  LocalStorageKeyStore,
  LoggingAuditSink,
  MarketplaceRepository,
  MemoryBackupStore,
  MIGRATIONS,
  MemoryImageStore,
  MemoryRepository,
  MetricRepository,
  MilestoneRepository,
  NoteRepository,
  PluginRepository,
  ProjectRepository,
  SprintRepository,
  SqliteDashboardStore,
  SqliteMemoryVectorStore,
  SqliteMetricStore,
  SqlitePluginStore,
  SqliteSessionStorage,
  SqliteStateStorage,
  StickyNoteRepository,
  TaskRepository,
  UserRepository,
  WorkspaceRepository,
} from '@titan/infrastructure-database';
import type {
  BackupEntry,
  BackupStore,
  DatabaseImageStore,
  HealthReport,
} from '@titan/infrastructure-database';
import type { DatabaseHealthPayload } from '@titan/types';
import { getEventBus } from '@titan/core-event-bus';
import { getLogger } from '@titan/logging';
import { BrowserSqliteDriver } from '@titan/infrastructure-database/browser';

const log = getLogger('database-service');

/**
 * SQLite WASM binary, served from public/ (copied by the build).
 * Only real browsers fetch it by URL; Node contexts (vitest, desktop
 * host) load the wasm from the package directory itself.
 */
const SQLITE_WASM_URL = '/sqlite3.wasm';

function browserDriverConfig(): { locateWasm: (file: string) => string } | Record<string, never> {
  const isNodeRuntime =
    typeof process !== 'undefined' && Boolean(process.versions?.node);
  return isNodeRuntime ? {} : { locateWasm: () => SQLITE_WASM_URL };
}

const DATABASE_NAME = 'titanos';

/** The persistence surface the rest of the shell consumes. */
export interface ShellDatabase {
  readonly client: DatabaseClient;
  readonly users: UserRepository;
  readonly workspaces: WorkspaceRepository;
  readonly notes: NoteRepository;
  readonly stickies: StickyNoteRepository;
  readonly memories: MemoryRepository;
  readonly memoryVectors: SqliteMemoryVectorStore;
  readonly projects: ProjectRepository;
  readonly tasks: TaskRepository;
  readonly milestones: MilestoneRepository;
  readonly sprints: SprintRepository;
  readonly agents: AgentRepository;
  readonly marketplace: MarketplaceRepository;
  readonly plugins: PluginRepository;
  readonly pluginStore: SqlitePluginStore;
  readonly metrics: MetricRepository;
  readonly metricStore: SqliteMetricStore;
  readonly dashboards: DashboardRepository;
  readonly dashboardStore: SqliteDashboardStore;
  readonly sessionStorage: SqliteSessionStorage;
  readonly stateStorage: SqliteStateStorage;
  readonly backups: BackupService;
  /** Audit records collected in memory (verification, diagnostics). */
  readonly auditSink: InMemoryAuditSink;
}

let databasePromise: Promise<ShellDatabase> | null = null;
let databaseHealth: HealthReport | null = null;
let databaseHealthPayload: DatabaseHealthPayload | null = null;
let databaseFailed: string | null = null;

/** Open (or reuse) the shell database. Never throws; returns null on failure. */
export async function getShellDatabase(): Promise<ShellDatabase | null> {
  if (databasePromise) return databasePromise.catch(() => null);
  databasePromise = openShellDatabase();
  return databasePromise.catch((error: unknown) => {
    const reason = error instanceof Error ? error.message : String(error);
    databaseFailed = reason;
    log.error('shell database unavailable; running with localStorage fallbacks', {
      error: reason,
    });
    return null;
  });
}

async function openShellDatabase(): Promise<ShellDatabase> {
  const imageStore = await selectImageStore();
  const client = await DatabaseClient.open({
    createDriver: () => BrowserSqliteDriver.create(browserDriverConfig()),
    migrations: MIGRATIONS,
    databaseName: DATABASE_NAME,
    imageStore,
    keyProvider: await GeneratedKeyProvider.create(new LocalStorageKeyStore('titan.db.key')),
  });

  const auditSink = new InMemoryAuditSink();
  const memoryRepository = new MemoryRepository(client, new LoggingAuditSink());
  const pluginRepository = new PluginRepository(client, new LoggingAuditSink());
  const metricRepository = new MetricRepository(client, new LoggingAuditSink());
  const dashboardRepository = new DashboardRepository(client, new LoggingAuditSink());
  const shell: ShellDatabase = {
    client,
    users: new UserRepository(client, new LoggingAuditSink()),
    workspaces: new WorkspaceRepository(client, new LoggingAuditSink()),
    notes: new NoteRepository(client, new LoggingAuditSink()),
    stickies: new StickyNoteRepository(client, new LoggingAuditSink()),
    memories: memoryRepository,
    memoryVectors: new SqliteMemoryVectorStore(memoryRepository),
    projects: new ProjectRepository(client, new LoggingAuditSink()),
    tasks: new TaskRepository(client, new LoggingAuditSink()),
    milestones: new MilestoneRepository(client, new LoggingAuditSink()),
    sprints: new SprintRepository(client, new LoggingAuditSink()),
    agents: new AgentRepository(client, new LoggingAuditSink()),
    marketplace: new MarketplaceRepository(client, new LoggingAuditSink()),
    plugins: pluginRepository,
    pluginStore: new SqlitePluginStore(pluginRepository),
    metrics: metricRepository,
    metricStore: new SqliteMetricStore(metricRepository),
    dashboards: dashboardRepository,
    dashboardStore: new SqliteDashboardStore(dashboardRepository),
    sessionStorage: new SqliteSessionStorage(new WorkspaceRepository(client, auditSink)),
    stateStorage: new SqliteStateStorage(
      new UserRepository(client, new LoggingAuditSink()),
    ),
    backups: new BackupService(client, await selectBackupStore()),
    auditSink,
  };
  shell.backups.attachAutoBackup();

  if (client.migrationsAppliedAtOpen.length > 0) {
    getEventBus().publish(
      'DATABASE_MIGRATED',
      {
        applied: client.migrationsAppliedAtOpen.map((migration) => migration.id),
        latest: client.migrationsAppliedAtOpen[client.migrationsAppliedAtOpen.length - 1]?.id ?? null,
        openTimeMs: client.openTimeMs,
      },
      { source: 'database-service' },
    );
  }
  log.info('shell database ready', {
    restoredFromImage: client.restoredFromImage,
    migrations: client.migrationsAppliedAtOpen.length,
    openTimeMs: client.openTimeMs,
    encrypted: client.getCipher() !== null,
    engine: 'sqlite-wasm',
  });
  return shell;
}

/** Run the health check and publish DATABASE_HEALTH (status bar). */
export async function runDatabaseHealthCheck(): Promise<HealthReport | null> {
  const shell = await getShellDatabase();
  if (!shell) return null;
  const report = await new DatabaseHealthCheck(shell.client).run();
  databaseHealth = report;
  const payload: DatabaseHealthPayload = {
    status: report.status,
    database: report.database,
    tookMs: report.tookMs,
    migrations: shell.client.migrations.status().latest,
    encrypted: shell.client.getCipher() !== null,
    checks: report.checks.map((check) => ({ name: check.name, status: check.status })),
  };
  databaseHealthPayload = payload;
  getEventBus().publish('DATABASE_HEALTH', payload, { source: 'database-service' });
  if (report.status === 'unhealthy') {
    getEventBus().publish('DATABASE_ERROR', { report }, { source: 'database-service' });
  }
  return report;
}

/** Latest cached health report (null until the first check ran). */
export function getDatabaseHealth(): HealthReport | null {
  return databaseHealth;
}

/** Latest health payload for late-mounting surfaces (status bar). */
export function getDatabaseHealthSnapshot(): DatabaseHealthPayload | null {
  return databaseHealthPayload;
}

/** Reason the database could not open, for diagnostics surfaces. */
export function getDatabaseFailure(): string | null {
  return databaseFailed;
}

/** Force a backup now (settings / debugging surface). */
export async function createDatabaseBackup(): Promise<BackupEntry | null> {
  const shell = await getShellDatabase();
  return shell ? shell.backups.createBackup('manual') : null;
}

/**
 * Tear down and forget the shell database. Test harness only: the
 * next getShellDatabase() opens a fresh database, which is exactly the
 * 016 Phase 3 verification flow (delete database -> restart -> the
 * schema recreates).
 */
export function resetShellDatabaseForTests(): void {
  void databasePromise?.then(
    (shell) => shell.client.close().catch(() => undefined),
    () => undefined,
  );
  databasePromise = null;
  databaseHealth = null;
  databaseHealthPayload = null;
  databaseFailed = null;
}

/** IndexedDB where the platform provides it; memory in jsdom tests. */
async function selectImageStore(): Promise<DatabaseImageStore> {
  if (typeof indexedDB !== 'undefined') {
    try {
      return await IndexedDbImageStore.create(DATABASE_NAME);
    } catch (error) {
      log.warn('IndexedDB image store unavailable; sessions will not survive reloads', {
        error: String(error),
      });
    }
  }
  return new MemoryImageStore();
}

async function selectBackupStore(): Promise<BackupStore> {
  if (typeof indexedDB !== 'undefined') {
    try {
      return await IndexedDbBackupStore.create();
    } catch (error) {
      log.warn('IndexedDB backup store unavailable; backups stay in memory', {
        error: String(error),
      });
    }
  }
  return new MemoryBackupStore();
}
