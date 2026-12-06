/**
 * Marketplace and extension ecosystem contracts (014-Plugin-Marketplace-
 * and-Extension-Ecosystem-Spec; 016 Phase 11: Marketplace UI, Package
 * Registry, Install Workflow, Updates, Ratings; gate: Install External
 * Extension).
 *
 * Everything flows through the .titanpkg envelope: manifest + data
 * assets + documentation + signature. Application-category packages
 * install through the Phase 4 plugin loader (real sandboxed code);
 * the data-driven categories (theme, agent, widget, template,
 * connector) carry typed asset payloads the shell activates through
 * the live platform services.
 */
import type { TitanId, EpochMs } from './common';
import type { TitanPermission } from './plugin';

/** Marketplace asset categories (014 section 6). */
export type MarketplaceCategory =
  | 'application'
  | 'widget'
  | 'agent'
  | 'theme'
  | 'connector'
  | 'template';

/** Publisher trust classification, displayed prominently (014 section 20). */
export type MarketplaceTrustLevel = 'official' | 'verified' | 'community' | 'unverified';

/**
 * Permissions a package may request: the 003 section 16 catalog
 * (extended by Phases 9-10 with tasks / sprints / roadmaps / agents).
 */
export type MarketplacePermission = TitanPermission;

/** Package manifest inside every .titanpkg (014 sections 8, 15, 16). */
export interface TitanPackageManifest {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly author: string;
  readonly description: string;
  readonly category: MarketplaceCategory;
  /** Entry module for application packages ('' for data packages). */
  readonly entry: string;
  readonly icon: string;
  readonly permissions: readonly MarketplacePermission[];
  readonly dependencies: readonly string[];
  readonly minTitanVersion: string;
  readonly maxTitanVersion: string;
  readonly tags: readonly string[];
  readonly publisher: string;
}

/**
 * Theme asset payload (014 section 27): CSS custom-property token
 * overrides applied to the document root on activation.
 */
export interface TitanThemeAsset {
  readonly tokens: Readonly<Record<string, string>>;
}

/**
 * Agent asset payload (014 section 28): an AgentDefinition plus the
 * built-in execution script it binds to for delegated runs.
 */
export interface TitanAgentAsset {
  readonly name: string;
  readonly description: string;
  readonly capabilities: readonly string[];
  readonly model: string;
  readonly systemPrompt: string;
  readonly maxConcurrentRuns: number;
  /** One of the built-in execution domains: research | builder | memory | monitoring. */
  readonly execution: 'research' | 'builder' | 'memory' | 'monitoring';
}

/** Widget asset payload: a monitoring-bound chart configuration. */
export interface TitanWidgetAsset {
  readonly type: string;
  readonly title: string;
  readonly description: string;
  readonly icon: string;
  /** Metric stream the chart binds to: cpu | ram | disk. */
  readonly metric: 'cpu' | 'ram' | 'disk';
  readonly chart: 'gauge' | 'line';
  readonly unit: string;
  /** Dashboard refresh policy (011 section 27). */
  readonly refreshPolicy: 'realtime' | '1s' | '5s' | '30s' | 'manual';
}

/** Dashboard template asset payload (014 section 32). */
export interface TitanTemplateAsset {
  readonly dashboardName: string;
  readonly description: string;
  readonly widgets: readonly {
    readonly type: string;
    readonly title?: string;
  }[];
}

/** Connector asset payload (014 section 30): an endpoint descriptor. */
export interface TitanConnectorAsset {
  readonly service: string;
  readonly endpoints: readonly string[];
  readonly documentation: string;
}

/** Category-specific asset payload. */
export type TitanPackageAsset =
  | TitanThemeAsset
  | TitanAgentAsset
  | TitanWidgetAsset
  | TitanTemplateAsset
  | TitanConnectorAsset;

/** The .titanpkg envelope (014 section 7). */
export interface TitanPackage {
  readonly manifest: TitanPackageManifest;
  readonly asset: TitanPackageAsset | null;
  readonly documentation: string;
  /** SHA-256 signature over the canonical manifest+asset+documentation JSON. */
  readonly signature: string;
}

/** One released version of a registry package (014 section 21). */
export interface MarketplaceVersion {
  readonly version: string;
  readonly releasedAt: EpochMs;
  readonly changelog: string;
}

/** Registry-side aggregate community statistics for a listing. */
export interface MarketplaceStats {
  readonly installs: number;
  readonly activeInstalls: number;
  readonly averageRating: number;
  readonly ratingCount: number;
}

/** A registry listing: the package plus its marketplace metadata. */
export interface MarketplaceListing {
  readonly packageId: string;
  readonly manifest: TitanPackageManifest;
  readonly trust: MarketplaceTrustLevel;
  readonly verified: boolean;
  readonly versions: readonly MarketplaceVersion[];
  readonly stats: MarketplaceStats;
  readonly updatedAt: EpochMs;
}

/** Search + filter query against the registry (014 sections 10-11). */
export interface MarketplaceQuery {
  readonly text: string;
  readonly categories: readonly MarketplaceCategory[];
  readonly trusts: readonly MarketplaceTrustLevel[];
}

/** Validation report (014 sections 14-16: format, compatibility, permissions). */
export interface MarketplaceValidationReport {
  readonly ok: boolean;
  readonly manifestValid: boolean;
  readonly compatible: boolean;
  readonly permissionsKnown: boolean;
  readonly dependenciesResolvable: boolean;
  readonly issues: readonly string[];
}

/** Security scanner finding severity (014 section 18). */
export type SecuritySeverity = 'critical' | 'warning' | 'info';

/** One scanner finding. */
export interface SecurityFinding {
  readonly severity: SecuritySeverity;
  readonly rule: string;
  readonly message: string;
}

/** Security scan report (014 section 18). */
export interface SecurityScanReport {
  readonly passed: boolean;
  readonly findings: readonly SecurityFinding[];
}

/** Install workflow stages (014 section 12). */
export type InstallStage =
  | 'discovered'
  | 'reviewed'
  | 'validated'
  | 'scanned'
  | 'permission-approved'
  | 'installing'
  | 'installed'
  | 'registered'
  | 'loaded'
  | 'activated';

/** A persisted marketplace install record. */
export interface MarketplaceInstall {
  readonly id: TitanId;
  readonly packageId: string;
  readonly version: string;
  /** Previous version retained for rollback (014 section 37). */
  readonly previousVersion: string | null;
  readonly source: 'registry' | 'external' | 'developer-console';
  readonly category: MarketplaceCategory;
  readonly manifest: TitanPackageManifest;
  /** The category asset payload (external packages re-activate from it). */
  readonly asset: TitanPackageAsset | null;
  readonly permissions: readonly MarketplacePermission[];
  readonly installedAt: EpochMs;
  readonly updatedAt: EpochMs;
}

/** Update check outcome (014 section 13). */
export interface MarketplaceUpdateCheck {
  readonly packageId: string;
  readonly currentVersion: string;
  readonly latestVersion: string;
  readonly updateAvailable: boolean;
  readonly changelog: string;
}

/** A user rating (1-5 stars; 014 section 24). */
export interface MarketplaceRating {
  readonly id: TitanId;
  readonly packageId: string;
  readonly author: string;
  readonly stars: number;
  readonly comment: string;
  readonly createdAt: EpochMs;
  readonly updatedAt: EpochMs;
}

/** Rating aggregate for one package (014 section 24). */
export interface MarketplaceRatingSummary {
  readonly average: number;
  readonly count: number;
  readonly distribution: Readonly<Record<1 | 2 | 3 | 4 | 5, number>>;
}

/** Marketplace analytics event kinds (014 section 25). */
export type MarketplaceEventType =
  | 'searched'
  | 'installed'
  | 'updated'
  | 'removed'
  | 'rolled-back'
  | 'rated'
  | 'published';

/** One analytics record (installs / uninstalls / updates / crashes). */
export interface MarketplaceEventRecord {
  readonly id: TitanId;
  readonly packageId: string;
  readonly event: MarketplaceEventType;
  readonly version: string | null;
  readonly detail: Readonly<Record<string, unknown>>;
  readonly createdAt: EpochMs;
}

/** A package published through the developer console (014 sections 21-23). */
export interface PublishedMarketplacePackage {
  readonly id: TitanId;
  readonly packageId: string;
  readonly manifest: TitanPackageManifest;
  readonly asset: TitanPackageAsset | null;
  readonly signature: string;
  readonly createdAt: EpochMs;
}

/** Input written when an install record is first created. */
export interface CreateMarketplaceInstallInput {
  readonly id: TitanId;
  readonly packageId: string;
  readonly version: string;
  readonly previousVersion: string | null;
  readonly source: MarketplaceInstall['source'];
  readonly category: MarketplaceCategory;
  readonly manifest: TitanPackageManifest;
  readonly asset: TitanPackageAsset | null;
  readonly permissions: readonly MarketplacePermission[];
}

/** Patch applied on update / rollback. */
export interface UpdateMarketplaceInstallInput {
  readonly version: string;
  readonly previousVersion: string | null;
  readonly manifest?: TitanPackageManifest;
  readonly asset?: TitanPackageAsset | null;
  readonly permissions?: readonly MarketplacePermission[];
}

/** Analytics input written on every marketplace event (014 section 25). */
export interface RecordMarketplaceEventInput {
  readonly id: TitanId;
  readonly packageId: string;
  readonly event: MarketplaceEventType;
  readonly version: string | null;
  readonly detail: Record<string, unknown>;
}

/** Rating write input. */
export interface SaveMarketplaceRatingInput {
  readonly id: TitanId;
  readonly packageId: string;
  readonly author: string;
  readonly stars: number;
  readonly comment: string;
}

/**
 * MarketplaceDataPort - the storage boundary of the Marketplace (the
 * swap point, mirroring AgentDataPort / ProjectDataPort). The shell
 * service resolves a SQLite adapter over the Phase 11
 * MarketplaceRepository when the database is available and the
 * in-memory port otherwise, so a persistence failure degrades to an
 * in-session marketplace without bricking the shell.
 */
export interface MarketplaceDataPort {
  listInstalls(): Promise<readonly MarketplaceInstall[]>;
  getInstall(packageId: string): Promise<MarketplaceInstall | null>;
  createInstall(input: CreateMarketplaceInstallInput): Promise<MarketplaceInstall>;
  updateInstall(
    packageId: string,
    patch: UpdateMarketplaceInstallInput,
  ): Promise<MarketplaceInstall | null>;
  removeInstall(packageId: string): Promise<void>;

  listRatings(packageId?: string): Promise<readonly MarketplaceRating[]>;
  saveRating(input: SaveMarketplaceRatingInput): Promise<MarketplaceRating>;

  recordEvent(input: RecordMarketplaceEventInput): Promise<void>;
  listEvents(limit?: number): Promise<readonly MarketplaceEventRecord[]>;

  listPublished(): Promise<readonly PublishedMarketplacePackage[]>;
  savePublished(input: PublishedMarketplacePackage): Promise<PublishedMarketplacePackage>;
}
