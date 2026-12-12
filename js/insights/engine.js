import { requireEntries, unfinished, watching, favorite, validDate } from '../validation.js';
import { languageLabel } from '../discovery.js';
import { counted } from '../counts.js';

const monthLabel = new Intl.DateTimeFormat('en', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const ranked = (a, b) => b.count - a.count || compare(a.key, b.key);
const mean = (rows) => (rows.length ? rows.reduce((n, e) => n + e.rating, 0) / rows.length : null);
const watchedDay = (e) =>
  validDate(e.cinemaJournal?.watchedOn, true) ? e.cinemaJournal.watchedOn : '';
function originalLanguage(entry) {
  const code = entry.metadata?.originalLanguage?.toLowerCase() || '';
  // Undetermined, multiple and nonlinguistic codes cannot establish language diversity.
  return ['und', 'mul', 'zxx'].includes(code) ? '' : code;
}
export function periodBounds(period) {
  if (period === 'all') return { from: '', to: '' };
  if (
    !/^\d{4}(-\d{2})?$/.test(period) ||
    !validDate(period.length === 4 ? period + '-01-01' : period + '-01', true)
  )
    throw new Error('Choose an available viewing period.');
  const from = period.length === 4 ? period + '-01-01' : period + '-01';
  if (period.length === 4) return { from, to: period + '-12-31' };
  const end = new Date(from + 'T00:00:00Z');
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  return { from, to: end.toISOString().slice(0, 10) };
}
export function periodLabel(period) {
  if (period === 'all') return 'All time';
  periodBounds(period);
  return period.length === 4 ? period : monthLabel.format(new Date(period + '-01T00:00:00Z'));
}
function groups(entries, keys) {
  const map = new Map();
  for (const entry of entries) {
    for (const [key, label] of keys(entry)) {
      const row = map.get(key) || { key, label, count: 0, sum: 0, movie: 0, tv: 0 };
      row.count++;
      row.sum += entry.rating ?? 0;
      row[entry.mediaType]++;
      if (label < row.label) row.label = label;
      map.set(key, row);
    }
  }
  return [...map.values()].map((r) => ({ ...r, average: r.sum / r.count })).sort(ranked);
}
function genreKeys(e) {
  const pairs = new Map();
  for (const g of e.metadata?.genres || []) {
    const key = String(g.id),
      label = g.name?.trim() || 'Genre ' + key;
    if (!pairs.has(key) || label < pairs.get(key)) pairs.set(key, label);
  }
  return [...pairs];
}
function profile(report) {
  const { total, genres, languages, decades, coverage, average, favorites } = report;
  let name = 'Opening chapter',
    line = 'A few more screenings will give your taste a clearer shape.';
  if (!total) {
    name = 'The unwritten reel';
    line = 'Your cinema story begins with a watched title.';
  } else if (total >= 10) {
    if (coverage.language / total >= 0.8 && languages.length >= 4) {
      name = 'World wanderer';
      line = 'Your collection travels through ' + languages.length + ' original languages.';
    } else if (
      coverage.release / total >= 0.8 &&
      decades.length >= 4 &&
      Number(decades[0]?.key) - Number(decades.at(-1)?.key) >= 40
    ) {
      name = 'Time traveler';
      line = 'Your screenings reach across ' + decades.length + ' release decades.';
    } else if (coverage.genre / total >= 0.8 && genres[0]?.count / coverage.genre >= 0.6) {
      name = genres[0].label.length <= 35 ? genres[0].label + ' devotee' : 'Genre devotee';
      line =
        genres[0].count +
        ' of ' +
        coverage.genre +
        ' titles with known genres include ' +
        genres[0].label +
        '.';
    } else {
      name = 'Personal curator';
      line =
        'A collection shaped by ' +
        total +
        ' individual ratings and ' +
        counted(favorites.length, 'chosen favorite') +
        '.';
    }
  }
  const confidence =
    total < 10 ? 'First impressions' : total < 30 ? 'Taking shape' : 'Established sample';
  const ratingHabit =
    total < 10
      ? 'Your scale is taking shape.'
      : average >= 8.5
        ? 'You tend toward the upper end of your rating scale.'
        : average <= 5.5
          ? 'You tend toward the lower half of your rating scale.'
          : 'Your average sits between the middle and upper end of the scale.';
  return { name, line, confidence, ratingHabit };
}
export function analyze(entries, period = 'all', media = 'all') {
  requireEntries(entries);
  if (!['all', 'movie', 'tv'].includes(media)) throw new Error('Choose movies, TV series or both.');
  const bounds = periodBounds(period);
  const scoped = entries.filter((e) => media === 'all' || e.mediaType === media);
  const allWatched = scoped.filter((e) => !unfinished(e));
  const dated = allWatched.filter((e) => watchedDay(e));
  const selected = allWatched.filter(
    (e) => !bounds.from || (watchedDay(e) >= bounds.from && watchedDay(e) <= bounds.to)
  );
  const dates = [...new Set(dated.map(watchedDay))].sort(compare);
  const periods = [...new Set(dates.flatMap((d) => [d.slice(0, 4), d.slice(0, 7)]))].sort((a, b) =>
    compare(b, a)
  );
  const genres = groups(selected, genreKeys);
  const languages = groups(selected, (e) => {
    const code = originalLanguage(e);
    return code ? [[code, languageLabel(code)]] : [];
  });
  const decades = groups(selected, (e) =>
    e.metadata?.releaseDate
      ? [
          [
            String(Math.floor(Number(e.metadata.releaseDate.slice(0, 4)) / 10) * 10),
            String(Math.floor(Number(e.metadata.releaseDate.slice(0, 4)) / 10) * 10) + 's',
          ],
        ]
      : []
  ).sort((a, b) => Number(b.key) - Number(a.key));
  const ratings = Array.from({ length: 19 }, (_, i) => ({
    key: String(1 + i / 2),
    rating: 1 + i / 2,
    count: 0,
  }));
  for (const e of selected) ratings[(e.rating - 1) * 2].count++;
  const activity = groups(
    selected.filter((e) => watchedDay(e)),
    (e) => [[watchedDay(e).slice(0, 7), periodLabel(watchedDay(e).slice(0, 7))]]
  ).sort((a, b) => compare(a.key, b.key));
  const watchlist = scoped.filter(unfinished);
  const favorites = selected
    .filter(favorite)
    .sort((a, b) => compare(a.title, b.title) || compare(a.id, b.id));
  const highest = [...selected]
    .sort((a, b) => b.rating - a.rating || compare(a.title, b.title) || compare(a.id, b.id))
    .slice(0, 3);
  const result = {
    period,
    label: periodLabel(period),
    media,
    bounds,
    periods,
    total: selected.length,
    movie: selected.filter((e) => e.mediaType === 'movie').length,
    tv: selected.filter((e) => e.mediaType === 'tv').length,
    average: mean(selected),
    ratings,
    genres,
    languages,
    decades,
    activity,
    favorites,
    highest,
    highestGenres: genres
      .filter((g) => g.count >= 3)
      .sort((a, b) => b.average - a.average || ranked(a, b)),
    coverage: {
      total: allWatched.length,
      dated: dated.length,
      unknownDate: allWatched.length - dated.length,
      genre: selected.filter((e) => genreKeys(e).length).length,
      release: selected.filter((e) => e.metadata?.releaseDate).length,
      language: selected.filter(originalLanguage).length,
    },
    watchlist: {
      total: watchlist.length,
      watching: watchlist.filter(watching).length,
      movie: watchlist.filter((e) => e.mediaType === 'movie').length,
      tv: watchlist.filter((e) => e.mediaType === 'tv').length,
      genres: groups(watchlist, genreKeys).map(({ average, sum, ...g }) => g),
    },
  };
  result.dna = profile(result);
  return result;
}
export function stories(r) {
  const chapters = [
    {
      key: 'opening',
      eyebrow: r.label,
      title: r.total ? 'Every frame left a trace.' : 'An opening still to come.',
      body: r.total
        ? 'A personal screening of your saved cinema life.'
        : 'Save a watched title to begin your recap.',
    },
  ];
  if (r.total) {
    chapters.push({
      key: 'journey',
      eyebrow: 'Your viewing journey',
      title: String(r.total),
      body:
        counted(r.movie, 'movie') +
        '. ' +
        r.tv +
        ' TV series. ' +
        (r.period === 'all'
          ? 'Every watched title in this archive.'
          : 'Titles with a recorded viewing date in ' + r.label + '.'),
    });
    if (r.genres.length)
      chapters.push({
        key: 'genres',
        eyebrow: 'The worlds you return to',
        title: r.genres[0].label,
        body:
          counted(r.genres[0].count, 'watched title includes', 'watched titles include') +
          ' this genre. Multi-genre titles appear in each of their genres.',
      });
    if (r.languages.length)
      chapters.push({
        key: 'languages',
        eyebrow: 'Across original languages',
        title: String(r.languages.length),
        body: r.languages
          .slice(0, 4)
          .map((g) => g.label + ' · ' + g.count)
          .join(' / '),
      });
    chapters.push({
      key: 'ratings',
      eyebrow: 'Your personal scale',
      title: r.average.toFixed(1) + ' / 10',
      body: r.dna.ratingHabit + ' ' + counted(r.total, 'personal rating') + '.',
    });
    if (r.favorites.length)
      chapters.push({
        key: 'favorites',
        eyebrow: 'The ones you chose to keep close',
        title: 'Your Hall of Fame.',
        body: counted(r.favorites.length, 'explicitly chosen favorite') + ' in this selection.',
      });
    else
      chapters.push({
        key: 'highlights',
        eyebrow: 'A high note',
        title: r.highest[0].title,
        body:
          'One of your highest-rated titles in this selection. ' +
          r.highest[0].rating.toFixed(1) +
          ' / 10.',
      });
    chapters.push({ key: 'dna', eyebrow: 'Your Cinema DNA', title: r.dna.name, body: r.dna.line });
  }
  chapters.push({
    key: 'final',
    eyebrow: 'AFTERCREDITS',
    title: 'Until the next frame.',
    body: r.total
      ? 'Keep a little of your cinema life. Your downloadable card contains aggregate facts.'
      : 'Your next screening is waiting.',
  });
  return chapters;
}
// The image renderer receives a whitelist. No record, note, ID or account reaches it.
export function shareSummary(r) {
  return {
    period: r.label,
    media: r.media,
    total: r.total,
    movie: r.movie,
    tv: r.tv,
    average: r.average,
    identity: r.dna.name,
    confidence: r.dna.confidence,
    favorites: r.favorites.length,
    languages: r.languages.length,
    dated: r.coverage.dated,
    archiveTotal: r.coverage.total,
  };
}
