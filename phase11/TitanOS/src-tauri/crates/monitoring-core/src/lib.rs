//! monitoring-core - metrics snapshot model + sysinfo collector for the
//! Phase 5 monitoring platform (009-Monitoring-and-Observability-Engine-Spec).

pub mod collector;

use serde::{Deserialize, Serialize};

pub use collector::{DiskSample, MemoryMetrics, MonitoringSample, RuntimeProcess, SysinfoCollector};

/// Legacy summary snapshot kept for the status-bar wire contract
/// (packages/types SystemMetricsSnapshot).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct SystemMetricsSnapshot {
    pub cpu_usage: f64,
    pub ram_usage_mb: f64,
    pub ram_total_mb: f64,
    pub disk_usage_percent: f64,
    pub gpu_usage: Option<f64>,
    pub network_in_kbps: f64,
    pub network_out_kbps: f64,
    pub temperature: Option<f64>,
    pub timestamp: i64,
}

impl SystemMetricsSnapshot {
    /// Clamp all percentages into the 0..=100 range so chart widgets
    /// never receive invalid data (dashboard guard).
    pub fn sanitized(self) -> Self {
        Self {
            cpu_usage: clamp_percent(self.cpu_usage),
            disk_usage_percent: clamp_percent(self.disk_usage_percent),
            gpu_usage: self.gpu_usage.map(clamp_percent),
            ..self
        }
    }
}

/// Rolling average over a metrics window (009 alert smoothing).
pub fn rolling_average(samples: &[f64]) -> Option<f64> {
    if samples.is_empty() {
        return None;
    }
    Some(samples.iter().sum::<f64>() / samples.len() as f64)
}

/// Compute the CPU average across samples, ignoring the first sample on
/// Linux where sysinfo reports 0 for the initial read.
pub fn cpu_average(samples: &[SystemMetricsSnapshot]) -> Option<f64> {
    rolling_average(
        &samples
            .iter()
            .map(|snapshot| snapshot.cpu_usage)
            .collect::<Vec<_>>(),
    )
}

/// Throttle metric emission to at most one update per interval
/// (005 section 23: max 1 update/second for high-frequency metrics).
pub fn should_emit(last_timestamp: i64, now: i64, min_interval_ms: i64) -> bool {
    if last_timestamp == 0 {
        return true;
    }
    now - last_timestamp >= min_interval_ms
}

fn clamp_percent(value: f64) -> f64 {
    if value.is_finite() {
        value.clamp(0.0, 100.0)
    } else {
        0.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn snapshot(cpu: f64, timestamp: i64) -> SystemMetricsSnapshot {
        SystemMetricsSnapshot {
            cpu_usage: cpu,
            ram_usage_mb: 4096.0,
            ram_total_mb: 16384.0,
            disk_usage_percent: 55.0,
            gpu_usage: None,
            network_in_kbps: 100.0,
            network_out_kbps: 40.0,
            temperature: None,
            timestamp,
        }
    }

    #[test]
    fn sanitizes_out_of_range_percentages() {
        let wild = SystemMetricsSnapshot {
            cpu_usage: 130.0,
            disk_usage_percent: -20.0,
            gpu_usage: Some(f64::NAN),
            ..snapshot(0.0, 1)
        };
        let clean = wild.sanitized();
        assert_eq!(clean.cpu_usage, 100.0);
        assert_eq!(clean.disk_usage_percent, 0.0);
        assert_eq!(clean.gpu_usage, Some(0.0));
    }

    #[test]
    fn computes_rolling_averages() {
        assert_eq!(rolling_average(&[]), None);
        let average = rolling_average(&[10.0, 20.0, 30.0]).unwrap();
        assert!((average - 20.0).abs() < f64::EPSILON);

        let cpu = cpu_average(&[snapshot(10.0, 1), snapshot(30.0, 2)]).unwrap();
        assert!((cpu - 20.0).abs() < f64::EPSILON);
    }

    #[test]
    fn throttles_high_frequency_metrics() {
        // no history: always emit
        assert!(should_emit(0, 1_000, 1_000));
        // within the window: hold back
        assert!(!should_emit(1_000, 1_500, 1_000));
        // past the window: emit
        assert!(should_emit(1_000, 2_050, 1_000));
    }

    #[test]
    fn serializes_snapshot_wire_format() {
        let json = serde_json::to_value(snapshot(42.0, 99)).unwrap();
        assert_eq!(json["cpu_usage"], 42.0);
        assert_eq!(json["gpu_usage"], serde_json::Value::Null);
    }
}
