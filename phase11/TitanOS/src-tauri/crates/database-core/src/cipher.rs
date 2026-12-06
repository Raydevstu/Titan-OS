//! SQLCipher provider - encrypted-at-rest SQLite for the TitanOS desktop
//! runtime (004-Database-Spec sections 3 and 12, 007 section 39).
//!
//! File-level AES-256 encryption through SQLCipher (bundled-sqlcipher
//! rusqlite feature). The web runtime provides equivalent column-level
//! AES-256-GCM encryption through the TypeScript AesGcmCipher; this
//! module is the stronger, whole-database guarantee for desktop.
//!
//! Compile + test with a Rust toolchain:
//!   cargo test -p database-core

use rusqlite::Connection;

/// Where the encryption key comes from.
pub enum KeySource {
    /// An already-derived 32-byte raw key.
    Raw(Vec<u8>),
    /// A passphrase; SQLCipher stretches it with PBKDF2 internally.
    Passphrase(String),
}

/// Configuration for opening an encrypted database.
pub struct SqlCipherConfig {
    /// Database file path (":memory:" databases cannot be encrypted).
    pub file: String,
    /// Key material source.
    pub key: KeySource,
}

impl SqlCipherConfig {
    /// Open configuration for a file-backed, passphrase-encrypted database.
    pub fn with_passphrase(file: impl Into<String>, passphrase: impl Into<String>) -> Self {
        Self {
            file: file.into(),
            key: KeySource::Passphrase(passphrase.into()),
        }
    }

    /// Open configuration for a file-backed, raw-key-encrypted database.
    pub fn with_raw_key(file: impl Into<String>, key: Vec<u8>) -> Self {
        Self {
            file: file.into(),
            key: KeySource::Raw(key),
        }
    }
}

/// A SQLCipher-encrypted SQLite connection.
pub struct SqlCipherProvider {
    connection: Connection,
}

impl SqlCipherProvider {
    /// Open (creating if needed) an encrypted database and verify the
    /// key is correct by reading the cipher version (007 section 2).
    pub fn open(config: SqlCipherConfig) -> Result<Self, String> {
        let connection = Connection::open(&config.file)
            .map_err(|error| format!("open {}: {error}", config.file))?;
        Self::apply_key(&connection, &config.key)?;
        // Verify the key: reading cipher version forces SQLCipher to
        // decrypt the database header; a wrong key fails here.
        let version: String = connection
            .query_row("PRAGMA cipher_version", [], |row| row.get(0))
            .map_err(|error| format!("verify key (cipher_version): {error}"))?;
        connection
            .pragma_update(None, "journal_mode", "WAL")
            .map_err(|error| format!("set WAL: {error}"))?;
        connection
            .execute_batch("PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;")
            .map_err(|error| format!("apply pragmas: {error}"))?;
        Ok(Self { connection })
    }

    /// Change the encryption key of an open database.
    pub fn rekey(&self, new_key: &KeySource) -> Result<(), String> {
        let statement = match new_key {
            KeySource::Passphrase(passphrase) => format!("PRAGMA rekey = '{passphrase}'"),
            KeySource::Raw(key) => format!(
                "PRAGMA rekey = \"x'{}'\"",
                key.iter().map(|byte| format!("{byte:02x}")).collect::<String>()
            ),
        };
        self.connection
            .execute_batch(&statement)
            .map_err(|error| format!("rekey: {error}"))
    }

    /// Human-readable cipher version (health check surface).
    pub fn cipher_version(&self) -> Result<String, String> {
        self.connection
            .query_row("PRAGMA cipher_version", [], |row| row.get(0))
            .map_err(|error| format!("cipher_version: {error}"))
    }

    /// The underlying connection (migration runner, repositories).
    pub fn connection(&self) -> &Connection {
        &self.connection
    }

    fn apply_key(connection: &Connection, key: &KeySource) -> Result<(), String> {
        let statement = match key {
            KeySource::Passphrase(passphrase) => format!("PRAGMA key = '{passphrase}'"),
            KeySource::Raw(raw) => format!(
                "PRAGMA key = \"x'{}'\"",
                raw.iter().map(|byte| format!("{byte:02x}")).collect::<String>()
            ),
        };
        connection
            .execute_batch(&statement)
            .map_err(|error| format!("apply key: {error}"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_file(tag: &str) -> String {
        let id = std::process::id();
        format!("{}/titanos-cipher-{}-{}.db", std::env::temp_dir().display(), tag, id)
    }

    #[test]
    fn opens_and_verifies_an_encrypted_database() {
        let path = temp_file("open");
        let provider = SqlCipherProvider::open(SqlCipherConfig::with_passphrase(
            &path,
            "correct horse battery staple",
        ))
        .expect("encrypted database opens");
        provider
            .connection()
            .execute_batch("CREATE TABLE probe (id TEXT PRIMARY KEY);")
            .expect("schema applies");
        assert!(provider.cipher_version().is_ok());
        drop(provider);
        std::fs::remove_file(&path).ok();
    }

    #[test]
    fn wrong_key_fails_verification() {
        let path = temp_file("wrongkey");
        let provider = SqlCipherProvider::open(SqlCipherConfig::with_passphrase(
            &path,
            "the right key",
        ))
        .expect("encrypted database opens");
        provider
            .connection()
            .execute_batch("CREATE TABLE probe (id TEXT PRIMARY KEY); INSERT INTO probe (id) VALUES ('secret');")
            .expect("schema applies");
        drop(provider);

        let reopened = SqlCipherProvider::open(SqlCipherConfig::with_passphrase(
            &path,
            "the wrong key",
        ));
        assert!(reopened.is_err(), "a wrong key must not open the database");
        std::fs::remove_file(&path).ok();
    }

    #[test]
    fn raw_keys_round_trip() {
        let path = temp_file("rawkey");
        let provider = SqlCipherProvider::open(SqlCipherConfig::with_raw_key(
            &path,
            vec![7u8; 32],
        ))
        .expect("encrypted database opens");
        provider
            .connection()
            .execute_batch("CREATE TABLE probe (id TEXT PRIMARY KEY); INSERT INTO probe (id) VALUES ('v');")
            .expect("schema applies");
        drop(provider);

        let reopened = SqlCipherProvider::open(SqlCipherConfig::with_raw_key(
            &path,
            vec![7u8; 32],
        ))
        .expect("same raw key reopens");
        let value: String = reopened
            .connection()
            .query_row("SELECT id FROM probe", [], |row| row.get(0))
            .expect("data survived the round trip");
        assert_eq!(value, "v");
        std::fs::remove_file(&path).ok();
    }
}
