/**
 * Returns the data of a Supabase query result, or throws its error so rxjs error handlers see it.
 */
export function throwOnError<T>(result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) {
    throw result.error;
  }
  return result.data as T;
}

/**
 * PostgREST returns a many-to-one embed as an object, while the untyped client types it as an array.
 * Accepts either shape and returns the single related row, or null.
 */
export function firstOf<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) {
    return value[0] ?? null;
  }
  return value ?? null;
}

/**
 * Page `pageNumber` (0-based) of `pageSize` rows as an inclusive PostgREST range.
 */
export function pageRange(pageNumber: number, pageSize: number): { start: number; end: number } {
  const start = pageNumber * pageSize;
  return { start, end: start + pageSize - 1 };
}
