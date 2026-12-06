-- 0007_monitoring (007 section 4 / 004-Database-Spec monitoring schema / 009 sections 12, 27)
-- Creates: system_metrics, process_metrics.
-- Purpose: Phase 5 monitoring platform historical storage - raw samples
-- retain for 30 days (009 section 26); the metric repository prunes on
-- the engine's periodic retention pass.

CREATE TABLE IF NOT EXISTS system_metrics (
    id          TEXT PRIMARY KEY,
    timestamp   INTEGER NOT NULL,
    cpu_usage   REAL NOT NULL,
    ram_usage   REAL,
    disk_usage  REAL,
    gpu_usage   REAL,
    network_in  REAL,
    network_out REAL,
    temperature REAL
);

CREATE INDEX IF NOT EXISTS idx_system_metrics_timestamp
    ON system_metrics (timestamp DESC);

CREATE TABLE IF NOT EXISTS process_metrics (
    id           TEXT PRIMARY KEY,
    process_id   TEXT NOT NULL,
    process_name TEXT NOT NULL,
    cpu_usage    REAL,
    memory_usage REAL,
    timestamp    INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_process_metrics_timestamp
    ON process_metrics (timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_process_metrics_process
    ON process_metrics (process_id, timestamp DESC);
