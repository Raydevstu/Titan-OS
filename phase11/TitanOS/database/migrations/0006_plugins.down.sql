-- 0006_plugins (down) - drop the plugin framework tables.

DROP INDEX IF EXISTS idx_plugin_metrics_plugin_ts;
DROP TABLE IF EXISTS plugin_metrics;
DROP INDEX IF EXISTS idx_plugin_permissions_granted;
DROP INDEX IF EXISTS plugin_permissions_uq;
DROP TABLE IF EXISTS plugin_permissions;
DROP INDEX IF EXISTS idx_plugins_updated_at;
DROP INDEX IF EXISTS idx_plugins_state;
DROP INDEX IF EXISTS idx_plugins_enabled;
DROP INDEX IF EXISTS plugins_plugin_id_uq;
DROP TABLE IF EXISTS plugins;
