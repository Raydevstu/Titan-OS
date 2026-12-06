/**
 * @titan/types - shared primitives used across every TitanOS layer.
 * Types only: this package must never contain runtime logic.
 */

/** Callback returned by subscribe-style APIs; call to unsubscribe. */
export type Unsubscribe = () => void;

/** Discriminated result used by services and IPC boundaries. */
export type Result<T, E = string> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

/** Unix epoch milliseconds - the TitanOS timestamp standard (004-Database-Spec). */
export type EpochMs = number;

/** Entity identifier standard (UUID v7 once the persistence layer lands in Phase 3). */
export type TitanId = string;

/** Runtime host currently executing the shell. */
export type RuntimeMode = 'web' | 'desktop';
