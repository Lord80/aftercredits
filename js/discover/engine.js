import { analyze } from '../insights/engine.js';
import { favorite } from '../validation.js';
import { genres, languages, periods } from '../../worker/options.mjs';
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
export const catalogKey = (item) => item.mediaType + ':' + item.tmdbId;
const decade = (e) =>
  e.metadata?.releaseDate
    ? String(Math.floor(Number(e.metadata.releaseDate.slice(0, 4)) / 10) * 10)
    : '';
const genreIds = (e) => [...new Set((e.metadata?.genres || []).map((g) => String(g.id)))];
const clamp = (v, low, high) => Math.min(high, Math.max(low, v));
function interests(rows, favored, keys, known) {
  return rows
    .map((row) => {
      const favorites = favored.filter((e) => keys(e).includes(row.key)).length;
      const confidence = row.count / (row.count + 3);
      const affinity =
        confidence *
        Math.max(
          0.7 * clamp((row.average - 6) / 4, -1, 1) + (0.3 * favorites) / row.count,
          favorites ? (0.25 * favorites) / row.count : -1
        ) *
        Math.sqrt(row.count / Math.max(known, 1));
      return { ...row, favorites, affinity, supported: row.count >= 3 || favorites >= 2 };
    })
    .sort((a, b) => b.affinity - a.affinity || compare(a.key, b.key));
}
export function taste(entries, type = 'movie') {
  const report = analyze(entries, 'all', type);
  const favored = report.favorites.filter(favorite);
  const model = {
    type,
    count: report.total,
    genres: interests(report.genres, favored, genreIds, report.coverage.genre),
    languages: interests(
      report.languages,
      favored,
      (e) => [e.metadata?.originalLanguage?.toLowerCase()],
      report.coverage.language
    ),
    eras: interests(report.decades, favored, (e) => [decade(e)], report.coverage.release),
  };
  model.ready =
    report.total >= 5 &&
    [model.genres, model.languages, model.eras].some((rows) =>
      rows.some((g) => g.supported && g.affinity > 0)
    );
  return model;
}
export function retrievalPlan(model) {
  const plan = [{}];
  if (!model.ready) return plan;
  const strong = (rows) => rows.filter((g) => g.supported && g.affinity > 0);
  const ids = strong(model.genres)
    .filter((g) => genres[model.type].some(([id]) => String(id) === g.key))
    .slice(0, 2)
    .map((g) => g.key)
    .sort();
  if (ids.length) plan.push({ genre: ids.join(',') });
  const language = strong(model.languages).find((g) => languages.some(([id]) => id === g.key));
  if (language) plan.push({ language: language.key });
  const era = strong(model.eras).find((g) => periods.includes(g.key));
  if (era) plan.push({ period: era.key });
  return plan;
}
function catalogReason(item) {
  const q = item.quality;
  return q?.votes > 0 && Number.isFinite(q.average)
    ? 'TMDB viewers rate this ' +
        q.average.toFixed(1) +
        '/10 across ' +
        q.votes.toLocaleString('en') +
        ' votes.'
    : 'A wider-catalog selection. Audience ratings are unavailable.';
}
function signals(item, model) {
  const ids = genreIds(item),
    language = item.metadata?.originalLanguage?.toLowerCase(),
    era = decade(item);
  const gs = model.genres.filter((g) => ids.includes(g.key)),
    l = model.languages.find((g) => g.key === language),
    d = model.eras.find((g) => g.key === era);
  const evidence = [
    ...gs.map((g) => ({
      ...g,
      kind: 'genre',
      contribution: (0.48 * g.affinity) / Math.max(ids.length, 1),
    })),
    ...(l ? [{ ...l, kind: 'language', contribution: 0.22 * l.affinity }] : []),
    ...(d ? [{ ...d, kind: 'era', contribution: 0.14 * d.affinity }] : []),
  ];
  return {
    value: evidence.reduce((sum, g) => sum + g.contribution, 0),
    evidence: evidence
      .filter((g) => g.supported && g.contribution > 0)
      .sort((a, b) => b.contribution - a.contribution || compare(a.key, b.key)),
  };
}
function reason(item, model, signal) {
  const g = model.ready && signal.evidence[0];
  if (!g)
    return {
      text: (model.ready ? 'From the wider catalog. ' : '') + catalogReason(item),
      personal: false,
    };
  const subject = g.kind === 'language' ? g.label + '-language' : g.label;
  return {
    text:
      g.favorites >= 2 || (g.favorites > 0 && g.average < 6)
        ? 'You chose ' +
          g.favorites +
          ' ' +
          subject +
          (g.favorites === 1 ? ' title' : ' titles') +
          ' for your Hall of Fame.'
        : 'Your ' + g.count + ' ' + subject + ' titles average ' + g.average.toFixed(1) + '/10.',
    personal: true,
  };
}
function overlap(a, b) {
  const ga = genreIds(a),
    gb = genreIds(b),
    shared = ga.filter((x) => gb.includes(x)).length;
  return shared / Math.max(new Set([...ga, ...gb]).size, 1);
}
export function rank(candidates, entries, model, { personal = true, limit = 6 } = {}) {
  const owned = new Set(entries.filter((e) => Number.isSafeInteger(e.tmdbId)).map(catalogKey));
  const unique = new Map();
  const ordered = [...candidates].sort(
    (a, b) =>
      a.tmdbId - b.tmdbId ||
      (b.quality?.votes || 0) - (a.quality?.votes || 0) ||
      compare(JSON.stringify(a), JSON.stringify(b))
  );
  for (const item of ordered)
    if (
      item.mediaType === model.type &&
      !owned.has(catalogKey(item)) &&
      !unique.has(catalogKey(item))
    )
      unique.set(catalogKey(item), item);
  const effective = personal ? model : { ...model, ready: false };
  const pool = [...unique.values()].map((item) => {
    const signal = effective.ready ? signals(item, effective) : { value: 0, evidence: [] },
      q = item.quality;
    const votes = Number.isSafeInteger(q?.votes) && q.votes > 0 ? q.votes : 0;
    const average = Number.isFinite(q?.average) ? clamp(q.average, 0, 10) : 6.5;
    const quality = (votes * average + 100 * 6.5) / (votes + 100) / 10;
    const m = item.metadata || {};
    const confidence =
      [genreIds(item).length, m.releaseDate, m.originalLanguage, m.posterPath, m.overview].filter(
        Boolean
      ).length / 5;
    return {
      item,
      score: signal.value + 0.24 * quality + 0.06 * confidence,
      reason: reason(item, effective, signal),
    };
  });
  const chosen = [];
  while (pool.length && chosen.length < Math.min(limit, 12)) {
    const value = (row) =>
      row.score -
      (chosen.length
        ? 0.16 * Math.max(...chosen.map((c) => overlap(row.item, c.item))) +
          (0.04 *
            chosen.filter(
              (c) =>
                c.item.metadata?.originalLanguage &&
                c.item.metadata.originalLanguage === row.item.metadata?.originalLanguage
            ).length) /
            chosen.length +
          (0.025 *
            chosen.filter((c) => decade(c.item) && decade(c.item) === decade(row.item)).length) /
            chosen.length
        : 0);
    pool.sort((a, b) => value(b) - value(a) || a.item.tmdbId - b.item.tmdbId);
    // At most three selections carrying one genre while genuinely different alternatives remain.
    const overused = new Set();
    for (const row of chosen)
      for (const g of genreIds(row.item))
        if (chosen.filter((c) => genreIds(c.item).includes(g)).length >= 3) overused.add(g);
    const alternative = pool.findIndex((r) => !genreIds(r.item).some((g) => overused.has(g)));
    const at = alternative < 0 ? 0 : alternative;
    chosen.push(pool.splice(at, 1)[0]);
  }
  return chosen;
}
