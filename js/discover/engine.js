import { analyze } from '../insights/engine.js';
import { favorite, watched } from '../validation.js';
import { languageLabel } from '../discovery.js';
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
      const supported = row.count >= 3 || favorites >= 2;
      return {
        ...row,
        favorites,
        affinity: supported && (affinity >= 0 || row.average <= 4) ? affinity : 0,
        supported,
      };
    })
    .sort((a, b) => b.affinity - a.affinity || compare(a.key, b.key));
}
export function taste(entries, type = 'movie') {
  const report = analyze(entries, 'all', type);
  const favored = report.favorites.filter(favorite);
  const model = {
    type,
    count: report.total,
    anchors: entries
      .filter((e) => e.mediaType === type && watched(e) && (favorite(e) || e.rating >= 8))
      .sort(
        (a, b) =>
          Number(favorite(b)) - Number(favorite(a)) || b.rating - a.rating || compare(a.id, b.id)
      )
      .slice(0, 24)
      .map((e) => ({
        id: e.id,
        title: e.title,
        rating: e.rating,
        favorite: favorite(e),
        metadata: e.metadata,
      })),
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
      rows.some((g) => g.supported && g.affinity !== 0)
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
      contribution: (0.32 * g.affinity) / Math.max(ids.length, 1),
    })),
    ...(l ? [{ ...l, kind: 'language', contribution: 0.18 * l.affinity }] : []),
    ...(d ? [{ ...d, kind: 'era', contribution: 0.12 * d.affinity }] : []),
  ];
  const similar = titleSimilarity(item, model);
  if (similar)
    evidence.push({
      kind: 'title',
      key: similar.anchor.id,
      contribution: 0.3 * similar.value,
      supported: true,
      ...similar,
    });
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
  if (g.kind === 'title') return { text: g.text, personal: true };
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
export function overlap(a, b) {
  const ga = genreIds(a),
    gb = genreIds(b),
    shared = ga.filter((x) => gb.includes(x)).length;
  return shared / Math.max(new Set([...ga, ...gb]).size, 1);
}
export function rank(
  candidates,
  entries,
  model,
  { personal = true, limit = 6, excluded = new Set() } = {}
) {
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
      !excluded.has(catalogKey(item)) &&
      !unique.has(catalogKey(item))
    )
      unique.set(catalogKey(item), item);
  const effective = personal ? model : { ...model, ready: false };
  const pool = [...unique.values()].map((item) => {
    return { item, ...preferenceScore(item, effective) };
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

// Similarity is restricted to shared catalog categories, never plot semantics.
export function titleSimilarity(item, model) {
  const ids = genreIds(item),
    language = item.metadata?.originalLanguage?.toLowerCase(),
    era = decade(item);
  let best = null;
  for (const anchor of model.anchors || []) {
    const shared = (anchor.metadata?.genres || []).filter((g) => ids.includes(String(g.id)));
    const names = [
      ...new Set(
        shared
          .map((g) => g.name || genres[model.type].find(([id]) => id === g.id)?.[1])
          .filter(Boolean)
      ),
    ];
    const sameLanguage =
      language &&
      !['und', 'mul', 'zxx'].includes(language) &&
      language === anchor.metadata?.originalLanguage?.toLowerCase();
    const sameEra = era && era === decade(anchor);
    if (!names.length || (names.length < 2 && !sameLanguage && !sameEra)) continue;
    const value =
      (0.6 * overlap(item, anchor) + 0.22 * Number(!!sameLanguage) + 0.18 * Number(!!sameEra)) *
      (anchor.favorite ? 1 : 0.7 + (anchor.rating - 8) * 0.1);
    const facts =
      names.slice(0, 2).join(' / ') +
      (sameLanguage
        ? ' and ' + languageLabel(language) + ' language'
        : sameEra
          ? ' and a ' + era + 's release'
          : '');
    const text =
      'Shares ' +
      facts +
      ' with ' +
      (anchor.favorite ? 'your favorite “' : '“') +
      ([...anchor.title].length > 80
        ? [...anchor.title].slice(0, 79).join('') + '…'
        : anchor.title) +
      '”' +
      (anchor.favorite ? '.' : ', which you rated ' + anchor.rating.toFixed(1) + '/10.');
    if (!best || value > best.value) best = { anchor, value, text };
  }
  return best;
}
export function preferenceScore(item, model) {
  const signal = model.ready ? signals(item, model) : { value: 0, evidence: [] };
  const q = item.quality;
  const votes = Number.isSafeInteger(q?.votes) && q.votes > 0 ? q.votes : 0;
  const average = Number.isFinite(q?.average) ? clamp(q.average, 0, 10) : 6.5;
  const quality = (votes * average + 100 * 6.5) / (votes + 100) / 10;
  const m = item.metadata || {};
  const confidence =
    [genreIds(item).length, m.releaseDate, m.originalLanguage, m.posterPath, m.overview].filter(
      Boolean
    ).length / 5;
  return {
    score: signal.value + 0.2 * quality + 0.05 * confidence,
    reason: reason(item, model, signal),
  };
}
