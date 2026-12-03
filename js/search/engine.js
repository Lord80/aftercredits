import { indexCollection, runQuery, defaults } from '../discovery.js';
export { savedCatalog } from '../logging.js';
export const LOCAL_LIMIT = 12;
export function localMatches(entries, query, limit = LOCAL_LIMIT) {
  const groups = indexCollection(entries);
  const matches = runQuery([...groups.movie, ...groups.tv], {
    ...defaults(),
    query,
    sort: query.trim() ? 'relevance' : 'recent',
  });
  return { total: matches.length, entries: matches.slice(0, limit) };
}
// Public catalog data only. Never cache ownership, ratings or personal display titles.
export function catalogCache(now = Date.now) {
  const values = new Map();
  const key = (q) => q.normalize('NFKC').trim().toLowerCase();
  return {
    get(q) {
      const v = values.get(key(q));
      if (v && now() - v.time < 300000) return v.hits;
      values.delete(key(q));
    },
    put(q, hits) {
      const k = key(q);
      values.delete(k);
      if (values.size >= 12) values.delete(values.keys().next().value);
      values.set(k, { time: now(), hits });
    },
  };
}
