//! monitoring-core - the Phase 5 sysinfo collector and metrics model
//! (009-Monitoring-and-Observability-Engine-Spec).
//!
//! The web runtime measures what the browser can observe; the desktop
//! runtime gets real system metrics here: CPU (total + per core),
//! memory, disks and the top processes through the `sysinfo` crate,
//! serialized into the exact shape the TypeScript MonitoringSample
//! expects (packages/types monitoring.ts).

use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use sysinfo::{Disks, System};

/// CPU metrics (009 section 7).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CpuMetrics {
    pub usage_percent: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub per_core: Option<Vec<f64>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub load_averages: Option<Vec<f64>>,
}

/// Memory metrics (009 section 8).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MemoryMetrics {
    pub usage_mb: Option<f64>,
    pub total_mb: Option<f64>,
    pub available_mb: Option<f64>,
    pub swap_usage_mb: Option<f64>,
    pub swap_total_mb: Option<f64>,
}

/// One mounted volume (009 section 9).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiskSample {
    pub id: String,
    pub label: String,
    pub total_bytes: Option<u64>,
    pub used_bytes: Option<u64>,
    pub usage_percent: Option<f64>,
}

/// One tracked process (009 section 12).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RuntimeProcess {
    pub id: String,
    pub name: String,
    pub cpu_percent: Option<f64>,
    pub memory_bytes: Option<u64>,
    pub status: Option<String>,
    pub uptime_ms: Option<u64>,
}

/// Network throughput since the previous sample (009 section 10).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NetworkMetrics {
    pub in_kbps: Option<f64>,
    pub out_kbps: Option<f64>,
}

/// The aggregate one collection tick produces (mirrors the TS contract).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MonitoringSample {
    pub source: &'static str,
    pub collected_at: i64,
    pub collection_ms: u64,
    pub cpu: CpuMetrics,
    pub memory: MemoryMetrics,
    pub disks: Vec<DiskSample>,
    pub processes: Vec<RuntimeProcess>,
    pub network: NetworkMetrics,
    pub temperature: Option<f64>,
}

/// Shared collector state: a long-lived System keeps CPU deltas between
/// ticks (sysinfo needs two refreshes MINIMUM_CPU_UPDATE_INTERVAL apart).
pub struct SysinfoCollector {
    system: Mutex<System>,
}

impl SysinfoCollector {
    pub fn new() -> Self {
        let mut system = System::new();
        // Prime the CPU counters so the first collect call already
        // reports a real delta.
        system.refresh_cpu_usage();
        Self {
            system: Mutex::new(system),
        }
    }

    /// Collect one full sample (009 sections 7-12).
    pub fn collect(&self, process_limit: usize) -> MonitoringSample {
        let started = std::time::Instant::now();
        let mut system = self.system.lock().expect("monitoring system mutex");

        system.refresh_cpu_usage();
        system.refresh_memory();
        // sysinfo reports a CPU delta only when refreshes are at least
        // MINIMUM_CPU_UPDATE_INTERVAL apart; the engine samples at 1 s
        // (009 section 7), comfortably above that floor.

        let per_core: Vec<f64> = system
            .cpus()
            .iter()
            .map(|cpu| round2(cpu.cpu_usage() as f64))
            .collect();
        let cpu_usage = if per_core.is_empty() {
            0.0
        } else {
            round2(per_core.iter().sum::<f64>() / per_core.len() as f64)
        };

        let memory = MemoryMetrics {
            usage_mb: Some(bytes_to_mb(system.used_memory())),
            total_mb: Some(bytes_to_mb(system.total_memory())),
            available_mb: Some(bytes_to_mb(system.available_memory())),
            swap_usage_mb: Some(bytes_to_mb(system.used_swap())),
            swap_total_mb: Some(bytes_to_mb(system.total_swap())),
        };

        let disks = collect_disks();
        let processes = collect_processes(&mut system, process_limit);
        let load_averages = read_load_averages();

        MonitoringSample {
            source: "desktop-sysinfo",
            collected_at: now_ms(),
            collection_ms: started.elapsed().as_millis() as u64,
            cpu: CpuMetrics {
                usage_percent: cpu_usage,
                per_core: Some(per_core),
                load_averages,
            },
            memory,
            disks,
            processes,
            // Network counters need cross-tick deltas on the shared state;
            // they join the pipeline with the dashboard phase (009 section 10).
            network: NetworkMetrics {
                in_kbps: None,
                out_kbps: None,
            },
            // sysinfo exposes per-sensor temperatures; platform support is
            // uneven, so temperature joins when the sensors land (009 section 6).
            temperature: None,
        }
    }
}

impl Default for SysinfoCollector {
    fn default() -> Self {
        Self::new()
    }
}

fn collect_disks() -> Vec<DiskSample> {
    let disks = Disks::new_with_refreshed_list();
    disks
        .list()
        .iter()
        .map(|disk| {
            let total = disk.total_space();
            let available = disk.available_space();
            let used = total.saturating_sub(available);
            DiskSample {
                id: disk
                    .mount_point()
                    .to_string_lossy()
                    .to_string(),
                label: disk
                    .name()
                    .to_string_lossy()
                    .to_string(),
                total_bytes: Some(total),
                used_bytes: Some(used),
                usage_percent: if total > 0 {
                    Some(round2(used as f64 / total as f64 * 100.0))
                } else {
                    None
                },
            }
        })
        .collect()
}

fn collect_processes(system: &mut System, limit: usize) -> Vec<RuntimeProcess> {
    system.refresh_processes(sysinfo::ProcessesToUpdate::All, true);
    let mut processes: Vec<RuntimeProcess> = system
        .processes()
        .values()
        .map(|process| RuntimeProcess {
            id: process.pid().to_string(),
            name: process.name().to_string_lossy().to_string(),
            cpu_percent: Some(round2(process.cpu_usage() as f64)),
            memory_bytes: Some(process.memory()),
            status: Some(format!("{:?}", process.status())),
            uptime_ms: process.run_time().saturating_mul(1000),
        })
        .collect();
    // Top by CPU, then memory (009 section 12: track every important process).
    processes.sort_by(|a, b| {
        b.cpu_percent
            .partial_cmp(&a.cpu_percent)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then(
                b.memory_bytes
                    .cmp(&a.memory_bytes),
            )
    });
    processes.truncate(limit);
    processes
}

fn read_load_averages() -> Option<Vec<f64>> {
    #[cfg(unix)]
    {
        let load = System::load_average();
        Some(vec![load.one, load.five, load.fifteen])
    }
    #[cfg(not(unix))]
    {
        None
    }
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as i64)
        .unwrap_or(0)
}

fn bytes_to_mb(bytes: u64) -> f64 {
    round2(bytes as f64 / (1024.0 * 1024.0))
}

fn round2(value: f64) -> f64 {
    (value * 100.0).round() / 100.0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn collects_a_real_sample_with_the_contract_shape() {
        let collector = SysinfoCollector::new();
        let sample = collector.collect(10);
        assert_eq!(sample.source, "desktop-sysinfo");
        assert!(sample.collected_at > 0);
        // CPU is a real measurement in the 0..=100 band.
        assert!((0.0..=100.0).contains(&sample.cpu.usage_percent));
        // Memory is always measurable on the desktop runtime.
        assert!(sample.memory.total_mb.unwrap_or(0.0) > 0.0);
        // At least one mounted volume exists with a sane percentage.
        assert!(!sample.disks.is_empty());
        let disk = &sample.disks[0];
        if let Some(percent) = disk.usage_percent {
            assert!((0.0..=100.0).contains(&percent));
        }
        assert!(sample.processes.len() <= 10);
        // Serializes to the wire format the TypeScript collector expects.
        let json = serde_json::to_value(&sample).unwrap();
        assert!(json["cpu"]["usage_percent"].is_number());
        assert!(json["disks"].is_array());
    }

    #[test]
    fn keeps_collecting_without_panicking_across_ticks() {
        let collector = SysinfoCollector::new();
        let first = collector.collect(5);
        let second = collector.collect(5);
        assert!(second.collected_at >= first.collected_at);
    }
}
