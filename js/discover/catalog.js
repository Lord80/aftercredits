import { request, validatedItem } from '../catalog.js';
// Public candidates only, bounded and memory-only. No account signals in cache keys.
const cache = new Map();
export function clearCatalogCache() {
  cache.clear();
}
export async function discover(params, signal) {
  const key = new URLSearchParams(Object.entries(params).sort()).toString();
  const prior = cache.get(key);
  if (prior && Date.now() - prior.at < 300000) return prior.value;
  const raw = await request('/discover', params, signal);
  if (
    !Array.isArray(raw.results) ||
    raw.results.length > 20 ||
    !Number.isInteger(raw.pages) ||
    raw.pages < 1 ||
    raw.pages > 5 ||
    raw.page !== Number(params.page || 1)
  )
    throw Error('The catalog returned an unreadable selection.');
  const results = [];
  for (const item of raw.results) {
    try {
      const checked = validatedItem(item, params.type),
        q = item.quality;
      results.push({
        ...checked,
        quality: {
          average:
            Number.isFinite(q?.average) && q.average >= 0 && q.average <= 10 ? q.average : null,
          votes: Number.isSafeInteger(q?.votes) && q.votes >= 0 ? q.votes : 0,
        },
      });
    } catch {
      /* One malformed catalog hit must never become a saved entry. */
    }
  }
  if (raw.results.length && !results.length) throw Error('The catalog returned unreadable titles.');
  const value = { results, page: raw.page, pages: raw.pages };
  if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
  if (cache.size >= 20) cache.delete(cache.keys().next().value);
  cache.set(key, { at: Date.now(), value });
  return value;
}
