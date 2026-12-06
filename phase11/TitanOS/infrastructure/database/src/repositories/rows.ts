/**
 * Row access helpers - safe coercion of SqlRow values. SQLite returns
 * string | number | null | Uint8Array per column; these helpers apply
 * the domain coercion with explicit fallbacks for missing keys.
 */
import type { SqlRow } from '../provider/driver';

export function text(row: SqlRow, key: string, fallback = ''): string {
  const value = row[key];
  return value === null || value === undefined ? fallback : String(value);
}

export function textOrNull(row: SqlRow, key: string): string | null {
  const value = row[key];
  return value === null || value === undefined ? null : String(value);
}

export function integer(row: SqlRow, key: string, fallback = 0): number {
  const value = row[key];
  return value === null || value === undefined ? fallback : Number(value);
}

export function integerOrNull(row: SqlRow, key: string): number | null {
  const value = row[key];
  return value === null || value === undefined ? null : Number(value);
}

/** REAL column access with an explicit null pass-through. */
export function numberOrNull(row: SqlRow, key: string): number | null {
  const value = row[key];
  return value === null || value === undefined ? null : Number(value);
}

export function flag(row: SqlRow, key: string): boolean {
  return integer(row, key) === 1;
}

export function jsonOrNull(row: SqlRow, key: string): unknown {
  const value = row[key];
  if (value === null || value === undefined) return null;
  try {
    return JSON.parse(String(value)) as unknown;
  } catch {
    return null;
  }
}

export function stringArray(row: SqlRow, key: string): string[] {
  const parsed = jsonOrNull(row, key);
  if (!Array.isArray(parsed)) return [];
  return parsed.map((item) => String(item));
}
