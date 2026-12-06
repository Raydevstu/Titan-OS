/**
 * Pagination contract (007 section 35): at most 100 records per request,
 * explicit page bounds, no unbounded queries (007 section 34).
 */

export interface Pagination {
  readonly page: number;
  readonly pageSize: number;
}

export interface Page<T> {
  readonly items: readonly T[];
  readonly page: number;
  readonly pageSize: number;
  readonly total: number;
}

/** Maximum records returned per request (007 section 35). */
export const MAX_PAGE_SIZE = 100;
export const DEFAULT_PAGE_SIZE = 50;

/** Coerce arbitrary input into a valid page request. */
export function normalizePagination(pagination?: Partial<Pagination>): Pagination {
  const page = Math.max(1, Math.floor(pagination?.page ?? 1));
  const requested = Math.floor(pagination?.pageSize ?? DEFAULT_PAGE_SIZE);
  const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, requested));
  return { page, pageSize };
}

/** LIMIT value for SQL. */
export function limitClause(pagination: Pagination): number {
  return pagination.pageSize;
}

/** OFFSET value for SQL. */
export function offsetClause(pagination: Pagination): number {
  return (pagination.page - 1) * pagination.pageSize;
}
