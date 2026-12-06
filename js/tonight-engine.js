import { unfinished, watching, positiveFact, MAX_ENTRIES } from './validation.js';
import { taste, preferenceScore } from './discover/engine.js';

export const knownRuntime = (e) =>
  Number.isSafeInteger(e.tmdbId) && e.tmdbId > 0 && positiveFact(e.metadata?.runtime);
export function eligibleTonight(
  entries,
  { type = '', genre = '', runtime = '', continuing = true } = {}
) {
  const pool = entries.filter(
    (e) =>
      unfinished(e) &&
      (!type || e.mediaType === type) &&
      (!genre || e.metadata?.genres?.some((g) => String(g.id) === genre))
  );
  const cap = type === 'movie' && [90, 120, 150].includes(Number(runtime)) ? Number(runtime) : null;
  return {
    entries: pool.filter((e) => !cap || (knownRuntime(e) && e.metadata.runtime <= cap)),
    unknown: cap ? pool.filter((e) => !knownRuntime(e)).length : 0,
    cap,
    continuing: type === 'tv' && continuing,
  };
}
export function chooseTonight(entries, options = {}, seen = new Set(), random = Math.random) {
  const result = eligibleTonight(entries, options),
    eligible = result.entries;
  const ids = new Set(entries.filter(unfinished).map((e) => e.id));
  for (const id of seen) if (!ids.has(id)) seen.delete(id);
  let fresh = eligible.filter((e) => !seen.has(e.id));
  const restarted = !fresh.length && eligible.length > 0;
  if (restarted) {
    for (const e of eligible) seen.delete(e.id);
    fresh = eligible;
  }
  if (!fresh.length) return { ...result, item: null, reason: '' };
  const continuing = result.continuing && fresh.some(watching);
  if (continuing) fresh = fresh.filter(watching);
  const roll = () => Math.min(0.999999999, Math.max(0, random()));
  let item, reason;
  if (options.strategy !== 'surprise') {
    const models = new Map(
      [...new Set(fresh.map((e) => e.mediaType))].map((t) => [t, taste(entries, t)])
    );
    const scored = fresh
      .map((e) => ({ item: e, ...preferenceScore(e, models.get(e.mediaType)) }))
      .sort((a, b) => b.score - a.score || (a.item.id < b.item.id ? -1 : 1));
    if ([...models.values()].some((m) => m.ready)) {
      const top = scored.slice(0, 5),
        weights = top.map((r) => Math.exp((r.score - top[0].score) / 0.12));
      let n = roll() * weights.reduce((a, b) => a + b, 0);
      const chosen = top.find((r, i) => (n -= weights[i]) < 0) || top.at(-1);
      item = chosen.item;
      reason = chosen.reason.personal
        ? chosen.reason.text
        : 'A little variety from your watchlist.';
    } else reason = 'Your taste is still taking shape. A surprise from your watchlist.';
  }
  if (!item) {
    item = fresh[Math.floor(roll() * fresh.length)];
    reason ||=
      'A surprise from ' +
      fresh.length +
      ' eligible ' +
      (fresh.length === 1 ? 'title.' : 'titles.');
  }
  if (continuing)
    reason =
      'Continue a series you’re watching. ' +
      (options.strategy === 'surprise' ? 'Chosen at random from the eligible series.' : reason);
  seen.add(item.id);
  while (seen.size > MAX_ENTRIES) seen.delete(seen.values().next().value);
  return { ...result, item, reason, restarted };
}

export function explainTonight(item, entries, options) {
  if (!item) return '';
  const model = taste(entries, item.mediaType);
  const reason = preferenceScore(item, model).reason;
  const text =
    options.strategy === 'surprise'
      ? 'Chosen at random from your eligible watchlist.'
      : reason.personal
        ? reason.text
        : model.ready
          ? 'A little variety from your watchlist.'
          : 'Your taste is still taking shape. A surprise from your watchlist.';
  return watching(item) && options.continuing && options.type === 'tv'
    ? 'Continue a series you’re watching. ' + text
    : text;
}
