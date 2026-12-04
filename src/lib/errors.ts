/**
 * Message from anything thrown: Error instances, Supabase/Postgrest error
 * objects (plain objects with a `message`), or strings. Falls back when there
 * is nothing readable.
 */
export function errorMessage(e: unknown, fallback: string): string {
  if (typeof e === 'string' && e) return e;
  if (e && typeof e === 'object' && 'message' in e) {
    const m = (e as { message?: unknown }).message;
    if (typeof m === 'string' && m) return m;
  }
  return fallback;
}
