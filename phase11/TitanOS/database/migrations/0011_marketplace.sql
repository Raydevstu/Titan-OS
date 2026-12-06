-- 0011_marketplace (016-MVP-Implementation-Roadmap Phase 11:
-- Marketplace UI, Package Registry, Install Workflow, Updates, Ratings;
-- gate: Install External Extension).
-- Creates: marketplace_installs, marketplace_ratings,
-- marketplace_events, marketplace_published.
--
-- Design (014 sections 12-14, 21-25, 37): marketplace_installs is the
-- install ledger - one row per package with the version pin, the
-- retained previous version (rollback support), the source
-- (registry / external import / developer console), the full
-- manifest, the category asset payload (needed to re-activate
-- external data packages after a restart) and the granted
-- permissions. marketplace_ratings stores the user's 1-5 star
-- ratings and reviews (unique per package + author; ratings are
-- community data and outlive installs, so no ledger FK).
-- marketplace_events is the analytics trail (installs, updates,
-- removals, rollbacks, ratings, searches, publications).
-- marketplace_published retains packages published through the
-- developer console so they survive restarts.

CREATE TABLE IF NOT EXISTS marketplace_installs (
    id                TEXT PRIMARY KEY,
    package_id        TEXT NOT NULL,
    version           TEXT NOT NULL,
    previous_version  TEXT,
    source            TEXT NOT NULL DEFAULT 'registry'
        CHECK (source IN ('registry', 'external', 'developer-console')),
    category          TEXT NOT NULL
        CHECK (category IN ('application', 'widget', 'agent', 'theme', 'connector', 'template')),
    manifest_json     TEXT NOT NULL,
    assets_json       TEXT NOT NULL DEFAULT 'null',
    permissions_json  TEXT NOT NULL DEFAULT '[]',
    installed_at      INTEGER NOT NULL,
    updated_at        INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS marketplace_installs_pkg_uq
    ON marketplace_installs (package_id);
CREATE INDEX IF NOT EXISTS idx_marketplace_installs_category ON marketplace_installs (category);
CREATE INDEX IF NOT EXISTS idx_marketplace_installs_updated ON marketplace_installs (updated_at DESC);

-- User ratings: 1-5 stars + review text (014 section 24). Community
-- data: rows persist across installs and removals.
CREATE TABLE IF NOT EXISTS marketplace_ratings (
    id          TEXT PRIMARY KEY,
    package_id  TEXT NOT NULL,
    author      TEXT NOT NULL,
    stars       INTEGER NOT NULL CHECK (stars BETWEEN 1 AND 5),
    comment     TEXT NOT NULL DEFAULT '',
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS marketplace_ratings_uq
    ON marketplace_ratings (package_id, author);
CREATE INDEX IF NOT EXISTS idx_marketplace_ratings_pkg ON marketplace_ratings (package_id);

-- Analytics trail (014 section 25: installs, uninstalls, ratings, updates).
CREATE TABLE IF NOT EXISTS marketplace_events (
    id           TEXT PRIMARY KEY,
    package_id   TEXT NOT NULL,
    event        TEXT NOT NULL
        CHECK (event IN ('searched', 'installed', 'updated', 'removed', 'rolled-back', 'rated', 'published')),
    version      TEXT,
    detail_json  TEXT NOT NULL DEFAULT '{}',
    created_at   INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_marketplace_events_pkg ON marketplace_events (package_id);
CREATE INDEX IF NOT EXISTS idx_marketplace_events_created ON marketplace_events (created_at DESC);

-- Developer console publications (014 sections 21-23).
CREATE TABLE IF NOT EXISTS marketplace_published (
    id           TEXT PRIMARY KEY,
    package_id   TEXT NOT NULL,
    manifest_json TEXT NOT NULL,
    assets_json  TEXT NOT NULL DEFAULT 'null',
    signature    TEXT NOT NULL,
    created_at   INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS marketplace_published_pkg_uq
    ON marketplace_published (package_id);
