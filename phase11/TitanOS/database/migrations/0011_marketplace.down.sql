-- 0011_marketplace (rollback): drops the Phase 11 marketplace ledger,
-- ratings, analytics trail and developer console publications.

DROP INDEX IF EXISTS marketplace_published_pkg_uq;
DROP TABLE IF EXISTS marketplace_published;

DROP INDEX IF EXISTS idx_marketplace_events_created;
DROP INDEX IF EXISTS idx_marketplace_events_pkg;
DROP TABLE IF EXISTS marketplace_events;

DROP INDEX IF EXISTS idx_marketplace_ratings_pkg;
DROP INDEX IF EXISTS marketplace_ratings_uq;
DROP TABLE IF EXISTS marketplace_ratings;

DROP INDEX IF EXISTS idx_marketplace_installs_updated;
DROP INDEX IF EXISTS idx_marketplace_installs_category;
DROP INDEX IF EXISTS marketplace_installs_pkg_uq;
DROP TABLE IF EXISTS marketplace_installs;
