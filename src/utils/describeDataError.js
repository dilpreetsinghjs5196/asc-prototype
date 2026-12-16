/**
 * Turn a Supabase/PostgREST/fetch error into a readable diagnostic string so console logs
 * show the real failure (code, HTTP status, message) instead of "[object Object]".
 * Contains no row data; PostgREST error messages do not echo record values.
 */
export function describeDataError(err) {
  if (err === null || err === undefined) return 'Unknown error';
  if (typeof err === 'string') return err;
  const parts = [];
  if (err.status !== undefined) parts.push(`HTTP ${err.status}`);
  if (err.code) parts.push(`code=${err.code}`);
  const msg = err.message || err.error_description || err.error || err.details;
  if (msg) parts.push(String(msg));
  if (err.hint) parts.push(`hint=${err.hint}`);
  return parts.length ? parts.join(' | ') : String(err);
}

export default describeDataError;
