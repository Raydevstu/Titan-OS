/**
 * Identifier helpers for persisted TitanOS entities (004-Database-Spec
 * section 5): primary keys are UUID v7 (RFC 9562) - time-ordered, so rows
 * cluster by creation time in B-tree indexes.
 */

/**
 * Generate a UUID v7: 48-bit Unix-millisecond timestamp, version 7,
 * variant 10, 74 random bits. Monotonic within a millisecond because
 * rand_a is fully random (no monotonic counter guarantee is needed for
 * local-first single-writer use).
 */
export function uuidv7(timestamp: number = Date.now()): string {
  if (!Number.isFinite(timestamp) || timestamp < 0 || timestamp > 2 ** 48 - 1) {
    throw new Error('uuidv7 timestamp must fit in 48 bits');
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  // Bytes 0-5: 48-bit big-endian timestamp.
  bytes[0] = Math.floor(timestamp / 2 ** 40) & 0xff;
  bytes[1] = Math.floor(timestamp / 2 ** 32) & 0xff;
  bytes[2] = Math.floor(timestamp / 2 ** 24) & 0xff;
  bytes[3] = Math.floor(timestamp / 2 ** 16) & 0xff;
  bytes[4] = Math.floor(timestamp / 2 ** 8) & 0xff;
  bytes[5] = timestamp & 0xff;
  // Byte 6: version 7 in the high nibble.
  bytes[6] = (bytes[6]! & 0x0f) | 0x70;
  // Byte 8: variant 10 in the top two bits.
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0'));
  return `${hex.slice(0, 4).join('')}-${hex.slice(4, 6).join('')}-${hex
    .slice(6, 8)
    .join('')}-${hex.slice(8, 10).join('')}-${hex.slice(10, 16).join('')}`;
}

/**
 * Prefixed identifier for shell-scoped entities (windows, tabs, panes,
 * workspaces, notes, dashboards): `<prefix>_<uuidv7>`.
 */
export function createTitanId(prefix: string): string {
  return `${prefix}_${uuidv7()}`;
}
