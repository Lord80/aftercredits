import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze, periodBounds, stories, shareSummary } from '../js/insights/engine.js';
import { defaults, indexCollection, runQuery } from '../js/discovery.js';
const film = (id, extra = {}) => ({
  id: String(id),
  title: '朝 ' + id,
  mediaType: 'movie',
  tmdbId: null,
  metadata: null,
  rating: 7.5,
  added: '2024-06-01',
  ...extra,
});
const meta = (genres = [18], extra = {}) => ({
  genres: genres.map((id) => ({ id, name: id === 18 ? 'Drama' : 'Adventure' })),
  releaseDate: '1999-12-31',
  originalLanguage: 'ja',
  ...extra,
});
const journal = (watchedOn, extra = {}) => ({
  version: 1,
  status: 'watched',
  ...(watchedOn ? { watchedOn } : {}),
  ...extra,
});
test('empty, small and planned archives never invent taste, ratings or history', () => {
  const empty = analyze([]);
  assert.equal(empty.average, null);
  assert.equal(empty.dna.name, 'The unwritten reel');
  assert.deepEqual(
    stories(empty).map((c) => c.key),
    ['opening', 'final']
  );
  const r = analyze([
    film(1),
    film(2, { mediaType: 'tv', rating: null, cinemaJournal: { version: 1, status: 'planned' } }),
  ]);
  assert.equal(r.total, 1);
  assert.equal(r.tv, 0);
  assert.equal(r.average, 7.5);
  assert.equal(r.coverage.unknownDate, 1);
  assert.equal(r.activity.length, 0);
  assert.equal(r.watchlist.total, 1);
  assert.equal(r.dna.name, 'Opening chapter');
  assert.throws(() => analyze([film(3, { rating: null })]));
});
test('Wrapped agrees with the number of movies, genre titles, ratings and favorites', () => {
  const rows = [film(1, { metadata: meta(), cinemaJournal: journal('', { favorite: true }) })];
  const copy = () =>
    stories(analyze(rows))
      .map((s) => s.body)
      .join(' ');
  const one = copy();
  for (const phrase of [
    '1 movie.',
    '1 watched title includes',
    '1 personal rating.',
    '1 explicitly chosen favorite in',
  ])
    assert.ok(one.includes(phrase), phrase);
  rows.push(film(2, { metadata: meta() }));
  assert.match(copy(), /2 movies\..*2 watched titles include.*2 personal ratings\./);
});

test('genre deduplication, exact half-point bins, means and unknown metadata', () => {
  const input = [
    film(1, { metadata: meta([18, 18, 12]), rating: 8 }),
    film(2, { metadata: meta([18]), rating: 9, cinemaJournal: journal('', { favorite: true }) }),
    film(3, { mediaType: 'tv', metadata: meta([18]), rating: 10 }),
    film(4, { rating: 1 }),
  ];
  const before = JSON.stringify(input),
    r = analyze(input);
  assert.equal(JSON.stringify(input), before);
  assert.equal(r.average, 7);
  assert.equal(r.movie, 3);
  assert.equal(r.tv, 1);
  assert.equal(r.genres[0].count, 3);
  assert.equal(r.genres[0].average, 9);
  assert.equal(r.highestGenres[0].key, '18');
  assert.equal(
    r.ratings.reduce((n, g) => n + g.count, 0),
    4
  );
  assert.equal(r.ratings[0].count, 1);
  assert.equal(r.ratings[18].count, 1);
  assert.equal(r.coverage.genre, 3);
  assert.equal(r.coverage.language, 3);
  assert.equal(r.favorites.length, 1);
});
test('periods use viewing days with exact leap-day and year boundaries', () => {
  const entries = ['2023-12-31', '2024-01-01', '2024-02-29', '2024-12-31', '2025-01-01', ''].map(
    (date, i) => film(i, { cinemaJournal: journal(date) })
  );
  assert.deepEqual(periodBounds('2024-02'), { from: '2024-02-01', to: '2024-02-29' });
  assert.deepEqual(periodBounds('2023-02'), { from: '2023-02-01', to: '2023-02-28' });
  assert.throws(() => periodBounds('2024-13'));
  assert.equal(analyze(entries, '2024').total, 3);
  assert.equal(analyze(entries, '2024-02').total, 1);
  assert.equal(analyze(entries, '2024-06').total, 0);
  assert.equal(analyze(entries, '2024').coverage.unknownDate, 1);
  const query = { ...defaults(), watchedFrom: '2024-01-01', watchedTo: '2024-12-31' };
  assert.deepEqual(
    new Set(runQuery(indexCollection(entries).movie, query).map((e) => e.id)),
    new Set(['1', '2', '3'])
  );
});
test('profiles are deterministic under input reordering, coverage thresholds and ties', () => {
  const many = Array.from({ length: 100 }, (_, i) =>
    film(i, {
      metadata: meta([18], {
        originalLanguage: ['ja', 'fr', 'en', 'ko'][i % 4],
        releaseDate: 1950 + (i % 7) * 10 + '-01-01',
      }),
    })
  );
  const r = analyze(many),
    reverse = analyze([...many].reverse());
  assert.deepEqual(reverse, r);
  assert.equal(r.dna.name, 'World wanderer');
  const eras = many.map((e) => ({ ...e, metadata: { ...e.metadata, originalLanguage: 'ja' } }));
  assert.equal(analyze(eras).dna.name, 'Time traveler');
  const genre = many.map((e) => ({ ...e, metadata: meta() }));
  assert.equal(analyze(genre).dna.name, 'Drama devotee');
  assert.equal(analyze(genre.slice(0, 9)).dna.name, 'Opening chapter');
  assert.equal(
    analyze([...genre.slice(0, 7), film('a'), film('b'), film('c')]).dna.name,
    'Personal curator'
  );
});
test('story chapters adapt to metadata and share output contains only whitelisted aggregates', () => {
  const e = film('secret-id', {
    title: 'PRIVATE TITLE',
    cinemaJournal: journal('2024-01-01', { notes: 'PRIVATE NOTE', favorite: true }),
  });
  const r = analyze([e]),
    keys = stories(r).map((c) => c.key);
  assert.ok(keys.includes('favorites') && !keys.includes('genres') && !keys.includes('languages'));
  const share = JSON.stringify(shareSummary(r));
  for (const text of ['PRIVATE', 'secret-id', 'notes', 'email', 'metadata'])
    assert.ok(!share.includes(text));
  assert.deepEqual(
    Object.keys(shareSummary(r)).sort(),
    [
      'period',
      'media',
      'total',
      'movie',
      'tv',
      'average',
      'identity',
      'confidence',
      'favorites',
      'languages',
      'dated',
      'archiveTotal',
    ].sort()
  );
});
test('1000 titles keep totals, media scopes and watchlist composition consistent', () => {
  const entries = Array.from({ length: 1000 }, (_, i) =>
    film(i, {
      mediaType: i % 2 ? 'tv' : 'movie',
      metadata: meta([18, 12]),
      ...(i % 5 === 0
        ? { rating: null, cinemaJournal: { version: 1, status: 'planned' } }
        : { cinemaJournal: journal('2024-03-15') }),
    })
  );
  const r = analyze(entries);
  assert.equal(r.total, 800);
  assert.equal(r.watchlist.total, 200);
  assert.equal(
    r.genres.reduce((n, g) => n + g.count, 0),
    1600
  );
  assert.equal(analyze(entries, '2024-03', 'tv').total, 400);
  assert.equal(r.activity[0].count, 800);
});

test('unspecified languages cannot inflate diversity or suggest travel', () => {
  const entries = Array.from({ length: 12 }, (_, i) =>
    film(i, {
      metadata: meta([], { originalLanguage: ['ja', 'und', 'mul', 'zxx'][i % 4] }),
    })
  );
  const r = analyze(entries);
  assert.equal(r.coverage.language, 3);
  assert.equal(r.languages.length, 1);
  assert.equal(r.dna.name, 'Personal curator');
  assert.deepEqual(analyze(entries, '2024-02').genres, []);
});
