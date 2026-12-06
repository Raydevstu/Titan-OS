//! Migration execution against a live SQLite connection
//! (007-Database-Migrations-and-Repository-Layer-Spec sections 5-6).
//!
//! Extends the pure migration model (plan_migrations / checksum /
//! detect_corruption) with a rusqlite-backed executor: applies each
//! pending migration inside its own transaction and records it in
//! schema_migrations with the same FNV-1a checksum the TypeScript
//! runner produces, so both runtimes agree on migration state.

use crate::{AppliedMigration, Migration};
use rusqlite::{params, Connection};

/// Executes migrations against one SQLite connection.
pub struct MigrationRunner<'a> {
    connection: &'a Connection,
    definitions: Vec<Migration>,
}

impl<'a> MigrationRunner<'a> {
    /// Bind a runner to a connection and a migration set.
    pub fn new(connection: &'a Connection, definitions: Vec<Migration>) -> Self {
        Self {
            connection,
            definitions,
        }
    }

    /// Apply every pending migration, in order, each inside one
    /// transaction (007 section 5). Returns the applied ids.
    pub fn apply_all(&mut self) -> Result<Vec<String>, String> {
        let applied = self.list_applied()?;
        let pending = crate::plan_migrations(&self.definitions, &applied)?;
        let mut applied_ids = Vec::with_capacity(pending.len());
        for migration in &pending {
            self.apply_one(migration)?;
            applied_ids.push(migration.id.clone());
        }
        Ok(applied_ids)
    }

    /// Apply the first `steps` pending migrations.
    pub fn apply_steps(&mut self, steps: usize) -> Result<Vec<String>, String> {
        let applied = self.list_applied()?;
        let pending = crate::plan_migrations(&self.definitions, &applied)?;
        let mut applied_ids = Vec::with_capacity(steps.min(pending.len()));
        for migration in pending.iter().take(steps) {
            self.apply_one(migration)?;
            applied_ids.push(migration.id.clone());
        }
        Ok(applied_ids)
    }

    /// Current migration state (007 section 6 tracking table).
    pub fn list_applied(&self) -> Result<Vec<AppliedMigration>, String> {
        if !self.tracking_table_exists()? {
            return Ok(Vec::new());
        }
        let mut statement = self
            .connection
            .prepare("SELECT id, version, checksum, executed_at FROM schema_migrations ORDER BY rowid")
            .map_err(|error| format!("prepare list_applied: {error}"))?;
        let rows = statement
            .query_map([], |row| {
                Ok(AppliedMigration {
                    id: row.get(0)?,
                    version: row.get(1)?,
                    checksum: row.get(2)?,
                    executed_at: row.get(3)?,
                })
            })
            .map_err(|error| format!("query list_applied: {error}"))?;
        let mut applied = Vec::new();
        for row in rows {
            applied.push(row.map_err(|error| format!("read row: {error}"))?);
        }
        Ok(applied)
    }

    /// Verify applied migrations against the definition set (007 section 6).
    pub fn verify(&self) -> Result<(), String> {
        let applied = self.list_applied()?;
        crate::detect_corruption(&self.definitions, &applied)
    }

    fn apply_one(&self, migration: &Migration) -> Result<(), String> {
        self.connection
            .execute_batch("BEGIN IMMEDIATE")
            .map_err(|error| format!("begin: {error}"))?;
        let result = (|| -> Result<(), String> {
            self.connection
                .execute_batch(&migration.sql)
                .map_err(|error| format!("migration {}: {error}", migration.id))?;
            self.connection
                .execute(
                    "INSERT INTO schema_migrations (id, version, checksum, executed_at) VALUES (?, ?, ?, ?)",
                    params![
                        migration.id,
                        migration.version,
                        crate::checksum(&migration.sql),
                        chrono_millis()
                    ],
                )
                .map_err(|error| format!("record {}: {error}", migration.id))?;
            Ok(())
        })();
        match result {
            Ok(()) => self
                .connection
                .execute_batch("COMMIT")
                .map_err(|error| format!("commit: {error}")),
            Err(error) => {
                // Rollback is best-effort; the original error matters more.
                let _ = self.connection.execute_batch("ROLLBACK");
                Err(error)
            }
        }
    }

    fn tracking_table_exists(&self) -> Result<bool, String> {
        self.connection
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'",
                [],
                |row| row.get::<_, i64>(0),
            )
            .map(|count| count > 0)
            .map_err(|error| format!("probe schema_migrations: {error}"))
    }
}

/// Current time in Unix epoch milliseconds without external crates.
fn chrono_millis() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_millis() as i64)
        .unwrap_or_default()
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

    #[test]
    fn applies_migrations_and_records_checkums() {
        let connection = Connection::open_in_memory().expect("in-memory database");
        let mut runner = MigrationRunner::new(&connection, migrations());
        let applied = runner.apply_all().expect("migrations apply");
        assert_eq!(applied, vec!["0001_core", "0002_workspaces"]);
        assert!(runner.verify().is_ok());
        // Idempotent second run.
        assert!(runner.apply_all().expect("second run").is_empty());

        let applied = runner.list_applied().expect("records");
        assert_eq!(applied.len(), 2);
        assert_eq!(applied[0].checksum, crate::checksum("CREATE TABLE users (id TEXT PRIMARY KEY);"));
    }

    #[test]
    fn stepwise_application() {
        let connection = Connection::open_in_memory().expect("in-memory database");
        let mut runner = MigrationRunner::new(&connection, migrations());
        let applied = runner.apply_steps(1).expect("first step");
        assert_eq!(applied, vec!["0001_core"]);
        let rest = runner.apply_all().expect("rest");
        assert_eq!(rest, vec!["0002_workspaces"]);
    }

    #[test]
    fn detects_tampered_history() {
        let connection = Connection::open_in_memory().expect("in-memory database");
        let mut runner = MigrationRunner::new(&connection, migrations());
        runner.apply_all().expect("migrations apply");
        connection
            .execute("UPDATE schema_migrations SET checksum = 'deadbeef'", [])
            .expect("tamper");
        assert!(runner.verify().is_err());
    }
}
