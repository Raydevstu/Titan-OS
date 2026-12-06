//! Sandbox policy + resource limits for desktop plugin isolation
//! (003-Plugin-SDK-Spec sections 15, 25).
//!
//! The web runtime enforces policy at the TitanAPI facade boundary
//! (`@titan/core-plugin-manager`); the desktop runtime adds this
//! policy object so the Rust host can gate the same permission catalog
//! and enforce the documented per-plugin resource limits before an
//! extension process is ever spawned.

use crate::PluginManifest;

/// Default per-plugin resource limits (003 section 25).
pub const DEFAULT_RESOURCE_LIMITS: ResourceLimits = ResourceLimits {
    max_memory_mb: 256,
    max_cpu_percent: 25,
    max_storage_mb: 500,
    max_connections: 8,
};

/// Per-plugin resource limits (003 section 25).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct ResourceLimits {
    pub max_memory_mb: u32,
    pub max_cpu_percent: u8,
    pub max_storage_mb: u32,
    pub max_connections: u32,
}

impl ResourceLimits {
    /// Reject non-positive or absurd values before they reach a process.
    pub fn validate(&self) -> Result<(), String> {
        if self.max_memory_mb < 16 {
            return Err(format!("max_memory_mb {} below the 16 MB floor", self.max_memory_mb));
        }
        if self.max_cpu_percent == 0 || self.max_cpu_percent > 100 {
            return Err(format!("max_cpu_percent {} outside 1-100", self.max_cpu_percent));
        }
        if self.max_storage_mb < 16 {
            return Err(format!("max_storage_mb {} below the 16 MB floor", self.max_storage_mb));
        }
        if self.max_connections == 0 {
            return Err("max_connections must be at least 1".to_string());
        }
        Ok(())
    }
}

/// Runtime counters the host tracks per plugin (003 section 15).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct SandboxCounters {
    pub subscriptions: u32,
    pub published: u32,
}

/// One plugin sandbox: the manifest-derived permission set, the resource
/// limits in force and the live usage counters.
pub struct PluginSandbox {
    manifest: PluginManifest,
    limits: ResourceLimits,
    counters: SandboxCounters,
}

impl PluginSandbox {
    /// Create a sandbox for a validated manifest with the given limits.
    pub fn new(manifest: PluginManifest, limits: ResourceLimits) -> Result<Self, String> {
        manifest.validate()?;
        limits.validate()?;
        Ok(Self {
            manifest,
            limits,
            counters: SandboxCounters::default(),
        })
    }

    /// The sandboxed plugin id.
    pub fn plugin_id(&self) -> &str {
        &self.manifest.id
    }

    /// Limits in force for this sandbox.
    pub fn limits(&self) -> ResourceLimits {
        self.limits
    }

    /// True when the plugin declared the permission (003 section 16).
    pub fn is_allowed(&self, permission: &str) -> bool {
        self.manifest.permissions.iter().any(|p| p == permission)
    }

    /// Fail-closed permission gate: Err names the missing permission.
    pub fn check(&self, permission: &str) -> Result<(), String> {
        if self.is_allowed(permission) {
            Ok(())
        } else {
            Err(format!(
                "permission denied: plugin {} has not been granted {}",
                self.manifest.id, permission
            ))
        }
    }

    /// Track one new event-bus subscription, enforcing the cap.
    pub fn track_subscription(&mut self) -> Result<(), String> {
        if self.counters.subscriptions + 1 > self.limits.max_connections {
            return Err(format!(
                "plugin {} exceeded maxConnections: {} > {}",
                self.manifest.id,
                self.counters.subscriptions + 1,
                self.limits.max_connections
            ));
        }
        self.counters.subscriptions += 1;
        Ok(())
    }

    /// Release a dropped subscription.
    pub fn release_subscription(&mut self) {
        self.counters.subscriptions = self.counters.subscriptions.saturating_sub(1);
    }

    /// Count one published event.
    pub fn record_publish(&mut self) {
        self.counters.published += 1;
    }

    /// Live counters (host-side health reporting).
    pub fn counters(&self) -> SandboxCounters {
        self.counters
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::PluginCategory;

    fn manifest() -> PluginManifest {
        PluginManifest {
            id: "titan.notepad".to_string(),
            name: "Titan Notepad".to_string(),
            version: "1.0.0".to_string(),
            author: "Titan Team".to_string(),
            description: "Multi-format editor".to_string(),
            category: PluginCategory::Application,
            entry: "dist/main.js".to_string(),
            icon: "icon.png".to_string(),
            permissions: vec!["notes.read".to_string(), "notes.write".to_string()],
            dependencies: vec![],
            min_titan_version: "0.2.0".to_string(),
        }
    }

    #[test]
    fn enforces_declared_permissions() {
        let sandbox = PluginSandbox::new(manifest(), DEFAULT_RESOURCE_LIMITS).unwrap();
        assert!(sandbox.check("notes.read").is_ok());
        assert!(sandbox.check("notes.write").is_ok());
        let denied = sandbox.check("filesystem.write").unwrap_err();
        assert!(denied.contains("permission denied"));
    }

    #[test]
    fn caps_event_bus_subscriptions() {
        let mut sandbox = PluginSandbox::new(
            manifest(),
            ResourceLimits {
                max_connections: 2,
                ..DEFAULT_RESOURCE_LIMITS
            },
        )
        .unwrap();
        assert!(sandbox.track_subscription().is_ok());
        assert!(sandbox.track_subscription().is_ok());
        let exceeded = sandbox.track_subscription().unwrap_err();
        assert!(exceeded.contains("maxConnections"));
        sandbox.release_subscription();
        assert!(sandbox.track_subscription().is_ok());
        sandbox.record_publish();
        sandbox.record_publish();
        assert_eq!(sandbox.counters().published, 2);
    }

    #[test]
    fn rejects_invalid_limits_and_manifests() {
        let bad_limits = ResourceLimits {
            max_memory_mb: 1,
            ..DEFAULT_RESOURCE_LIMITS
        };
        assert!(PluginSandbox::new(manifest(), bad_limits).is_err());

        let mut bad_manifest = manifest();
        bad_manifest.entry = String::new();
        assert!(PluginSandbox::new(bad_manifest, DEFAULT_RESOURCE_LIMITS).is_err());
    }
}
