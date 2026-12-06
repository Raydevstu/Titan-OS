import type { EpochMs, TitanId } from './common';

/**
 * Persistence-layer entity contracts (004-Database-Spec section 6).
 * Primary keys are UUID v7 strings; timestamps are Unix epoch
 * milliseconds. Notes use soft delete (004 section 9).
 */

/** Note formats supported by the notepad app (004 section 6). */
export type NoteFormat = 'TXT' | 'MD' | 'JSON' | 'HTML' | 'YAML' | 'XML';

/** Sticky note colors (004 section 6). */
export type StickyColor = 'yellow' | 'blue' | 'green' | 'pink' | 'purple' | 'orange';

/** A persisted note row. */
export interface Note {
  readonly id: TitanId;
  readonly title: string;
  readonly content: string;
  readonly format: NoteFormat;
  readonly folderId: TitanId | null;
  readonly tags: readonly string[];
  readonly createdAt: EpochMs;
  readonly updatedAt: EpochMs;
  readonly deletedAt: EpochMs | null;
}

/** Immutable content snapshot in a note's version history. */
export interface NoteVersion {
  readonly id: TitanId;
  readonly noteId: TitanId;
  readonly version: number;
  readonly content: string;
  readonly createdAt: EpochMs;
}

/** A file attached to a note. */
export interface NoteAttachment {
  readonly id: TitanId;
  readonly noteId: TitanId;
  readonly fileName: string;
  readonly filePath: string;
  readonly fileSize: number;
  readonly createdAt: EpochMs;
}

/** A sticky note with desktop geometry. */
export interface StickyNote {
  readonly id: TitanId;
  readonly title: string;
  readonly content: string;
  readonly color: StickyColor;
  readonly positionX: number;
  readonly positionY: number;
  readonly width: number;
  readonly height: number;
  readonly pinned: boolean;
  readonly createdAt: EpochMs;
  readonly updatedAt: EpochMs;
}

/** A dashboard definition; layout is a JSON document (007 section 11). */
export interface Dashboard {
  readonly id: TitanId;
  readonly name: string;
  readonly description: string;
  /** Absent until a layout document is saved. */
  readonly layout?: unknown;
  readonly createdAt: EpochMs;
  readonly updatedAt: EpochMs;
}

/** A widget placed on a dashboard. */
export interface DashboardWidget {
  readonly id: TitanId;
  readonly dashboardId: TitanId;
  readonly widgetType: string;
  /** Absent until the widget configures itself. */
  readonly widgetConfig?: unknown;
  readonly position: { readonly x: number; readonly y: number };
  readonly size: { readonly w: number; readonly h: number };
  readonly createdAt: EpochMs;
}

/** Create-a-note input (007 section 28 query-object style inputs). */
export interface CreateNoteInput {
  readonly id: TitanId;
  readonly title: string;
  readonly content: string;
  readonly format: NoteFormat;
  readonly folderId?: TitanId | null;
  readonly tags?: readonly string[];
}

/** Update-a-note patch. */
export type UpdateNoteInput = Partial<Omit<Note, 'id' | 'createdAt' | 'updatedAt'>>;

/** Note filter object (007 section 28). */
export interface NoteQuery {
  readonly format?: NoteFormat;
  readonly folderId?: TitanId | null;
  readonly deleted?: boolean;
}

/** Create-a-sticky-note input. */
export interface CreateStickyNoteInput {
  readonly id: TitanId;
  readonly title: string;
  readonly content?: string;
  readonly color?: StickyColor;
  readonly positionX?: number;
  readonly positionY?: number;
  readonly width?: number;
  readonly height?: number;
  readonly pinned?: boolean;
}

/** Update-a-sticky-note patch. */
export type UpdateStickyNoteInput = Partial<Omit<StickyNote, 'id' | 'createdAt' | 'updatedAt'>>;

/** Sticky note filter object (007 section 28). */
export interface StickyNoteQuery {
  readonly color?: StickyColor;
  readonly pinned?: boolean;
}

/** Create-a-dashboard input. */
export interface CreateDashboardInput {
  readonly id: TitanId;
  readonly name: string;
  readonly description?: string;
  readonly layout?: unknown;
}

/** Update-a-dashboard patch. */
export type UpdateDashboardInput = Partial<Omit<Dashboard, 'id' | 'createdAt' | 'updatedAt'>>;

/** Create-a-widget input. */
export interface CreateWidgetInput {
  readonly id: TitanId;
  readonly dashboardId: TitanId;
  readonly widgetType: string;
  readonly widgetConfig?: unknown;
  readonly position?: { readonly x: number; readonly y: number };
  readonly size?: { readonly w: number; readonly h: number };
}

/** Update-a-widget patch. */
export type UpdateWidgetInput = Partial<Omit<DashboardWidget, 'id' | 'createdAt'>>;

/** DATABASE_HEALTH event payload (Phase 3 status-bar visibility). */
export interface DatabaseHealthPayload {
  readonly status: 'healthy' | 'degraded' | 'unhealthy';
  readonly database: string;
  readonly tookMs: number;
  readonly migrations: string | null;
  readonly encrypted: boolean;
  readonly checks: readonly { readonly name: string; readonly status: string }[];
}

/** Single-user account row (004 section 6). */
export interface UserRecord {
  readonly id: TitanId;
  readonly username: string;
  readonly email: string;
  readonly displayName: string;
  readonly avatar: string | null;
  readonly createdAt: EpochMs;
  readonly updatedAt: EpochMs;
}

/** A settings row (004 section 6). */
export interface SettingRecord {
  readonly key: string;
  readonly value: string | null;
  readonly category: string;
  readonly updatedAt: EpochMs;
}
