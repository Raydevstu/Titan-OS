-- 0007_monitoring (down) - drop the monitoring historical tables.

DROP INDEX IF EXISTS idx_process_metrics_process;
DROP INDEX IF EXISTS idx_process_metrics_timestamp;
DROP TABLE IF EXISTS process_metrics;
DROP INDEX IF EXISTS idx_system_metrics_timestamp;
DROP TABLE IF EXISTS system_metrics;
