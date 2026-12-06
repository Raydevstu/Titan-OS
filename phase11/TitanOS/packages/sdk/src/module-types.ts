/**
 * Types consumed by SDK module contracts; re-exported from @titan/types so
 * SDK consumers need exactly one dependency for the full API surface.
 */
export type {
  DashboardSummary,
  DashboardTemplateDescriptor,
  EventBusLike,
  InstallStage,
  MarketplaceCategory,
  MarketplaceInstall,
  MarketplaceListing,
  MarketplaceQuery,
  MarketplaceRating,
  MarketplaceRatingSummary,
  MarketplaceTrustLevel,
  MarketplaceUpdateCheck,
  MarketplaceValidationReport,
  SecurityScanReport,
  TitanPackage,
  TitanPackageManifest,
  Insight,
  LogEntry,
  LogLevel,
  Memory,
  MemoryEngineStats,
  MemoryGraphEdge,
  MemoryGraphNode,
  MemoryRelationshipType,
  MemoryRetention,
  MemorySearchHit,
  MemorySearchMode,
  MemoryType,
  MonitoringSample,
  Note,
  NoteFormat,
  NoteVersion,
  NotificationInput,
  PluginCategory,
  PluginRuntimeMetrics,
  PluginState,
  PluginTrustLevel,
  PublishOptions,
  RegisteredApp,
  RuntimeMode,
  SystemHealth,
  TitanEvent,
  TitanNotification,
  TitanPermission,
  Unsubscribe,
  WidgetDescriptor,
  WidgetInstanceInfo,
  Workspace,
  WorkspaceSummary,
} from '@titan/types';

/** Minimal logger service surface the SDK logging module needs. */
export interface ModuleLoggerShim {
  setLevel(level: import('@titan/types').LogLevel): void;
  getLevel(): import('@titan/types').LogLevel;
  recent(count?: number): readonly import('@titan/types').LogEntry[];
}
