/** Persistence-layer error hierarchy (007 sections 5-6). */

/** Base class for all database layer failures. */
export class DatabaseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DatabaseError';
  }
}

/** Migration execution/ordering failure. */
export class MigrationError extends DatabaseError {
  constructor(message: string) {
    super(message);
    this.name = 'MigrationError';
  }
}

/** schema_migrations checksum mismatch or missing entry (tampering). */
export class MigrationCorruptionError extends DatabaseError {
  constructor(message: string) {
    super(message);
    this.name = 'MigrationCorruptionError';
  }
}

/** A stored value failed to decrypt with the configured key. */
export class DecryptionError extends DatabaseError {
  constructor(message: string) {
    super(message);
    this.name = 'DecryptionError';
  }
}
