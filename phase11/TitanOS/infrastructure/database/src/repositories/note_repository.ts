/**
 * NoteRepository - notes, versions, attachments and full-text search
 * (007 section 22: createNote, updateNote, deleteNote, searchNotes,
 * getVersions). Notes are soft-deleted (004 section 9) and excluded
 * from queries through deleted_at IS NULL.
 */
import type {
  CreateNoteInput,
  Note,
  NoteAttachment,
  NoteFormat,
  NoteQuery,
  NoteVersion,
  UpdateNoteInput,
} from '@titan/types';
import { createNoteInputSchema, noteAttachmentSchema, noteSchema, updateNoteInputSchema } from '@titan/validation';
import type { DatabaseClient } from '../client';
import type { AuditSink } from './audit';
import { BaseRepository } from './base_repository';
import type { SqlRow } from '../provider/driver';
import type { Pagination, Page } from './pagination';
import { limitClause, normalizePagination, offsetClause } from './pagination';
import { text, textOrNull, integer, integerOrNull, stringArray } from './rows';

const NOTE_COLUMNS =
  'id, title, content, format, folder_id, tags, created_at, updated_at, deleted_at';

/** Same columns, qualified for queries joining notes_fts. */
const NOTE_COLUMNS_QUALIFIED = NOTE_COLUMNS.split(', ')
  .map((column) => `n.${column}`)
  .join(', ');

export class NoteRepository extends BaseRepository<Note> {
  constructor(client: DatabaseClient, audit: AuditSink) {
    super(client, audit, {
      table: 'notes',
      columns: ['id', 'title', 'content', 'format', 'folder_id', 'tags', 'created_at', 'updated_at', 'deleted_at'],
      entityName: 'note',
      softDelete: true,
      schema: noteSchema,
      mapRow: mapNoteRow,
      mapEntity: (note) => [
        note.id,
        note.title,
        note.content,
        note.format,
        note.folderId,
        JSON.stringify(note.tags),
        note.createdAt,
        note.updatedAt,
        note.deletedAt,
      ],
    });
  }

  /**
   * Create a note. The initial content is snapshotted as version 1 in
   * note_versions (004 section 6: version history).
   */
  async createNote(input: CreateNoteInput): Promise<Note> {
    const payload = createNoteInputSchema.parse(input);
    const now = Date.now();
    const note: Note = {
      id: payload.id,
      title: payload.title,
      content: payload.content,
      format: payload.format,
      folderId: payload.folderId ?? null,
      tags: payload.tags ?? [],
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
    return this.client.withTransaction(['notes', 'note_versions'], () => {
      const created = this.create(note);
      this.client.run(
        `INSERT INTO note_versions (id, note_id, version, content, created_at) VALUES (?, ?, ?, ?, ?)`,
        [`${note.id}:v1`, note.id, 1, note.content, now],
      );
      this.audit.record({
        entity: 'note_version',
        entityId: `${note.id}:v1`,
        action: 'CREATE',
        timestamp: now,
      });
      return created;
    });
  }

  /** Update a note; content changes append a version snapshot. */
  async updateNote(id: string, patch: UpdateNoteInput): Promise<Note | null> {
    const payload = updateNoteInputSchema.parse(patch);
    const current = await this.findById(id);
    if (!current) return null;
    const newContent = payload.content;
    const contentChanged = newContent !== undefined && newContent !== current.content;
    const next = await this.update(id, payload);
    if (next && contentChanged && newContent !== undefined) {
      this.client.withTransaction(['note_versions'], () => {
        const latest = this.client.get(
          'SELECT MAX(version) AS version FROM note_versions WHERE note_id = ?',
          [id],
        );
        const version = Number(latest?.version ?? 0) + 1;
        this.client.run(
          `INSERT INTO note_versions (id, note_id, version, content, created_at) VALUES (?, ?, ?, ?, ?)`,
          [`${id}:v${String(version)}`, id, version, newContent, Date.now()],
        );
        this.audit.record({
          entity: 'note_version',
          entityId: `${id}:v${String(version)}`,
          action: 'CREATE',
          timestamp: Date.now(),
        });
      });
    }
    return next;
  }

  /** Soft-delete a note (004 section 9). */
  async deleteNote(id: string): Promise<void> {
    await this.delete(id);
  }

  /** Restore a soft-deleted note. */
  async restoreNote(id: string): Promise<Note | null> {
    return this.restore(id);
  }

  /** Version history of a note, oldest first. */
  async getVersions(noteId: string): Promise<NoteVersion[]> {
    const rows = this.client.all(
      `SELECT id, note_id, version, content, created_at
       FROM note_versions WHERE note_id = ? ORDER BY version ASC`,
      [noteId],
    );
    return rows.map((row) => ({
      id: String(row.id),
      noteId: String(row.note_id),
      version: Number(row.version),
      content: String(row.content),
      createdAt: Number(row.created_at),
    }));
  }

  /**
   * Full-text search over live notes (SQLite FTS5, 004 section 8).
   * The query is quoted so user input cannot break MATCH syntax.
   */
  async searchNotes(query: string, pagination?: Partial<Pagination>): Promise<Page<Note>> {
    const page = normalizePagination(pagination);
    const match = `"${query.replace(/"/g, '""')}"`;
    const rows = this.client.all(
      `SELECT ${NOTE_COLUMNS_QUALIFIED}
       FROM notes_fts f JOIN notes n ON n.rowid = f.rowid
       WHERE notes_fts MATCH ? AND n.deleted_at IS NULL
       ORDER BY rank LIMIT ? OFFSET ?`,
      [match, limitClause(page), offsetClause(page)],
    );
    const total = this.client.get(
      `SELECT COUNT(*) AS total
       FROM notes_fts f JOIN notes n ON n.rowid = f.rowid
       WHERE notes_fts MATCH ? AND n.deleted_at IS NULL`,
      [match],
    );
    return {
      items: rows.map((row) => mapNoteRow(row)),
      page: page.page,
      pageSize: page.pageSize,
      total: Number(total?.total ?? 0),
    };
  }

  /** Structured note filter (007 section 28 query object). */
  async findNotes(query: NoteQuery, pagination?: Partial<Pagination>): Promise<Page<Note>> {
    const page = normalizePagination(pagination);
    const conditions: string[] = [];
    const params: (string | number | null)[] = [];
    const includeDeleted = query.deleted === true;
    if (!includeDeleted) conditions.push('deleted_at IS NULL');
    if (query.format) {
      conditions.push('format = ?');
      params.push(query.format);
    }
    if (query.folderId !== undefined) {
      conditions.push('folder_id = ?');
      params.push(query.folderId);
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = this.client.all(
      `SELECT ${NOTE_COLUMNS} FROM notes ${where}
       ORDER BY updated_at DESC LIMIT ? OFFSET ?`,
      [...params, limitClause(page), offsetClause(page)],
    );
    const total = this.client.get(`SELECT COUNT(*) AS total FROM notes ${where}`, params);
    return {
      items: rows.map((row) => mapNoteRow(row)),
      page: page.page,
      pageSize: page.pageSize,
      total: Number(total?.total ?? 0),
    };
  }

  /** Attach a file to a note. */
  async addAttachment(attachment: NoteAttachment): Promise<NoteAttachment> {
    const validated = noteAttachmentSchema.parse(attachment);
    this.client.withTransaction(['note_attachments'], () => {
      this.client.run(
        `INSERT INTO note_attachments (id, note_id, file_name, file_path, file_size, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          validated.id,
          validated.noteId,
          validated.fileName,
          validated.filePath,
          validated.fileSize,
          validated.createdAt,
        ],
      );
    });
    this.audit.record({
      entity: 'note_attachment',
      entityId: validated.id,
      action: 'CREATE',
      timestamp: Date.now(),
    });
    return validated;
  }

  /** List attachments of a note. */
  async listAttachments(noteId: string): Promise<NoteAttachment[]> {
    const rows = this.client.all(
      `SELECT id, note_id, file_name, file_path, file_size, created_at
       FROM note_attachments WHERE note_id = ? ORDER BY created_at ASC`,
      [noteId],
    );
    return rows.map((row) => ({
      id: String(row.id),
      noteId: String(row.note_id),
      fileName: String(row.file_name),
      filePath: String(row.file_path),
      fileSize: Number(row.file_size),
      createdAt: Number(row.created_at),
    }));
  }

  /** Remove an attachment. */
  async removeAttachment(attachmentId: string): Promise<void> {
    this.client.withTransaction(['note_attachments'], () => {
      this.client.run('DELETE FROM note_attachments WHERE id = ?', [attachmentId]);
    });
    this.audit.record({
      entity: 'note_attachment',
      entityId: attachmentId,
      action: 'DELETE',
      timestamp: Date.now(),
    });
  }
}

function mapNoteRow(row: SqlRow): Note {
  return {
    id: text(row, 'id'),
    title: text(row, 'title'),
    content: text(row, 'content'),
    format: text(row, 'format') as NoteFormat,
    folderId: textOrNull(row, 'folder_id'),
    tags: stringArray(row, 'tags'),
    createdAt: integer(row, 'created_at'),
    updatedAt: integer(row, 'updated_at'),
    deletedAt: integerOrNull(row, 'deleted_at'),
  };
}