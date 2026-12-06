/**
 * @titan/infrastructure-database - the persistence layer
 * (004-Database-Spec, 007-Database-Migrations-and-Repository-Layer-Spec).
 *
 * Layer position (006): infrastructure, below core. Applications reach
 * this package through services; only repositories execute SQL.
 */
export { DatabaseClient } from './client';
export type { DatabaseClientOptions, WriteListener } from './client';
export { DatabaseError, MigrationError, MigrationCorruptionError, DecryptionError } from './errors';
export type { SqlDriver, SqlRow, SqlRunResult, SqlValue } from './provider/driver';
export type { DatabaseImageStore } from './provider/image-store';
export { MemoryImageStore, IndexedDbImageStore } from './provider/image-store';
export { MIGRATIONS, MIGRATION_FILE_NAMES } from './migrations/registry';
export type { MigrationDefinition } from './migrations/registry';
export { MigrationRunner, fnv1aChecksum } from './migrations/runner';
export type { AppliedMigrationRecord, MigrationStatus } from './migrations/runner';
export {
  AesGcmCipher,
  StaticKeyProvider,
  GeneratedKeyProvider,
  PassphraseKeyProvider,
  LocalStorageKeyStore,
} from './crypto/cipher';
export type { CipherKeyProvider, CipherKeyStore } from './crypto/cipher';
export { MemoryCache } from './cache/memory-cache';
export { DatabaseHealthCheck, TARGETS } from './health/health';
export type { HealthCheck, HealthCheckStatus, HealthReport } from './health/health';
export {
  BackupService,
  IndexedDbBackupStore,
  MemoryBackupStore,
  RETENTION,
  CRITICAL_TABLES,
} from './backup/backup';
export type { BackupEntry, BackupKind, BackupStore } from './backup/backup';
export { InMemoryAuditSink, LoggingAuditSink } from './repositories/audit';
export type { AuditAction, AuditRecord, AuditSink } from './repositories/audit';
export { BaseRepository } from './repositories/base_repository';
export type { BaseEntity, RepositoryConfig } from './repositories/base_repository';
export { UserRepository } from './repositories/user_repository';
export type { UserPatch } from './repositories/user_repository';
export { WorkspaceRepository } from './repositories/workspace_repository';
export type { WorkspacePatch } from './repositories/workspace_repository';
export { NoteRepository } from './repositories/note_repository';
export { StickyNoteRepository } from './repositories/sticky_note_repository';
export {
  MemoryRepository,
  MEMORY_DEFAULTS,
  deriveSummary,
} from './repositories/memory_repository';
export type { ListMemoriesFilter } from './repositories/memory_repository';
export { DashboardRepository } from './repositories/dashboard_repository';
export { ProjectRepository } from './repositories/project_repository';
export { TaskRepository } from './repositories/task_repository';
export { MilestoneRepository } from './repositories/milestone_repository';
export { SprintRepository } from './repositories/sprint_repository';
export { AgentRepository } from './repositories/agent_repository';
export { MarketplaceRepository } from './repositories/marketplace_repository';
export { PluginRepository } from './repositories/plugin_repository';
export type {
  PluginRecordRow,
  PluginPermissionRow,
  PluginMetricRow,
} from './repositories/plugin_repository';
export { MetricRepository } from './repositories/metric_repository';
export type { SystemMetricRow, ProcessMetricRow } from './repositories/metric_repository';
export { SqliteSessionStorage } from './adapters/session-storage';
export { SqliteStateStorage } from './adapters/state-storage';
export { SqlitePluginStore } from './adapters/plugin-store';
export { SqliteMetricStore } from './adapters/metric-store';
export { SqliteDashboardStore } from './adapters/dashboard-store';
export { SqliteMemoryVectorStore } from './adapters/memory-vector-store';
export { MAX_PAGE_SIZE, DEFAULT_PAGE_SIZE, normalizePagination } from './repositories/pagination';
export type { Pagination, Page } from './repositories/pagination';
