/**
 * BaseRepository - the generic data-access contract every repository
 * extends (007 section 19): findById / findAll / create / update /
 * delete, plus RESTORE for soft-deleted entities (007 section 31).
 *
 * Guarantees:
 *  - inputs are validated with Zod schemas before reaching SQL
 *    (007 section 36: the database never receives unvalidated payloads)
 *  - writes run inside transactions (007 section 29)
 *  - soft delete when the table carries deleted_at (004 section 9)
 *  - every mutation emits an audit record (007 section 32)
 *  - queries always select explicit columns (007 section 34: no SELECT *)
 */
import type { ZodType } from 'zod';
import type { DatabaseClient } from '../client';
import type { SqlRow, SqlValue } from '../provider/driver';
import type { AuditSink } from './audit';
import { normalizePagination, offsetClause, limitClause } from './pagination';
import type { Pagination, Page } from './pagination';

export interface BaseEntity {
  readonly id: string;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface RepositoryConfig<T extends BaseEntity> {
  /** Table name (snake_case). */
  readonly table: string;
  /** Explicit column list in canonical order. */
  readonly columns: readonly string[];
  /** Map a row to the entity (row values already normalized). */
  readonly mapRow: (row: SqlRow) => T;
  /** Map an entity to column values aligned with `columns`. */
  readonly mapEntity: (entity: T) => readonly SqlValue[];
  /** Zod schema validating entities written through this repository. */
  readonly schema: ZodType<T>;
  /** Audit entity label, e.g. 'note'. */
  readonly entityName: string;
  /** Set when the table carries a deleted_at column (soft delete). */
  readonly softDelete?: boolean;
}

export abstract class BaseRepository<T extends BaseEntity> {
  protected readonly table: string;

  constructor(
    protected readonly client: DatabaseClient,
    protected readonly audit: AuditSink,
    private readonly config: RepositoryConfig<T>,
  ) {
    this.table = config.table;
  }

  async findById(id: string): Promise<T | null> {
    const row = this.client.get(this.selectByIdSql(), [id]);
    if (!row) return null;
    return this.config.mapRow(row);
  }

  async findAll(pagination?: Partial<Pagination>): Promise<Page<T>> {
    const page = normalizePagination(pagination);
    const filter = this.config.softDelete ? 'WHERE deleted_at IS NULL' : '';
    const rows = this.client.all(
      `SELECT ${this.quotedColumns} FROM ${this.table} ${filter}
       ORDER BY created_at DESC LIMIT ? OFFSET ?`,
      [limitClause(page), offsetClause(page)],
    );
    const totalRow = this.client.get(
      `SELECT COUNT(*) AS total FROM ${this.table} ${filter}`,
    );
    return {
      items: rows.map((row) => this.config.mapRow(row)),
      page: page.page,
      pageSize: page.pageSize,
      total: Number(totalRow?.total ?? 0),
    };
  }

  async create(entity: T): Promise<T> {
    const validated = this.validate(entity);
    this.client.withTransaction([this.table], () => {
      const placeholders = this.config.columns.map(() => '?').join(', ');
      this.client.run(
        `INSERT INTO ${this.table} (${this.quotedColumns}) VALUES (${placeholders})`,
        this.config.mapEntity(validated),
      );
    });
    this.audit.record({
      entity: this.config.entityName,
      entityId: validated.id,
      action: 'CREATE',
      timestamp: Date.now(),
    });
    return validated;
  }

  async update(id: string, patch: Partial<T>): Promise<T | null> {
    const current = await this.findById(id);
    if (!current) return null;
    const next = this.validate({ ...current, ...patch, updatedAt: Date.now() });
    this.client.withTransaction([this.table], () => {
      const assignments = this.config.columns
        .filter((column) => column !== 'id')
        .map((column) => `${column} = ?`);
      this.client.run(
        `UPDATE ${this.table} SET ${assignments.join(', ')} WHERE id = ?`,
        [...this.config.mapEntity(next).slice(1), id],
      );
    });
    this.audit.record({
      entity: this.config.entityName,
      entityId: id,
      action: 'UPDATE',
      timestamp: Date.now(),
    });
    return next;
  }

  async delete(id: string): Promise<void> {
    const current = await this.findById(id);
    if (!current) return;
    if (this.config.softDelete) {
      this.client.withTransaction([this.table], () => {
        this.client.run(
          `UPDATE ${this.table} SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL`,
          [Date.now(), id],
        );
      });
    } else {
      this.client.withTransaction([this.table], () => {
        this.client.run(`DELETE FROM ${this.table} WHERE id = ?`, [id]);
      });
    }
    this.audit.record({
      entity: this.config.entityName,
      entityId: id,
      action: 'DELETE',
      timestamp: Date.now(),
    });
  }

  async restore(id: string): Promise<T | null> {
    if (!this.config.softDelete) {
      throw new Error(`${this.table} does not support soft delete / restore`);
    }
    this.client.withTransaction([this.table], () => {
      this.client.run(
        `UPDATE ${this.table} SET deleted_at = NULL, updated_at = ? WHERE id = ?`,
        [Date.now(), id],
      );
    });
    const restored = await this.findById(id);
    if (restored) {
      this.audit.record({
        entity: this.config.entityName,
        entityId: id,
        action: 'RESTORE',
        timestamp: Date.now(),
      });
    }
    return restored;
  }

  protected get quotedColumns(): string {
    return this.config.columns.join(', ');
  }

  protected selectSql(): string {
    return `SELECT ${this.quotedColumns} FROM ${this.table}`;
  }

  private selectByIdSql(): string {
    const filter = this.config.softDelete
      ? `WHERE id = ? AND deleted_at IS NULL`
      : `WHERE id = ?`;
    return `SELECT ${this.quotedColumns} FROM ${this.table} ${filter}`;
  }

  private validate(entity: T): T {
    const result = this.config.schema.safeParse(entity);
    if (!result.success) {
      const issues = result.error.issues
        .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
        .join('; ');
      throw new Error(`${this.table} validation failed - ${issues}`);
    }
    return result.data as T;
  }
}
