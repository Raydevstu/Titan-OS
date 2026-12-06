//! database-core - the migration model and SQLCipher provider the
//! Phase 3 persistence layer executes against SQLite
//! (007-Database-Migrations-and-Repository-Layer-Spec).
//! Migration definitions are sequential, immutable and checksum-tracked.

pub mod cipher;
pub mod runner;

use serde::{Deserialize, Serialize};

/// A single migration definition (007 sections 4-5).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Migration {
    pub id: String,
    pub version: String,
    pub sql: String,
}

/// Recorded migration state stored in schema_migrations (007 section 6).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppliedMigration {
    pub id: String,
    pub version: String,
    pub checksum: String,
    pub executed_at: i64,
}

/// Plan which migrations must run for the current database state
/// (007 section 5 execution order: sequential, never skipping).
pub fn plan_migrations(
    defined: &[Migration],
    applied: &[AppliedMigration],
) -> Result<Vec<Migration>, String> {
    let mut pending = Vec::new();
    for (index, migration) in defined.iter().enumerate() {
        let expected_order = format!("{:04}", index + 1);
        if !migration.id.starts_with(&expected_order) {
            return Err(format!(
                "migration {} breaks sequential ordering (expected prefix {})",
                migration.id, expected_order
            ));
        }
        let already = applied.iter().any(|entry| entry.id == migration.id);
        if !already {
            pending.push(migration.clone());
        }
    }
    Ok(pending)
}

/// Stable FNV-1a checksum for migration content (007 section 6).
pub fn checksum(content: &str) -> String {
    let mut hash: u64 = 0xcbf29ce484222325;
    for byte in content.bytes() {
        hash ^= byte as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    format!("{hash:016x}")
}

/// Detect tampering with already-applied migrations (007 section 6).
pub fn detect_corruption(
    defined: &[Migration],
    applied: &[AppliedMigration],
) -> Result<(), String> {
    for entry in applied {
        if let Some(migration) = defined.iter().find(|candidate| candidate.id == entry.id) {
            let current = checksum(&migration.sql);
            if current != entry.checksum {
                return Err(format!(
                    "migration {} checksum mismatch: applied {} != current {}",
                    entry.id, entry.checksum, current
                ));
            }
        } else {
            return Err(format!(
                "applied migration {} is missing from the migration set",
                entry.id
            ));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn migrations() -> Vec<Migration> {
        vec![
            Migration {
                id: "0001_core".to_string(),
                version: "0.3.0".to_string(),
                sql: "CREATE TABLE users (id TEXT PRIMARY KEY);".to_string(),
            },
            Migration {
                id: "0002_workspaces".to_string(),
                version: "0.3.0".to_string(),
                sql: "CREATE TABLE workspaces (id TEXT PRIMARY KEY);".to_string(),
            },
        ]
    }

    fn applied_first() -> Vec<AppliedMigration> {
        vec![AppliedMigration {
            id: "0001_core".to_string(),
            version: "0.3.0".to_string(),
            checksum: checksum("CREATE TABLE users (id TEXT PRIMARY KEY);"),
            executed_at: 1_700_000_000_000,
        }]
    }

    #[test]
    fn plans_only_pending_migrations_in_order() {
        let pending = plan_migrations(&migrations(), &applied_first()).unwrap();
        assert_eq!(pending.len(), 1);
        assert_eq!(pending[0].id, "0002_workspaces");

        let all = plan_migrations(&migrations(), &[]).unwrap();
        assert_eq!(all.len(), 2);
    }

    #[test]
    fn rejects_out_of_order_migration_sets() {
        let mut broken = migrations();
        broken.swap(0, 1);
        assert!(plan_migrations(&broken, &[]).is_err());
    }

    #[test]
    fn checksums_are_stable_and_sensitive() {
        assert_eq!(checksum("CREATE TABLE a;"), checksum("CREATE TABLE a;"));
        assert_ne!(checksum("CREATE TABLE a;"), checksum("CREATE TABLE b;"));
    }

    #[test]
    fn detects_tampering_and_missing_entries() {
        assert!(detect_corruption(&migrations(), &applied_first()).is_ok());

        let mut tampered = applied_first();
        tampered[0].checksum = checksum("modified sql");
        assert!(detect_corruption(&migrations(), &tampered).is_err());

        let orphan = vec![AppliedMigration {
            id: "9999_ghost".to_string(),
            version: "0.3.0".to_string(),
            checksum: String::new(),
            executed_at: 0,
        }];
        assert!(detect_corruption(&migrations(), &orphan).is_err());
    }
}
