//! plugin-runtime - plugin manifest validation and the permission model
//! shared with the Phase 4 plugin framework (003-Plugin-SDK-Spec).

pub mod sandbox;

use serde::{Deserialize, Serialize};

pub use sandbox::{PluginSandbox, ResourceLimits, SandboxCounters, DEFAULT_RESOURCE_LIMITS};

/// Permission identifiers enforced by the permission system (003 section 16).
pub const KNOWN_PERMISSIONS: &[&str] = &[
    "filesystem.read",
    "filesystem.write",
    "memory.read",
    "memory.write",
    "projects.read",
    "projects.write",
    "notes.read",
    "notes.write",
    "monitoring.read",
    "monitoring.write",
    "network.http",
    "network.websocket",
    "dashboard.create",
];

/// Plugin category (003 section 3).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PluginCategory {
    Application,
    Widget,
    Ai,
    Theme,
    Connector,
    Agent,
}

/// Plugin manifest contract (003 section 7).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PluginManifest {
    pub id: String,
    pub name: String,
    pub version: String,
    pub author: String,
    pub description: String,
    pub category: PluginCategory,
    pub entry: String,
    pub icon: String,
    pub permissions: Vec<String>,
    pub dependencies: Vec<String>,
    #[serde(rename = "minTitanVersion")]
    pub min_titan_version: String,
}

impl PluginManifest {
    /// Validate the manifest: identity, semver shape, permissions.
    pub fn validate(&self) -> Result<(), String> {
        if !self.id.contains('.') {
            return Err(format!(
                "plugin id {} must be dot-namespaced (e.g. titan.notepad)",
                self.id
            ));
        }
        if self.name.is_empty() {
            return Err(format!("plugin {} requires a name", self.id));
        }
        if !is_semver(&self.version) {
            return Err(format!("plugin {} version {} must be MAJOR.MINOR.PATCH", self.id, self.version));
        }
        if !is_semver(&self.min_titan_version) {
            return Err(format!(
                "plugin {} minTitanVersion {} must be MAJOR.MINOR.PATCH",
                self.id, self.min_titan_version
            ));
        }
        if self.entry.is_empty() {
            return Err(format!("plugin {} requires an entry point", self.id));
        }
        for permission in &self.permissions {
            if !KNOWN_PERMISSIONS.contains(&permission.as_str()) {
                return Err(format!(
                    "plugin {} requests unknown permission {permission}",
                    self.id
                ));
            }
        }
        Ok(())
    }

    /// Semver compatibility gate (003 section 23): every component of
    /// min_titan_version must be <= the running version.
    pub fn is_compatible_with(&self, titan_version: &str) -> bool {
        match (parse_semver(&self.min_titan_version), parse_semver(titan_version)) {
            (Some(required), Some(running)) => {
                running.0 >= required.0 && running.1 >= required.1 && running.2 >= required.2
            }
            _ => false,
        }
    }
}

fn is_semver(value: &str) -> bool {
    parse_semver(value).is_some()
}

fn parse_semver(value: &str) -> Option<(u32, u32, u32)> {
    let parts: Vec<&str> = value.split('.').collect();
    if parts.len() != 3 {
        return None;
    }
    Some((
        parts[0].parse().ok()?,
        parts[1].parse().ok()?,
        parts[2].parse().ok()?,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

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
    fn accepts_valid_manifests() {
        assert!(manifest().validate().is_ok());
    }

    #[test]
    fn rejects_invalid_manifests() {
        let mut bad = manifest();
        bad.id = "notepad".to_string();
        assert!(bad.validate().is_err());

        let mut bad_version = manifest();
        bad_version.version = "1.0".to_string();
        assert!(bad_version.validate().is_err());

        let mut bad_permission = manifest();
        bad_permission.permissions.push("kernel.root".to_string());
        assert!(bad_permission.validate().is_err());

        let mut bad_entry = manifest();
        bad_entry.entry = String::new();
        assert!(bad_entry.validate().is_err());
    }

    #[test]
    fn enforces_version_compatibility() {
        let plugin = manifest();
        assert!(plugin.is_compatible_with("0.2.0"));
        assert!(plugin.is_compatible_with("1.5.2"));
        assert!(!plugin.is_compatible_with("0.1.9"));
        assert!(!plugin.is_compatible_with("garbage"));
    }

    #[test]
    fn serializes_manifest_wire_format() {
        let json = serde_json::to_value(manifest()).unwrap();
        assert_eq!(json["minTitanVersion"], "0.2.0");
        assert_eq!(json["category"], "application");
    }
}
