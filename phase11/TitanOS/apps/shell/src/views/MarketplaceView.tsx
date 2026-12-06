import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  MarketplaceCategory,
  MarketplaceInstall,
  MarketplaceListing,
  MarketplaceTrustLevel,
  TitanPackageManifest,
  TitanPackageAsset,
} from '@titan/types';
import { Badge, Button, Input, Modal, Panel, PanelHeader } from '@titan/ui';
import { getMarketplaceService, type MarketplaceServiceRuntime } from '../services/marketplace-service';

/**
 * MarketplaceView - the Phase 11 Marketplace app (016 Phase 11 /
 * 014 sections 10-24): Package Registry browse + search with category
 * and trust filters, the staged Install Workflow (validate -> scan ->
 * permission review -> install -> activate), external .titanpkg
 * import, Updates + Rollback, Ratings + Reviews and the Developer
 * Console publishing flow. Acceptance gate: Install External
 * Extension.
 */
const CATEGORIES: readonly { id: MarketplaceCategory | 'all'; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'application', label: 'Apps' },
  { id: 'widget', label: 'Widgets' },
  { id: 'agent', label: 'Agents' },
  { id: 'theme', label: 'Themes' },
  { id: 'connector', label: 'Connectors' },
  { id: 'template', label: 'Templates' },
];

const TRUSTS: readonly { id: MarketplaceTrustLevel | 'all'; label: string }[] = [
  { id: 'all', label: 'Any trust' },
  { id: 'official', label: 'Official' },
  { id: 'verified', label: 'Verified' },
  { id: 'community', label: 'Community' },
];

type Tab = 'browse' | 'installed' | 'console';

export function MarketplaceView() {
  const service = getMarketplaceService();
  const [tab, setTab] = useState<Tab>('browse');
  const [text, setText] = useState('');
  const [category, setCategory] = useState<MarketplaceCategory | 'all'>('all');
  const [trust, setTrust] = useState<MarketplaceTrustLevel | 'all'>('all');
  const [listings, setListings] = useState<readonly MarketplaceListing[]>([]);
  const [installs, setInstalls] = useState<readonly MarketplaceInstall[]>([]);
  const [detail, setDetail] = useState<MarketplaceListing | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; message: string } | null>(null);

  const refresh = useCallback(async () => {
    const current = getMarketplaceService();
    if (!current) return;
    const results = await current.search({
      text,
      categories: category === 'all' ? [] : [category],
      trusts: trust === 'all' ? [] : [trust],
    });
    setListings(results.length > 0 ? results : current.popular());
    setInstalls(await current.installed());
  }, [text, category, trust]);

  useEffect(() => {
    if (!service) return;
    void refresh();
  }, [service, refresh]);

  if (!service) {
    return (
      <div className="scrollbar-thin h-full w-full overflow-y-auto p-5">
        <Panel>
          <PanelHeader
            title="Marketplace starting"
            description="The package registry initializes during the marketplace boot stage."
          />
        </Panel>
      </div>
    );
  }

  const installedIds = new Set(installs.map((install) => install.packageId));

  return (
    <div className="scrollbar-thin h-full w-full overflow-y-auto p-5" data-testid="marketplace-view">
      <div className="mx-auto flex max-w-4xl flex-col gap-4">
        <header>
          <h1 className="text-lg font-semibold tracking-tight">Marketplace</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Open ecosystem: every package is validated, security-scanned and signed before the
            install workflow activates it (014 sections 12, 18-19).
          </p>
        </header>

        <div className="flex flex-wrap items-center gap-1.5">
          {(['browse', 'installed', 'console'] as const).map((entry) => (
            <button
              key={entry}
              type="button"
              data-testid={`marketplace-tab-${entry}`}
              onClick={() => setTab(entry)}
              className={`h-8 rounded-md border px-3 text-xs font-medium capitalize ${
                tab === entry
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-background text-foreground hover:bg-accent'
              }`}
            >
              {entry === 'console' ? 'Developer Console' : entry}
              {entry === 'installed' && installs.length > 0 ? ` (${installs.length})` : ''}
            </button>
          ))}
        </div>

        {notice ? (
          <div
            data-testid="marketplace-notice"
            className={`rounded-lg border px-3 py-2 text-xs ${
              notice.ok
                ? 'border-border bg-muted text-foreground'
                : 'border-destructive/40 bg-destructive/10 text-destructive'
            }`}
          >
            {notice.message}
          </div>
        ) : null}

        {tab === 'browse' ? (
          <BrowseTab
            service={service}
            listings={listings}
            installedIds={installedIds}
            text={text}
            setText={setText}
            category={category}
            setCategory={setCategory}
            trust={trust}
            setTrust={setTrust}
            onOpenDetail={(listing) => setDetail(listing)}
            onNotice={setNotice}
            onChanged={refresh}
          />
        ) : null}

        {tab === 'installed' ? (
          <InstalledTab
            service={service}
            installs={installs}
            onOpenDetail={(listing) => setDetail(listing)}
            onNotice={setNotice}
            onChanged={refresh}
          />
        ) : null}

        {tab === 'console' ? (
          <ConsoleTab onNotice={setNotice} onChanged={refresh} />
        ) : null}

        {detail ? (
          <DetailDialog
            service={service}
            listing={detail}
            installed={installs.find((install) => install.packageId === detail.packageId) ?? null}
            onClose={() => setDetail(null)}
            onNotice={setNotice}
            onChanged={refresh}
          />
        ) : null}
      </div>
    </div>
  );
}

/** Browse + search + filters (014 sections 10-11). */
function BrowseTab({
  service,
  listings,
  installedIds,
  text,
  setText,
  category,
  setCategory,
  trust,
  setTrust,
  onOpenDetail,
  onNotice,
  onChanged,
}: {
  service: MarketplaceServiceRuntime;
  listings: readonly MarketplaceListing[];
  installedIds: ReadonlySet<string>;
  text: string;
  setText: (value: string) => void;
  category: MarketplaceCategory | 'all';
  setCategory: (value: MarketplaceCategory | 'all') => void;
  trust: MarketplaceTrustLevel | 'all';
  setTrust: (value: MarketplaceTrustLevel | 'all') => void;
  onOpenDetail: (listing: MarketplaceListing) => void;
  onNotice: (notice: { ok: boolean; message: string }) => void;
  onChanged: () => Promise<void>;
}) {
  const fileInput = useRef<HTMLInputElement | null>(null);

  /** External .titanpkg import (the Phase 11 acceptance gate). */
  async function importFile(file: File): Promise<void> {
    const raw = await file.text();
    try {
      JSON.parse(raw);
    } catch {
      onNotice({ ok: false, message: 'The file is not valid .titanpkg JSON' });
      return;
    }
    const preflight = await service.preflight(raw);
    if (!preflight.ok) {
      onNotice({
        ok: false,
        message: `Import rejected: ${[
          ...preflight.validation.issues,
          ...preflight.scan.findings.map((finding) => finding.message),
        ].join('; ')}`,
      });
      return;
    }
    const outcome = await service.importPackage(JSON.parse(raw));
    onNotice(
      outcome.ok
        ? { ok: true, message: `External package imported and activated: ${outcome.reason}` }
        : { ok: false, message: outcome.reason },
    );
    await onChanged();
  }

  return (
    <>
      <div className="flex flex-col gap-2">
        <Input
          placeholder="Search packages by name, tag, author…"
          value={text}
          onChange={(event) => setText(event.target.value)}
          data-testid="marketplace-search"
          aria-label="Search the package registry"
        />
        <div className="flex flex-wrap items-center gap-1.5">
          {CATEGORIES.map((entry) => (
            <button
              key={entry.id}
              type="button"
              data-testid={`marketplace-category-${entry.id}`}
              onClick={() => setCategory(entry.id)}
              className={`h-7 rounded-full border px-2.5 text-[11px] font-medium ${
                category === entry.id
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-background text-muted-foreground hover:text-foreground'
              }`}
            >
              {entry.label}
            </button>
          ))}
          <span className="mx-1 h-4 w-px bg-border" aria-hidden />
          {TRUSTS.map((entry) => (
            <button
              key={entry.id}
              type="button"
              data-testid={`marketplace-trust-${entry.id}`}
              onClick={() => setTrust(entry.id)}
              className={`h-7 rounded-full border px-2.5 text-[11px] font-medium ${
                trust === entry.id
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-background text-muted-foreground hover:text-foreground'
              }`}
            >
              {entry.label}
            </button>
          ))}
          <input
            ref={fileInput}
            type="file"
            accept=".titanpkg,.json,application/json"
            className="hidden"
            data-testid="marketplace-import-input"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void importFile(file);
              event.target.value = '';
            }}
          />
          <Button
            size="sm"
            variant="outline"
            className="ml-auto"
            data-testid="marketplace-import-button"
            onClick={() => fileInput.current?.click()}
          >
            Import .titanpkg
          </Button>
        </div>
      </div>

      <p className="text-xs text-muted-foreground" data-testid="marketplace-results-count">
        {listings.length} package{listings.length === 1 ? '' : 's'}
      </p>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {listings.map((listing) => (
          <PackageCard
            key={listing.packageId}
            listing={listing}
            installed={installedIds.has(listing.packageId)}
            onOpen={() => onOpenDetail(listing)}
          />
        ))}
      </div>
    </>
  );
}

/** One registry listing card. */
function PackageCard({
  listing,
  installed,
  onOpen,
}: {
  listing: MarketplaceListing;
  installed: boolean;
  onOpen: () => void;
}) {
  return (
    <Panel data-testid={`marketplace-card-${listing.packageId}`} className="flex flex-col gap-2 p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
            {listing.manifest.name}
            <span className="text-[10px] font-normal text-muted-foreground">
              v{listing.manifest.version}
            </span>
            {installed ? <Badge variant="success">installed</Badge> : null}
          </p>
          <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">{listing.packageId}</p>
        </div>
        <Badge variant={listing.trust === 'official' ? 'default' : 'secondary'}>
          {listing.trust}
        </Badge>
      </div>
      <p className="line-clamp-2 text-[11px] leading-snug text-muted-foreground">
        {listing.manifest.description}
      </p>
      <div className="mt-auto flex items-center justify-between gap-2 pt-1">
        <span className="text-[11px] text-muted-foreground" data-testid={`marketplace-stats-${listing.packageId}`}>
          {listing.stats.installs.toLocaleString('en-US')} installs · ★ {listing.stats.averageRating}
        </span>
        <Button size="sm" variant="outline" onClick={onOpen} data-testid={`marketplace-open-${listing.packageId}`}>
          Details
        </Button>
      </div>
    </Panel>
  );
}

/** Installed packages: updates, rollback, removal (014 sections 13, 37). */
function InstalledTab({
  service,
  installs,
  onOpenDetail,
  onNotice,
  onChanged,
}: {
  service: MarketplaceServiceRuntime;
  installs: readonly MarketplaceInstall[];
  onOpenDetail: (listing: MarketplaceListing) => void;
  onNotice: (notice: { ok: boolean; message: string }) => void;
  onChanged: () => Promise<void>;
}) {
  const [updates, setUpdates] = useState<readonly { packageId: string; latestVersion: string; changelog: string }[]>([]);

  useEffect(() => {
    void service.checkUpdates().then((checks) => {
      setUpdates(
        checks
          .filter((check) => check.updateAvailable)
          .map((check) => ({
            packageId: check.packageId,
            latestVersion: check.latestVersion,
            changelog: check.changelog,
          })),
      );
    });
  }, [service, installs]);

  async function run(action: 'update' | 'rollback' | 'remove', packageId: string): Promise<void> {
    const outcome =
      action === 'update'
        ? await service.update(packageId)
        : action === 'rollback'
          ? await service.rollback(packageId)
          : await service.remove(packageId);
    onNotice({ ok: outcome.ok, message: outcome.reason });
    await onChanged();
  }

  if (installs.length === 0) {
    return (
      <Panel>
        <PanelHeader
          title="No packages installed"
          description="Install a package from the registry or import an external .titanpkg file."
        />
      </Panel>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {updates.length > 0 ? (
        <p className="text-xs text-muted-foreground" data-testid="marketplace-updates-count">
          {updates.length} update{updates.length === 1 ? '' : 's'} available
        </p>
      ) : null}
      {installs.map((install) => {
        const update = updates.find((entry) => entry.packageId === install.packageId);
        const listing = service.listing(install.packageId);
        return (
          <Panel key={install.packageId} data-testid={`marketplace-install-${install.packageId}`} className="flex flex-col gap-2 p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                  {install.manifest.name}
                  <span className="text-[10px] font-normal text-muted-foreground">
                    v{install.version}
                  </span>
                  {update ? (
                    <Badge variant="warning" data-testid={`marketplace-update-badge-${install.packageId}`}>
                      v{update.latestVersion} available
                    </Badge>
                  ) : (
                    <Badge variant="success">up to date</Badge>
                  )}
                </p>
                <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                  {install.packageId} · {install.category} · {install.source}
                </p>
                {install.previousVersion ? (
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    Previous version retained: v{install.previousVersion}
                  </p>
                ) : null}
                {update ? (
                  <p className="mt-1 text-[11px] leading-snug text-muted-foreground">
                    {update.changelog}
                  </p>
                ) : null}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {update ? (
                <Button
                  size="sm"
                  disabled={!update}
                  data-testid={`marketplace-update-${install.packageId}`}
                  onClick={() => void run('update', install.packageId)}
                >
                  Update to v{update.latestVersion}
                </Button>
              ) : null}
              {install.previousVersion ? (
                <Button
                  size="sm"
                  variant="outline"
                  data-testid={`marketplace-rollback-${install.packageId}`}
                  onClick={() => void run('rollback', install.packageId)}
                >
                  Rollback to v{install.previousVersion}
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="ghost"
                className="ml-auto text-destructive hover:text-destructive"
                data-testid={`marketplace-remove-${install.packageId}`}
                onClick={() => void run('remove', install.packageId)}
              >
                Remove
              </Button>
            </div>
            {listing ? (
              <button
                type="button"
                className="self-start text-[11px] text-muted-foreground underline-offset-2 hover:underline"
                onClick={() => onOpenDetail(listing)}
              >
                View listing in registry
              </button>
            ) : null}
          </Panel>
        );
      })}
    </div>
  );
}

/** Package detail: permissions, versions, ratings, install actions. */
function DetailDialog({
  service,
  listing,
  installed,
  onClose,
  onNotice,
  onChanged,
}: {
  service: MarketplaceServiceRuntime;
  listing: MarketplaceListing;
  installed: MarketplaceInstall | null;
  onClose: () => void;
  onNotice: (notice: { ok: boolean; message: string }) => void;
  onChanged: () => Promise<void>;
}) {
  const [ratings, setRatings] = useState<{ ratings: readonly { author: string; stars: number; comment: string }[]; summary: { average: number; count: number } } | null>(null);
  const [stars, setStars] = useState(5);
  const [comment, setComment] = useState('');
  const [approval, setApproval] = useState<null | {
    version: string;
    permissions: readonly string[];
  }>(null);

  const refreshRatings = useCallback(() => {
    void service.ratingsFor(listing.packageId).then((result) => setRatings(result));
  }, [service, listing.packageId]);

  useEffect(() => {
    refreshRatings();
  }, [refreshRatings]);

  function requestInstall(version: string): void {
    if (listing.manifest.permissions.length === 0) {
      void doInstall(version);
      return;
    }
    setApproval({ version, permissions: listing.manifest.permissions });
  }

  async function doInstall(version: string): Promise<void> {
    const outcome = await service.install(listing.packageId, { version });
    onNotice({ ok: outcome.ok, message: outcome.reason });
    setApproval(null);
    await onChanged();
  }

  async function submitRating(): Promise<void> {
    const outcome = await service.rate(listing.packageId, stars, comment);
    onNotice({ ok: outcome.ok, message: outcome.reason });
    refreshRatings();
  }

  return (
    <>
      <Modal
        open
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        title={`${listing.manifest.name} — v${installed?.version ?? listing.manifest.version}`}
        description={listing.packageId}
      >
        <div className="flex max-h-[65vh] flex-col gap-3 overflow-y-auto px-4 py-3" data-testid={`marketplace-detail-${listing.packageId}`}>
          <p className="text-sm text-muted-foreground">{listing.manifest.description}</p>

          <div className="flex flex-wrap gap-1.5">
            <Badge variant="outline">{listing.manifest.category}</Badge>
            <Badge variant={listing.trust === 'official' ? 'default' : 'secondary'}>
              {listing.trust}
            </Badge>
            <Badge variant="outline">by {listing.manifest.publisher}</Badge>
            {listing.manifest.tags.map((tag) => (
              <Badge key={tag} variant="secondary">
                #{tag}
              </Badge>
            ))}
          </div>

          <section className="rounded-lg border border-border p-3">
            <p className="text-xs font-medium">Permissions (003 section 16)</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {listing.manifest.permissions.length === 0 ? (
                <Badge variant="outline">no permissions requested</Badge>
              ) : (
                listing.manifest.permissions.map((permission) => (
                  <Badge key={permission} variant="warning">
                    {permission}
                  </Badge>
                ))
              )}
            </div>
          </section>

          <section className="rounded-lg border border-border p-3">
            <p className="text-xs font-medium">Versions (014 section 21)</p>
            <ul className="mt-1.5 flex flex-col gap-1">
              {[...listing.versions].reverse().map((version) => (
                <li key={version.version} className="flex items-start justify-between gap-3 text-[11px]">
                  <span className="min-w-0">
                    <span className="font-mono font-medium">v{version.version}</span>
                    <span className="ml-2 text-muted-foreground">{version.changelog}</span>
                  </span>
                  {installed?.version === version.version ? (
                    <Badge variant="success">installed</Badge>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-6 px-2 text-[11px]"
                      data-testid={`marketplace-install-version-${version.version}`}
                      onClick={() => requestInstall(version.version)}
                    >
                      Install
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </section>

          <section className="rounded-lg border border-border p-3">
            <p className="text-xs font-medium">
              Ratings ({ratings ? `${ratings.summary.count} local · registry ★ ${listing.stats.averageRating}` : '…'})
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-1">
              {[1, 2, 3, 4, 5].map((value) => (
                <button
                  key={value}
                  type="button"
                  data-testid={`marketplace-star-${value}`}
                  onClick={() => setStars(value)}
                  className={`h-7 w-7 rounded-md border text-sm ${
                    value <= stars
                      ? 'border-primary bg-primary/15 text-primary'
                      : 'border-border text-muted-foreground'
                  }`}
                  aria-label={`Rate ${value} stars`}
                >
                  ★
                </button>
              ))}
              <Input
                value={comment}
                onChange={(event) => setComment(event.target.value)}
                placeholder="Optional review"
                className="ml-2 h-7 flex-1 text-xs"
                data-testid="marketplace-review-input"
              />
              <Button size="sm" variant="outline" onClick={() => void submitRating()} data-testid="marketplace-rate-button">
                Rate
              </Button>
            </div>
            {ratings && ratings.ratings.length > 0 ? (
              <ul className="mt-2 flex flex-col gap-1">
                {ratings.ratings.map((rating) => (
                  <li key={rating.author} className="text-[11px] text-muted-foreground">
                    {'★'.repeat(rating.stars)}
                    {'☆'.repeat(5 - rating.stars)} — {rating.comment || '(no review text)'}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-[11px] text-muted-foreground">No local ratings yet.</p>
            )}
          </section>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              disabled={installed?.version === listing.manifest.version}
              data-testid="marketplace-detail-install"
              onClick={() => requestInstall(listing.manifest.version)}
            >
              {installed ? `Install v${listing.manifest.version}` : 'Install latest'}
            </Button>
            {installed ? (
              <Button
                size="sm"
                variant="ghost"
                className="text-destructive hover:text-destructive"
                onClick={async () => {
                  const outcome = await service.remove(listing.packageId);
                  onNotice({ ok: outcome.ok, message: outcome.reason });
                  await onChanged();
                }}
              >
                Remove
              </Button>
            ) : null}
          </div>
        </div>
      </Modal>

      {approval ? (
        <Modal
          open
          onOpenChange={(open) => {
            if (!open) setApproval(null);
          }}
          title="Permission review"
          description="This package requests platform access (014 section 19)"
        >
          <div className="flex flex-col gap-3 px-4 py-3" data-testid="marketplace-permission-dialog">
            <p className="text-xs text-muted-foreground">
              {listing.manifest.name} v{approval.version} requests:
            </p>
            <ul className="flex flex-wrap gap-1.5">
              {approval.permissions.map((permission) => (
                <li key={permission}>
                  <Badge variant="warning">{permission}</Badge>
                </li>
              ))}
            </ul>
            <p className="text-[11px] text-muted-foreground">
              The security scanner passed this package (signature verified, no restricted calls).
              Declining installs nothing.
            </p>
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="outline" data-testid="marketplace-approve-decline" onClick={() => setApproval(null)}>
                Decline
              </Button>
              <Button size="sm" data-testid="marketplace-approve-accept" onClick={() => void doInstall(approval.version)}>
                Approve & install
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}
    </>
  );
}

/** Developer console: publish packages (014 sections 22-23). */
function ConsoleTab({
  onNotice,
  onChanged,
}: {
  onNotice: (notice: { ok: boolean; message: string }) => void;
  onChanged: () => Promise<void>;
}) {
  const service = getMarketplaceService();
  const [draft, setDraft] = useState({
    id: 'titan.theme.midnight-amber',
    name: 'Midnight Amber',
    version: '1.0.0',
    author: 'Local Developer',
    publisher: 'Local Developer',
    description: 'Warm amber highlights on deep midnight surfaces.',
    category: 'theme' as MarketplaceCategory,
    permissions: '',
    tags: 'theme, amber',
    asset: '{\n  "tokens": { "--primary": "38 92% 50%", "--ring": "38 92% 50%" }\n}',
    documentation: 'A locally published theme package: warm amber on midnight.',
  });
  const [publishing, setPublishing] = useState(false);

  async function publish(): Promise<void> {
    if (!service) return;
    setPublishing(true);
    try {
      const manifest: TitanPackageManifest = {
        id: draft.id.trim(),
        name: draft.name.trim(),
        version: draft.version.trim(),
        author: draft.author.trim() || 'Local Developer',
        description: draft.description.trim(),
        category: draft.category,
        entry: draft.category === 'application' ? 'src/main.tsx' : '',
        icon: 'package',
        permissions: draft.permissions
          .split(',')
          .map((entry) => entry.trim())
          .filter((entry) => entry.length > 0) as TitanPackageManifest['permissions'],
        dependencies: [],
        minTitanVersion: '0.2.0',
        maxTitanVersion: '2.0.0',
        tags: draft.tags
          .split(',')
          .map((entry) => entry.trim())
          .filter((entry) => entry.length > 0),
        publisher: draft.publisher.trim() || 'Local Developer',
      };
      let asset: TitanPackageAsset | null = null;
      if (draft.category !== 'application') {
        try {
          asset = JSON.parse(draft.asset) as TitanPackageAsset;
        } catch {
          onNotice({ ok: false, message: 'The asset payload is not valid JSON' });
          return;
        }
      }
      const outcome = await service.publish({
        manifest,
        asset,
        documentation: draft.documentation.trim() || 'Published through the developer console.',
      });
      onNotice({ ok: outcome.ok, message: outcome.reason });
      if (outcome.ok) await onChanged();
    } finally {
      setPublishing(false);
    }
  }

  const field = (label: string, key: keyof typeof draft, testId: string) => (
    <label className="flex flex-col gap-1 text-xs">
      <span className="font-medium text-muted-foreground">{label}</span>
      <Input
        value={draft[key]}
        onChange={(event) => setDraft((current) => ({ ...current, [key]: event.target.value }))}
        data-testid={testId}
      />
    </label>
  );

  return (
    <Panel>
      <PanelHeader
        title="Developer Console"
        description="Publish a package into the registry: validation → security scan → signature → publication (014 sections 22-23)"
      />
      <div className="grid grid-cols-1 gap-3 px-4 py-3 sm:grid-cols-2" data-testid="marketplace-console">
        {field('Package id', 'id', 'console-id')}
        {field('Name', 'name', 'console-name')}
        {field('Version', 'version', 'console-version')}
        {field('Publisher', 'publisher', 'console-publisher')}
        <label className="flex flex-col gap-1 text-xs sm:col-span-2">
          <span className="font-medium text-muted-foreground">Description</span>
          <Input
            value={draft.description}
            onChange={(event) => setDraft((current) => ({ ...current, description: event.target.value }))}
            data-testid="console-description"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          <span className="font-medium text-muted-foreground">Category</span>
          <select
            value={draft.category}
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                category: event.target.value as MarketplaceCategory,
              }))
            }
            className="h-9 rounded-md border border-border bg-background px-2 text-sm outline-none focus:ring-2 focus:ring-ring"
            data-testid="console-category"
          >
            {(['theme', 'widget', 'agent', 'connector', 'template'] as const).map((entry) => (
              <option key={entry} value={entry}>
                {entry}
              </option>
            ))}
          </select>
        </label>
        {field('Permissions (comma separated)', 'permissions', 'console-permissions')}
        {field('Tags (comma separated)', 'tags', 'console-tags')}
        <label className="flex flex-col gap-1 text-xs sm:col-span-2">
          <span className="font-medium text-muted-foreground">Asset payload (JSON)</span>
          <textarea
            value={draft.asset}
            onChange={(event) => setDraft((current) => ({ ...current, asset: event.target.value }))}
            rows={4}
            className="rounded-md border border-border bg-background px-3 py-2 font-mono text-xs outline-none focus:ring-2 focus:ring-ring"
            data-testid="console-asset"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs sm:col-span-2">
          <span className="font-medium text-muted-foreground">Documentation</span>
          <textarea
            value={draft.documentation}
            onChange={(event) => setDraft((current) => ({ ...current, documentation: event.target.value }))}
            rows={2}
            className="rounded-md border border-border bg-background px-3 py-2 text-xs outline-none focus:ring-2 focus:ring-ring"
            data-testid="console-documentation"
          />
        </label>
        <div className="sm:col-span-2">
          <Button
            size="sm"
            disabled={publishing}
            data-testid="console-publish"
            onClick={() => void publish()}
          >
            {publishing ? 'Publishing…' : 'Validate & publish'}
          </Button>
        </div>
      </div>
    </Panel>
  );
}
