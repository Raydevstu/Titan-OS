/**
 * StickyNoteRepository - sticky_notes CRUD with desktop geometry
 * (004 section 6; 007 section 28 query object). Sticky notes are
 * hard-deleted: their column set carries no deleted_at.
 */
import type {
  CreateStickyNoteInput,
  StickyColor,
  StickyNote,
  StickyNoteQuery,
  UpdateStickyNoteInput,
} from '@titan/types';
import {
  createStickyNoteInputSchema,
  stickyNoteSchema,
  updateStickyNoteInputSchema,
} from '@titan/validation';
import type { DatabaseClient } from '../client';
import type { AuditSink } from './audit';
import { BaseRepository } from './base_repository';
import type { SqlRow } from '../provider/driver';
import type { Pagination, Page } from './pagination';
import { limitClause, normalizePagination, offsetClause } from './pagination';
import { text, integer, flag } from './rows';

const STICKY_COLUMNS =
  'id, title, content, color, position_x, position_y, width, height, pinned, created_at, updated_at';

export class StickyNoteRepository extends BaseRepository<StickyNote> {
  constructor(client: DatabaseClient, audit: AuditSink) {
    super(client, audit, {
      table: 'sticky_notes',
      columns: ['id', 'title', 'content', 'color', 'position_x', 'position_y', 'width', 'height', 'pinned', 'created_at', 'updated_at'],
      entityName: 'sticky_note',
      softDelete: false,
      schema: stickyNoteSchema,
      mapRow: mapStickyRow,
      mapEntity: (sticky) => [
        sticky.id,
        sticky.title,
        sticky.content,
        sticky.color,
        Math.round(sticky.positionX),
        Math.round(sticky.positionY),
        Math.round(sticky.width),
        Math.round(sticky.height),
        sticky.pinned ? 1 : 0,
        sticky.createdAt,
        sticky.updatedAt,
      ],
    });
  }

  /** Create a sticky note with defaults from the schema. */
  async createStickyNote(input: CreateStickyNoteInput): Promise<StickyNote> {
    const payload = createStickyNoteInputSchema.parse(input);
    const now = Date.now();
    return this.create({
      id: payload.id,
      title: payload.title,
      content: payload.content ?? '',
      color: payload.color ?? 'yellow',
      positionX: payload.positionX ?? 24,
      positionY: payload.positionY ?? 24,
      width: payload.width ?? 220,
      height: payload.height ?? 220,
      pinned: payload.pinned ?? false,
      createdAt: now,
      updatedAt: now,
    });
  }

  /** Update any subset of fields (position, size, pin, color, text). */
  async updateStickyNote(id: string, patch: UpdateStickyNoteInput): Promise<StickyNote | null> {
    const payload = updateStickyNoteInputSchema.parse(patch);
    return this.update(id, payload);
  }

  /** Filter sticky notes by color / pinned state (007 section 28). */
  async findStickyNotes(
    query: StickyNoteQuery,
    pagination?: Partial<Pagination>,
  ): Promise<Page<StickyNote>> {
    const page = normalizePagination(pagination);
    const conditions: string[] = [];
    const params: (string | number)[] = [];
    if (query.color) {
      conditions.push('color = ?');
      params.push(query.color);
    }
    if (query.pinned !== undefined) {
      conditions.push('pinned = ?');
      params.push(query.pinned ? 1 : 0);
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = this.client.all(
      `SELECT ${STICKY_COLUMNS} FROM sticky_notes ${where}
       ORDER BY updated_at DESC LIMIT ? OFFSET ?`,
      [...params, limitClause(page), offsetClause(page)],
    );
    const total = this.client.get(
      `SELECT COUNT(*) AS total FROM sticky_notes ${where}`,
      params,
    );
    return {
      items: rows.map((row) => mapStickyRow(row)),
      page: page.page,
      pageSize: page.pageSize,
      total: Number(total?.total ?? 0),
    };
  }

  /** Pinned notes first, then most recently updated. */
  async listBoard(): Promise<StickyNote[]> {
    const rows = this.client.all(
      `SELECT ${STICKY_COLUMNS} FROM sticky_notes
       ORDER BY pinned DESC, updated_at DESC`,
    );
    return rows.map((row) => mapStickyRow(row));
  }
}

function mapStickyRow(row: SqlRow): StickyNote {
  return {
    id: text(row, 'id'),
    title: text(row, 'title'),
    content: text(row, 'content'),
    color: text(row, 'color') as StickyColor,
    positionX: integer(row, 'position_x'),
    positionY: integer(row, 'position_y'),
    width: integer(row, 'width'),
    height: integer(row, 'height'),
    pinned: flag(row, 'pinned'),
    createdAt: integer(row, 'created_at'),
    updatedAt: integer(row, 'updated_at'),
  };
}