/**
 * marketplace-service - the Marketplace runtime (016-MVP-Implementation-
 * Roadmap Phase 11: Marketplace UI, Package Registry, Install Workflow,
 * Updates, Ratings; acceptance gate: Install External Extension).
 *
 * App -> Service -> core/marketplace -> Repository (007 section 2): the
 * MarketplaceView and TitanAPI.marketplace never touch storage directly;
 * this service owns the MarketplaceDataPort swap point - SqliteMarketplacePort
 * over the Phase 11 MarketplaceRepository when the database is available,
 * InMemoryMarketplaceDataPort otherwise. The bundled registry catalog
 * (plugins/marketplace/*) is joined with the listing metadata from
 * core/marketplace's catalog, and every install runs the 014 section 12
 * workflow: validate -> security scan -> permission review -> install ->
 * register -> load -> activate, with activation wired to the LIVE platform
 * services: application packages install through the Phase 4 plugin loader,
 * themes apply design tokens, agents register into the Agent Registry,
 * widgets register + place on the active dashboard, templates create
 * dashboards and connectors register endpoint descriptors.
 *
 * Failed validation or a failed scan blocks installation; a failed
 * activation rolls the install record back. Updates retain the previous
 * version for rollback (014 section 37); every transition publishes the
 * 014 section 35 event catalog on the shared bus.
 */
import type {
  AgentDefinition,
  InstallStage,
  MarketplaceInstall,
  MarketplaceListing,
  MarketplaceQuery,
  MarketplaceRating,
  MarketplaceRatingSummary,
  MarketplaceUpdateCheck,
  MarketplaceValidationReport,
  PublishedMarketplacePackage,
  SecurityScanReport,
  TitanAgentAsset,
  TitanConnectorAsset,
  TitanPackage,
  TitanPackageAsset,
  TitanPackageManifest,
  TitanTemplateAsset,
  TitanThemeAsset,
  TitanWidgetAsset,
  MarketplaceDataPort,
} from '@titan/types';
import { titanPackageManifestSchema, titanPackageSchema, validateOrThrow } from '@titan/validation';
import { getEventBus } from '@titan/core-event-bus';
import {
  InstallWorkflow,
  InMemoryMarketplaceDataPort,
  PackageRegistry,
  RatingSystem,
  UpdateService,
  catalogEntry,
  createSignedPackage,
  listingFromCatalog,
  type InstallOutcome,
  type InstallerPort,
  type ValidationContext,
} from '@titan/core-marketplace';
import {
  builderExecution,
  memoryExecution,
  monitoringExecution,
  researchExecution,
  type AgentExecution,
} from '@titan/core-agent-system';
import { ALL_PERMISSIONS, type PluginCandidate } from '@titan/core-plugin-manager';
import type { MarketplaceRepository } from '@titan/infrastructure-database';
import { createTitanId } from '@titan/state';
import { useShellStore } from '@titan/state';
import { getLogger } from '@titan/logging';
import { getShellDatabase } from './database-service';
import { getPluginService } from './plugin-service';
import { getAgentService } from './agent-service';
import { getDashboardService } from './dashboard-service';
import { useDashboardStore } from '../stores/dashboard-store';
import { notificationService } from './notification-service';
import {
  registerMarketplaceWidgetAsset,
  unregisterMarketplaceWidgetAsset,
} from '../components/dashboard/marketplace-widget';

/** Stable local-first rating identity (no account system in the MVP). */
const LOCAL_RATING_AUTHOR = 'local-user';

const log = getLogger('marketplace-service');

/**
 * The bundled package set (014 section 4-7): manifests, data assets,
 * documentation and signatures load as raw content; application
 * entries load as dynamic modules through the same Vite mechanism the
 * bundled plugin source uses (003 section 5).
 */
const manifestFiles = import.meta.glob('../../../../plugins/marketplace/*/manifest.json', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const assetFiles = import.meta.glob('../../../../plugins/marketplace/*/assets.json', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const docFiles = import.meta.glob('../../../../plugins/marketplace/*/README.md', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const signatureFiles = import.meta.glob('../../../../plugins/marketplace/*/signature.json', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const versionManifestFiles = import.meta.glob(
  '../../../../plugins/marketplace/*/versions/*/manifest.json',
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>;
const versionSignatureFiles = import.meta.glob(
  '../../../../plugins/marketplace/*/versions/*/signature.json',
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>;
const entryFiles = import.meta.glob(
  '../../../../plugins/marketplace/*/src/main.tsx',
) as Record<string, () => Promise<unknown>>;

/** A parsed package file set keyed by package id. */
interface LoadedPackage {
  readonly packageId: string;
  /** version -> manifest (the file's manifest.json is the latest release). */
  readonly manifests: Map<string, TitanPackageManifest>;
  readonly signatures: Map<string, string>;
  readonly asset: TitanPackageAsset | null;
  readonly documentation: string;
}

function parseManifest(raw: string): TitanPackageManifest {
  return validateOrThrow(titanPackageManifestSchema, JSON.parse(raw), 'marketplace package');
}

function loadPackages(): Map<string, LoadedPackage> {
  const packages = new Map<string, LoadedPackage>();
  for (const [manifestPath, raw] of Object.entries(manifestFiles)) {
    const manifest = parseManifest(raw);
    const dir = manifestPath.slice(0, manifestPath.lastIndexOf('/'));
    const packageId = manifest.id;
    const asset = assetFiles[`${dir}/assets.json`]
      ? (JSON.parse(assetFiles[`${dir}/assets.json`]!) as TitanPackageAsset)
      : null;
    const loaded: LoadedPackage = {
      packageId,
      manifests: new Map([[manifest.version, manifest]]),
      signatures: new Map([
        [manifest.version, (JSON.parse(signatureFiles[`${dir}/signature.json`]!) as { signature: string }).signature],
      ]),
      asset,
      documentation: docFiles[`${dir}/README.md`] ?? '',
    };
    packages.set(packageId, loaded);
  }
  // Historical release manifests (014 section 21 version history).
  for (const [manifestPath, raw] of Object.entries(versionManifestFiles)) {
    const manifest = parseManifest(raw);
    const versionDir = manifestPath.slice(0, manifestPath.lastIndexOf('/manifest.json'));
    const loaded = packages.get(manifest.id);
    if (!loaded) continue;
    loaded.manifests.set(manifest.version, manifest);
    const signatureFile = versionSignatureFiles[`${versionDir}/signature.json`];
    if (signatureFile) {
      loaded.signatures.set(
        manifest.version,
        (JSON.parse(signatureFile) as { signature: string }).signature,
      );
    }
  }
  return packages;
}

/** Storage boundary adapter over the Phase 11 MarketplaceRepository. */
class SqliteMarketplacePort implements MarketplaceDataPort {
  constructor(private readonly repository: MarketplaceRepository) {}

  async listInstalls() {
    return this.repository.listInstalls();
  }
  async getInstall(packageId: string) {
    return this.repository.getInstall(packageId);
  }
  async createInstall(input: Parameters<MarketplaceRepository['createInstall']>[0]) {
    return this.repository.createInstall(input);
  }
  async updateInstall(packageId: string, patch: Parameters<MarketplaceRepository['updateInstall']>[1]) {
    return this.repository.updateInstall(packageId, patch);
  }
  async removeInstall(packageId: string) {
    return this.repository.removeInstall(packageId);
  }
  async listRatings(packageId?: string) {
    return this.repository.listRatings(packageId);
  }
  async saveRating(input: Parameters<MarketplaceRepository['saveRating']>[0]) {
    return this.repository.saveRating(input);
  }
  async recordEvent(input: Parameters<MarketplaceRepository['recordEvent']>[0]) {
    return this.repository.recordEvent(input);
  }
  async listEvents(limit?: number) {
    return this.repository.listEvents(limit);
  }
  async listPublished() {
    return this.repository.listPublished();
  }
  async savePublished(input: PublishedMarketplacePackage) {
    return this.repository.savePublished(input);
  }
}

/** The marketplace module's execution bindings for agent packages. */
const EXECUTIONS: Readonly<Record<TitanAgentAsset['execution'], AgentExecution>> = {
  research: researchExecution,
  builder: builderExecution,
  memory: memoryExecution,
  monitoring: monitoringExecution,
};

/** The surface the MarketplaceView and TitanAPI.marketplace consume. */
export interface MarketplaceServiceRuntime {
  readonly registry: PackageRegistry;
  readonly persisted: boolean;

  search(query: MarketplaceQuery): Promise<readonly MarketplaceListing[]>;
  listing(packageId: string): MarketplaceListing | null;
  popular(): readonly MarketplaceListing[];
  installed(): Promise<readonly MarketplaceInstall[]>;
  getInstalled(packageId: string): Promise<MarketplaceInstall | null>;
  checkUpdates(): Promise<readonly MarketplaceUpdateCheck[]>;
  install(
    packageId: string,
    options?: { version?: string; permissionsApproved?: boolean },
  ): Promise<{ ok: boolean; stage?: InstallStage; reason: string }>;
  importPackage(
    raw: unknown,
    options?: { permissionsApproved?: boolean },
  ): Promise<{ ok: boolean; stage?: InstallStage; reason: string }>;
  remove(packageId: string): Promise<{ ok: boolean; reason: string }>;
  update(packageId: string, options?: { permissionsApproved?: boolean }): Promise<{ ok: boolean; reason: string }>;
  rollback(packageId: string): Promise<{ ok: boolean; reason: string }>;
  rate(packageId: string, stars: number, comment?: string): Promise<{ ok: boolean; reason: string }>;
  ratingsFor(
    packageId: string,
  ): Promise<{ ratings: readonly MarketplaceRating[]; summary: MarketplaceRatingSummary }>;
  preflight(raw: unknown): Promise<{
    ok: boolean;
    validation: MarketplaceValidationReport;
    scan: SecurityScanReport;
  }>;
  publish(input: {
    manifest: TitanPackageManifest;
    asset: TitanPackageAsset | null;
    documentation: string;
  }): Promise<{ ok: boolean; packageId?: string; reason: string }>;
}

class MarketplaceService implements MarketplaceServiceRuntime {
  readonly registry = new PackageRegistry();
  private readonly ratings = new RatingSystem();
  private readonly updates = new UpdateService();
  private readonly data: MarketplaceDataPort;
  private readonly packages = new Map<string, LoadedPackage>();
  private readonly published = new Map<string, TitanPackage>();
  private readonly titanVersion: string;
  readonly persisted: boolean;

  constructor(options: { data: MarketplaceDataPort; persisted: boolean; titanVersion: string }) {
    this.data = options.data;
    this.persisted = options.persisted;
    this.titanVersion = options.titanVersion;
  }

  /** Boot: seed the registry, adopt persisted state, re-activate installs. */
  async bootstrap(): Promise<void> {
    this.packages.clear();
    for (const loaded of loadPackages().values()) {
      this.packages.set(loaded.packageId, loaded);
      const latest = latestManifest(loaded);
      const entry = catalogEntry(loaded.packageId);
      const pkg: TitanPackage = {
        manifest: latest,
        asset: loaded.asset,
        documentation: loaded.documentation,
        signature: loaded.signatures.get(latest.version) ?? '',
      };
      this.registry.register(
        entry
          ? listingFromCatalog(entry, latest)
          : {
              packageId: loaded.packageId,
              manifest: latest,
              trust: 'community',
              verified: false,
              versions: [
                { version: latest.version, releasedAt: Date.now(), changelog: 'Local package.' },
              ],
              stats: { installs: 0, activeInstalls: 0, averageRating: 0, ratingCount: 0 },
              updatedAt: Date.now(),
            },
        pkg,
      );
    }

    // Developer console publications survive restarts (014 section 21).
    for (const publication of await this.data.listPublished()) {
      this.published.set(publication.packageId, {
        manifest: publication.manifest,
        asset: publication.asset,
        documentation: `Published through the developer console (${publication.manifest.publisher}).`,
        signature: publication.signature,
      });
      this.registry.register(
        {
          packageId: publication.packageId,
          manifest: publication.manifest,
          trust: 'community',
          verified: false,
          versions: [
            {
              version: publication.manifest.version,
              releasedAt: publication.createdAt,
              changelog: 'Published through the developer console.',
            },
          ],
          stats: { installs: 0, activeInstalls: 0, averageRating: 0, ratingCount: 0 },
          updatedAt: publication.createdAt,
        },
        this.published.get(publication.packageId)!,
      );
    }

    // Ratings (014 section 24).
    this.ratings.adopt(await this.data.listRatings());

    // Re-activate every persisted install (idempotent per boot): the
    // install records are the source of truth, activation re-binds the
    // live platform services (themes, agents, widgets, apps). Packages
    // installed from external imports re-activate from their persisted
    // manifest + asset; boot skips re-validation (the workflow verified
    // and approved them at install time).
    const installs = await this.data.listInstalls();
    for (const install of installs) {
      try {
        const envelope =
          (await this.buildEnvelope(install.packageId, install.version)) ??
          this.published.get(install.packageId) ?? {
            manifest: install.manifest,
            asset: install.asset,
            documentation: 'Persisted marketplace install.',
            signature: '',
          };
        await this.activate(install.packageId, install.version, install.source, envelope);
      } catch (error) {
        log.warn('marketplace install failed to re-activate', {
          packageId: install.packageId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
    log.info('marketplace booted', {
      listings: this.registry.list().length,
      installed: installs.length,
      persisted: this.persisted,
    });
  }

  search(query: MarketplaceQuery): Promise<readonly MarketplaceListing[]> {
    const results = this.registry.search(query);
    void this.recordEvent('searched', query.text.length > 0 ? query.text : 'browse', null, {
      results: results.length,
      categories: [...query.categories],
    });
    return Promise.resolve(results);
  }

  listing(packageId: string): MarketplaceListing | null {
    return this.registry.get(packageId);
  }

  popular(): readonly MarketplaceListing[] {
    return this.registry.popular();
  }

  async installed(): Promise<readonly MarketplaceInstall[]> {
    return this.data.listInstalls();
  }

  async getInstalled(packageId: string): Promise<MarketplaceInstall | null> {
    return this.data.getInstall(packageId);
  }

  async checkUpdates(): Promise<readonly MarketplaceUpdateCheck[]> {
    const installs = await this.data.listInstalls();
    return this.updates.checkAll(installs, (packageId) => this.registry.get(packageId));
  }

  async install(
    packageId: string,
    options?: { version?: string; permissionsApproved?: boolean },
  ): Promise<{ ok: boolean; stage?: InstallStage; reason: string }> {
    const loaded = this.packages.get(packageId);
    if (!loaded) {
      const published = this.published.get(packageId);
      if (!published) {
        return { ok: false, reason: `Package "${packageId}" is not in the registry` };
      }
      return this.runWorkflow(published, 'developer-console', options?.permissionsApproved ?? true, null);
    }
    const version = options?.version ?? latestVersionOf(loaded);
    const manifest = loaded.manifests.get(version);
    if (!manifest) {
      return { ok: false, reason: `Version ${version} of "${packageId}" is not published` };
    }
    const pkg: TitanPackage = {
      manifest,
      asset: loaded.asset,
      documentation: loaded.documentation,
      signature: loaded.signatures.get(version) ?? '',
    };
    return this.runWorkflow(pkg, 'registry', options?.permissionsApproved ?? true, null);
  }

  async importPackage(
    raw: unknown,
    options?: { permissionsApproved?: boolean },
  ): Promise<{ ok: boolean; stage?: InstallStage; reason: string }> {
    let pkg: TitanPackage;
    try {
      pkg = validateOrThrow(titanPackageSchema, raw, '.titanpkg envelope');
    } catch (error) {
      return { ok: false, reason: error instanceof Error ? error.message : String(error) };
    }
    const source = this.packages.has(pkg.manifest.id) ? 'registry' : 'external';
    return this.runWorkflow(pkg, source, options?.permissionsApproved ?? true, null);
  }

  async remove(packageId: string): Promise<{ ok: boolean; reason: string }> {
    const install = await this.data.getInstall(packageId);
    if (!install) return { ok: false, reason: `Package "${packageId}" is not installed` };
    try {
      await this.deactivate(install);
      await this.data.removeInstall(packageId);
      await this.recordEvent('removed', packageId, install.version, {});
      getEventBus().publish(
        'PLUGIN_REMOVED',
        { packageId, version: install.version, category: install.category },
        { source: 'marketplace-service' },
      );
      return { ok: true, reason: 'Package removed' };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log.warn('marketplace remove failed', { packageId, error: message });
      return { ok: false, reason: message };
    }
  }

  async update(
    packageId: string,
    options?: { permissionsApproved?: boolean },
  ): Promise<{ ok: boolean; reason: string }> {
    const install = await this.data.getInstall(packageId);
    if (!install) return { ok: false, reason: `Package "${packageId}" is not installed` };
    const listing = this.registry.get(packageId);
    const check = this.updates.check(install, listing);
    if (!check || !check.updateAvailable) {
      return { ok: false, reason: `"${packageId}" is already at the latest version` };
    }
    const outcome = await this.install(packageId, {
      version: check.latestVersion,
      permissionsApproved: options?.permissionsApproved ?? true,
    });
    if (!outcome.ok) return { ok: false, reason: outcome.reason };
    await this.data.updateInstall(packageId, {
      version: check.latestVersion,
      previousVersion: install.version,
    });
    await this.recordEvent('updated', packageId, check.latestVersion, {
      from: install.version,
    });
    getEventBus().publish(
      'PLUGIN_UPDATED',
      { packageId, version: check.latestVersion, previousVersion: install.version },
      { source: 'marketplace-service' },
    );
    return { ok: true, reason: `Updated to ${check.latestVersion}` };
  }

  async rollback(packageId: string): Promise<{ ok: boolean; reason: string }> {
    const install = await this.data.getInstall(packageId);
    if (!install) return { ok: false, reason: `Package "${packageId}" is not installed` };
    if (!install.previousVersion) {
      return { ok: false, reason: `"${packageId}" has no retained previous version` };
    }
    const outcome = await this.install(packageId, { version: install.previousVersion });
    if (!outcome.ok) return { ok: false, reason: outcome.reason };
    await this.data.updateInstall(packageId, {
      version: install.previousVersion,
      previousVersion: install.version,
    });
    await this.recordEvent('rolled-back', packageId, install.previousVersion, {
      from: install.version,
    });
    return { ok: true, reason: `Rolled back to ${install.previousVersion}` };
  }

  async rate(packageId: string, stars: number, comment = ''): Promise<{ ok: boolean; reason: string }> {
    if (!this.registry.has(packageId) && !(await this.data.getInstall(packageId))) {
      return { ok: false, reason: `Package "${packageId}" is unknown` };
    }
    try {
      const author = LOCAL_RATING_AUTHOR;
      const rating = this.ratings.rate(packageId, author, stars, comment);
      await this.data.saveRating({
        id: rating.id,
        packageId,
        author,
        stars,
        comment,
      });
      await this.recordEvent('rated', packageId, null, { stars });
      getEventBus().publish(
        'MARKETPLACE_PACKAGE_RATED',
        { packageId, stars },
        { source: 'marketplace-service' },
      );
      return { ok: true, reason: 'Rating saved' };
    } catch (error) {
      return { ok: false, reason: error instanceof Error ? error.message : String(error) };
    }
  }

  async ratingsFor(
    packageId: string,
  ): Promise<{ ratings: readonly MarketplaceRating[]; summary: MarketplaceRatingSummary }> {
    return {
      ratings: this.ratings.list(packageId),
      summary: this.ratings.summary(packageId),
    };
  }

  async preflight(raw: unknown): Promise<{
    ok: boolean;
    validation: MarketplaceValidationReport;
    scan: SecurityScanReport;
  }> {
    return this.workflow().preflight(this.coercePackage(raw));
  }

  async publish(input: {
    manifest: TitanPackageManifest;
    asset: TitanPackageAsset | null;
    documentation: string;
  }): Promise<{ ok: boolean; packageId?: string; reason: string }> {
    // Publishing workflow (014 section 23): validation -> security scan
    // -> signature -> publication. Failed validation blocks publication.
    const pkg = await createSignedPackage(input);
    const workflow = this.workflow();
    const preflight = await workflow.preflight(pkg);
    if (!preflight.ok) {
      return {
        ok: false,
        reason: `Publication blocked: ${[
          ...preflight.validation.issues,
          ...preflight.scan.findings.map((finding) => finding.message),
        ].join('; ')}`,
      };
    }
    const publication: PublishedMarketplacePackage = {
      id: createTitanId('publish'),
      packageId: pkg.manifest.id,
      manifest: pkg.manifest,
      asset: pkg.asset,
      signature: pkg.signature,
      createdAt: Date.now(),
    };
    await this.data.savePublished(publication);
    this.published.set(pkg.manifest.id, pkg);
    this.registry.register(
      {
        packageId: pkg.manifest.id,
        manifest: pkg.manifest,
        trust: 'community',
        verified: false,
        versions: [
          {
            version: pkg.manifest.version,
            releasedAt: publication.createdAt,
            changelog: 'Published through the developer console.',
          },
        ],
        stats: { installs: 0, activeInstalls: 0, averageRating: 0, ratingCount: 0 },
        updatedAt: publication.createdAt,
      },
      pkg,
    );
    await this.recordEvent('published', pkg.manifest.id, pkg.manifest.version, {});
    getEventBus().publish(
      'MARKETPLACE_PACKAGE_PUBLISHED',
      { packageId: pkg.manifest.id, version: pkg.manifest.version },
      { source: 'marketplace-service' },
    );
    return { ok: true, packageId: pkg.manifest.id, reason: 'Package published' };
  }

  // ------------------------------------------------------------
  // Internals
  // ------------------------------------------------------------

  private workflow(permissionsApproved = true): InstallWorkflow {
    const context: ValidationContext = {
      titanVersion: this.titanVersion,
      permissionCatalog: ALL_PERMISSIONS,
      resolvablePackageIds: [
        ...this.registry.list().map((listing) => listing.packageId),
        ...(this.packages.has('titan.memory') ? [] : ['titan.memory']),
      ],
    };
    const installer: InstallerPort = {
      install: async (pkg) => {
        const result = await this.activateOrThrow(pkg);
        return result;
      },
      uninstall: async (packageId) => {
        const install = await this.data.getInstall(packageId);
        if (install) await this.deactivate(install);
      },
    };
    return new InstallWorkflow({
      validationContext: context,
      installer,
      permissionApprover: async () => permissionsApproved,
    });
  }

  /** Run the pipeline + persist the install record + publish events. */
  private async runWorkflow(
    pkg: TitanPackage,
    source: MarketplaceInstall['source'],
    permissionsApproved: boolean,
    previousVersion: string | null,
  ): Promise<{ ok: boolean; stage?: InstallStage; reason: string }> {
    const existing = await this.data.getInstall(pkg.manifest.id);
    if (existing && existing.version === pkg.manifest.version && source !== 'external') {
      return { ok: false, reason: `Version ${pkg.manifest.version} is already installed` };
    }
    if (existing) {
      // Update / rollback / re-install: deactivate the previous
      // activation before installing the new version.
      try {
        await this.deactivate(existing);
      } catch (error) {
        log.warn('previous activation teardown failed', {
          packageId: pkg.manifest.id,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
    const outcome: InstallOutcome = await this.workflow(permissionsApproved).run(pkg);
    if (!outcome.ok) {
      return { ok: false, stage: outcome.stage, reason: outcome.reason };
    }
    if (existing) {
      await this.data.updateInstall(pkg.manifest.id, {
        version: pkg.manifest.version,
        previousVersion: previousVersion ?? existing.version,
        manifest: pkg.manifest,
        asset: pkg.asset,
        permissions: pkg.manifest.permissions,
      });
    } else {
      await this.data.createInstall({
        id: createTitanId('mkt-install'),
        packageId: pkg.manifest.id,
        version: pkg.manifest.version,
        previousVersion: null,
        source,
        category: pkg.manifest.category,
        manifest: pkg.manifest,
        asset: pkg.asset,
        permissions: pkg.manifest.permissions,
      });
    }
    await this.recordEvent('installed', pkg.manifest.id, pkg.manifest.version, { source });
    this.publishInstallEvents(pkg);
    notificationService.create({
      title: `${pkg.manifest.name} installed`,
      description: `Version ${pkg.manifest.version} is active (${pkg.manifest.category} package).`,
      type: 'system',
      source: 'marketplace-service',
    });
    return { ok: true, stage: 'activated', reason: 'Package installed and activated' };
  }

  /** Activate a package through the live platform (throws on failure). */
  private async activateOrThrow(pkg: TitanPackage): Promise<Record<string, unknown>> {
    await this.activate(pkg.manifest.id, pkg.manifest.version, 'registry', pkg);
    return { packageId: pkg.manifest.id, version: pkg.manifest.version };
  }

  /** The per-category activation surface (idempotent per boot). */
  private async activate(
    packageId: string,
    version: string,
    _source: MarketplaceInstall['source'],
    pkg?: TitanPackage,
  ): Promise<void> {
    const envelope =
      pkg ??
      (await this.buildEnvelope(packageId, version)) ??
      this.published.get(packageId) ??
      null;
    if (!envelope) throw new Error(`Package "${packageId}" v${version} is not available`);
    const { manifest, asset } = envelope;

    switch (manifest.category) {
      case 'application': {
        // Real install through the Phase 4 plugin loader (014 section 6).
        const pluginService = getPluginService();
        if (!pluginService) throw new Error('plugin framework is not running');
        const entryLoader = this.entryLoaderFor(packageId);
        const candidate: PluginCandidate = {
          sourceId: 'marketplace',
          manifest: pluginManifestFrom(manifest),
          loadEntry: () => entryLoader(),
        };
        const result = await pluginService.installCandidate(candidate);
        if (!result.ok) throw new Error(result.error ?? 'plugin loader rejected the package');
        break;
      }
      case 'theme': {
        const theme = requireAsset<TitanThemeAsset>(manifest, asset, 'tokens');
        for (const [token, value] of Object.entries(theme.tokens)) {
          document.documentElement.style.setProperty(token, value);
        }
        getEventBus().publish(
          'THEME_INSTALLED',
          { packageId, tokens: Object.keys(theme.tokens).length },
          { source: 'marketplace-service' },
        );
        break;
      }
      case 'agent': {
        const agentService = getAgentService();
        if (!agentService) throw new Error('agent system is not running');
        const agent = requireAsset<TitanAgentAsset>(manifest, asset, 'capabilities');
        const execution = EXECUTIONS[agent.execution];
        const now = Date.now();
        await agentService.registerAgent(
          {
            id: manifest.id,
            name: agent.name,
            description: agent.description,
            capabilities: agent.capabilities as AgentDefinition['capabilities'],
            model: agent.model,
            systemPrompt: agent.systemPrompt,
            maxConcurrentRuns: agent.maxConcurrentRuns,
            enabled: true,
            version: manifest.version,
            createdAt: now,
            updatedAt: now,
          },
          execution,
        );
        getEventBus().publish(
          'AGENT_INSTALLED',
          { packageId, agentId: manifest.id, execution: agent.execution },
          { source: 'marketplace-service' },
        );
        break;
      }
      case 'widget': {
        const dashboardService = getDashboardService();
        if (!dashboardService) throw new Error('dashboard platform is not running');
        const widget = requireAsset<TitanWidgetAsset>(manifest, asset, 'metric');
        dashboardService.registry.register({
          type: widget.type,
          title: widget.title,
          description: widget.description,
          category: 'metrics',
          icon: widget.icon,
          dataSources: ['monitoring'],
          defaultSize: { w: 3, h: 3 },
          defaultRefresh: widget.refreshPolicy,
        });
        registerMarketplaceWidgetAsset(widget);
        // Place one instance on the active dashboard, idempotently.
        const active = await dashboardService.manager.active();
        if (active) {
          const layout = await dashboardService.manager.getLayout(active.id);
          if (!layout.widgets.some((placed) => placed.widgetType === widget.type)) {
            await dashboardService.manager.addWidget(active.id, widget.type);
          }
          const store = useDashboardStore.getState();
          await store.refreshFromManager(dashboardService.manager, active.id);
          void dashboardService.runtime.applyLayout(
            await dashboardService.manager.getLayout(active.id),
          );
        }
        break;
      }
      case 'template': {
        const dashboardService = getDashboardService();
        if (!dashboardService) throw new Error('dashboard platform is not running');
        const template = requireAsset<TitanTemplateAsset>(manifest, asset, 'widgets');
        const existing = (await dashboardService.manager.list()).find(
          (dashboard) => dashboard.name === template.dashboardName,
        );
        if (existing) break; // idempotent per boot (014 section 22)
        const created = await dashboardService.manager.createDashboard(
          template.dashboardName,
          template.description,
        );
        for (const widget of template.widgets) {
          await dashboardService.manager.addWidget(created.id, widget.type, {
            ...(widget.title !== undefined
              ? { config: { title: widget.title } satisfies Record<string, unknown> }
              : {}),
          });
        }
        getEventBus().publish(
          'MARKETPLACE_TEMPLATE_APPLIED',
          { packageId, dashboardId: created.id, widgets: template.widgets.length },
          { source: 'marketplace-service' },
        );
        break;
      }
      case 'connector': {
        // Endpoint descriptors are validated data (the security policy
        // already rejected internal addresses at scan time).
        const connector = requireAsset<TitanConnectorAsset>(manifest, asset, 'endpoints');
        log.info('connector package registered', {
          packageId,
          service: connector.service,
          endpoints: connector.endpoints.length,
        });
        break;
      }
    }
  }

  /** Deactivate an install through the platform (uninstall path). */
  private async deactivate(install: MarketplaceInstall): Promise<void> {
    const { manifest, asset } = await this.resolveAssetFor(install);
    switch (install.category) {
      case 'application': {
        const pluginService = getPluginService();
        if (pluginService) await pluginService.uninstall(manifest.id);
        break;
      }
      case 'theme': {
        if (asset) {
          for (const token of Object.keys((asset as TitanThemeAsset).tokens)) {
            document.documentElement.style.removeProperty(token);
          }
        }
        break;
      }
      case 'agent': {
        const agentService = getAgentService();
        if (agentService) await agentService.unregisterAgent(manifest.id);
        break;
      }
      case 'widget': {
        if (asset) {
          const widget = asset as TitanWidgetAsset;
          unregisterMarketplaceWidgetAsset(widget.type);
          const dashboardService = getDashboardService();
          if (dashboardService) {
            for (const dashboard of await dashboardService.manager.list()) {
              const layout = await dashboardService.manager.getLayout(dashboard.id);
              for (const placed of layout.widgets.filter((w) => w.widgetType === widget.type)) {
                await dashboardService.manager.removeWidget(dashboard.id, placed.id);
              }
            }
          }
        }
        break;
      }
      case 'template': {
        if (asset) {
          const template = asset as TitanTemplateAsset;
          const dashboardService = getDashboardService();
          if (dashboardService) {
            const match = (await dashboardService.manager.list()).find(
              (dashboard) => dashboard.name === template.dashboardName,
            );
            if (match) await dashboardService.manager.deleteDashboard(match.id);
          }
        }
        break;
      }
      case 'connector':
        break;
    }
  }

  /** Rebuild the envelope for an installed record (boot re-activation). */
  private async buildEnvelope(
    packageId: string,
    version: string,
  ): Promise<TitanPackage | null> {
    const loaded = this.packages.get(packageId);
    if (!loaded) return null;
    const manifest = loaded.manifests.get(version) ?? latestManifest(loaded);
    return {
      manifest,
      asset: loaded.asset,
      documentation: loaded.documentation,
      signature: loaded.signatures.get(manifest.version) ?? '',
    };
  }

  private async resolveAssetFor(
    install: MarketplaceInstall,
  ): Promise<{ manifest: TitanPackageManifest; asset: TitanPackageAsset | null }> {
    const envelope =
      (await this.buildEnvelope(install.packageId, install.version)) ??
      this.published.get(install.packageId) ??
      null;
    return {
      manifest: envelope?.manifest ?? install.manifest,
      // Externally imported packages re-activate from the persisted asset.
      asset: envelope?.asset ?? install.asset ?? null,
    };
  }

  private entryLoaderFor(packageId: string): () => Promise<unknown> {
    for (const [path, loader] of Object.entries(entryFiles)) {
      if (path.includes(`/${packageId}/`)) return loader;
    }
    throw new Error(
      `Application package "${packageId}" has no bundled entry module in this runtime; only data-category packages install from external imports`,
    );
  }

  /** Coerce unknown raw input into a typed envelope (preflight path). */
  private coercePackage(raw: unknown): TitanPackage {
    if (typeof raw === 'string') {
      return validateOrThrow(titanPackageSchema, JSON.parse(raw), '.titanpkg envelope');
    }
    return validateOrThrow(titanPackageSchema, raw, '.titanpkg envelope');
  }

  private publishInstallEvents(pkg: TitanPackage): void {
    const bus = getEventBus();
    // Application packages publish PLUGIN_INSTALLED through the Phase 4
    // plugin loader already; the marketplace publishes it for the
    // data-driven categories (014 section 35).
    if (pkg.manifest.category !== 'application') {
      bus.publish(
        'PLUGIN_INSTALLED',
        {
          packageId: pkg.manifest.id,
          version: pkg.manifest.version,
          category: pkg.manifest.category,
          permissions: pkg.manifest.permissions,
        },
        { source: 'marketplace-service' },
      );
    }
    if (pkg.manifest.category === 'theme') {
      bus.publish(
        'THEME_INSTALLED',
        { packageId: pkg.manifest.id },
        { source: 'marketplace-service' },
      );
    }
    if (pkg.manifest.category === 'agent') {
      bus.publish(
        'AGENT_INSTALLED',
        { packageId: pkg.manifest.id },
        { source: 'marketplace-service' },
      );
    }
  }

  private async recordEvent(
    event: Parameters<MarketplaceRepository['recordEvent']>[0]['event'],
    packageId: string,
    version: string | null,
    detail: Record<string, unknown>,
  ): Promise<void> {
    await this.data
      .recordEvent({
        id: createTitanId('mkt-event'),
        packageId,
        event,
        version,
        detail,
      })
      .catch((error: unknown) => {
        log.warn('marketplace analytics write failed', {
          event,
          error: error instanceof Error ? error.message : String(error),
        });
      });
  }
}

/** The latest (highest-version) manifest of a loaded package. */
function latestManifest(loaded: LoadedPackage): TitanPackageManifest {
  const versions = [...loaded.manifests.values()];
  return versions.reduce((latest, candidate) =>
    compareVersionStrings(candidate.version, latest.version) > 0 ? candidate : latest,
  );
}

function latestVersionOf(loaded: LoadedPackage): string {
  return latestManifest(loaded).version;
}

function compareVersionStrings(a: string, b: string): number {
  const [majorA = 0, minorA = 0, patchA = 0] = a.split('.').map(Number);
  const [majorB = 0, minorB = 0, patchB = 0] = b.split('.').map(Number);
  if (majorA !== majorB) return majorA - majorB;
  if (minorA !== minorB) return minorA - minorB;
  return patchA - patchB;
}

/** Narrow an asset to its expected shape with a clear error. */
function requireAsset<T extends TitanPackageAsset>(
  manifest: TitanPackageManifest,
  asset: TitanPackageAsset | null,
  probe: string,
): T {
  if (!asset || !(probe in (asset as unknown as Record<string, unknown>))) {
    throw new Error(`${manifest.category} package "${manifest.id}" is missing its asset payload`);
  }
  return asset as T;
}

/** Derive the strict plugin manifest (003 section 7) from the package manifest. */
function pluginManifestFrom(manifest: TitanPackageManifest): Record<string, unknown> {
  return {
    id: manifest.id,
    name: manifest.name,
    version: manifest.version,
    author: manifest.author,
    description: manifest.description,
    category: 'application',
    entry: manifest.entry,
    icon: manifest.icon,
    permissions: [...manifest.permissions],
    dependencies: [...manifest.dependencies],
    minTitanVersion: manifest.minTitanVersion,
  };
}

let service: MarketplaceService | null = null;
let servicePromise: Promise<MarketplaceServiceRuntime> | null = null;

/**
 * Initialize the marketplace platform (boot stage). Idempotent; uses
 * the SQLite marketplace repository when the database is available
 * and falls back to the in-memory port otherwise.
 */
export async function initMarketplaceService(): Promise<MarketplaceServiceRuntime> {
  if (service) return service;
  if (servicePromise) return servicePromise;
  servicePromise = (async () => {
    const database = await getShellDatabase();
    const data: MarketplaceDataPort = database
      ? new SqliteMarketplacePort(database.marketplace)
      : new InMemoryMarketplaceDataPort();
    if (!database) {
      log.warn('marketplace state will not persist (no database)');
    }
    const instance = new MarketplaceService({
      data,
      persisted: database !== null,
      titanVersion: useShellStore.getState().version,
    });
    await instance.bootstrap();
    service = instance;
    return instance;
  })();
  return servicePromise;
}

/** The running marketplace service (null before initMarketplaceService). */
export function getMarketplaceService(): MarketplaceServiceRuntime | null {
  return service;
}

/** Test seam: full teardown so the next boot starts from scratch. */
export function resetMarketplaceServiceForTests(): void {
  service = null;
  servicePromise = null;
}
