import test from 'node:test';
import assert from 'node:assert/strict';
import { taste, rank, retrievalPlan, catalogKey } from '../js/discover/engine.js';
import { validatedItem } from '../js/catalog.js';
const metadata = (id = 18, extra = {}) => ({
  title: 'Catalog ' + id,
  genres: [{ id, name: id === 18 ? 'Drama' : id === 16 ? 'Animation' : 'Comedy' }],
  releaseDate: '1995-04-01',
  originalLanguage: 'ja',
  posterPath: '/fixture.jpg',
  overview: 'Catalog summary.',
  ...extra,
});
const entry = (i, extra = {}) => ({
  id: 'local-' + i,
  mediaType: 'movie',
  tmdbId: i + 1,
  title: 'Watched ' + i,
  rating: 8.5,
  added: '2024-01-01',
  metadata: metadata(),
  ...extra,
});
const candidate = (i, extra = {}) => ({
  tmdbId: i,
  mediaType: 'movie',
  metadata: metadata(),
  quality: { average: 7.8, votes: 400 },
  ...extra,
});
const entries = Array.from({ length: 6 }, (_, i) => entry(i));
test('small and metadata-free archives receive explicitly nonpersonal recommendations', () => {
  for (const input of [[], entries.slice(0, 4), entries.map((e) => ({ ...e, metadata: null }))]) {
    const model = taste(input);
    assert.equal(model.ready, false);
    assert.deepEqual(retrievalPlan(model), [{}]);
    const rows = rank([candidate(101)], input, model);
    assert.equal(rows[0].reason.personal, false);
    assert.match(rows[0].reason.text, /TMDB viewers/);
  }
});
test('ratings and explicit favorites guide supported, factual reasons', () => {
  const favorite = entries.map((e, i) => ({
    ...e,
    rating: 7,
    cinemaJournal: { version: 1, status: 'watched', favorite: i < 2 },
  }));
  const model = taste(favorite);
  assert.equal(model.ready, true);
  const rows = rank([candidate(101)], favorite, model);
  assert.match(rows[0].reason.text, /Shares Drama.*your favorite “Watched 0”/);
  const plain = rank([candidate(101)], entries, taste(entries));
  assert.match(plain[0].reason.text, /Shares Drama.*“Watched 0”.*rated 8.5\/10/);
  assert.ok(
    model.genres[0].affinity >
      taste(favorite.map((e) => ({ ...e, cinemaJournal: { version: 1, status: 'watched' } })))
        .genres[0].affinity
  );
  const lowFavorites = favorite.map((e) => ({ ...e, rating: 1 }));
  assert.equal(taste(lowFavorites).ready, true);
  assert.match(
    rank([candidate(101)], lowFavorites, taste(lowFavorites))[0].reason.text,
    /your favorite/
  );
  const disliked = entries.map((e) => ({ ...e, rating: 3 }));
  assert.equal(taste(disliked).ready, true);
  assert.ok(taste(disliked).genres[0].affinity < 0);
});
test('exclude all owned catalog identities while keeping the movie/series identity boundary', () => {
  const stored = [
    ...entries,
    entry(90, { rating: null, cinemaJournal: { version: 1, status: 'planned' } }),
  ];
  const pool = [
    candidate(1),
    candidate(91),
    candidate(150),
    candidate(150),
    candidate(1, { mediaType: 'tv' }),
  ];
  assert.deepEqual(
    rank(pool, stored, taste(stored)).map((r) => r.item.tmdbId),
    [150]
  );
  assert.equal(rank(pool, stored, taste(stored, 'tv'))[0].item.tmdbId, 1);
  assert.equal(catalogKey(pool[0]), 'movie:1');
});
test('diversity limits a dominant genre when alternatives exist and tie order is stable', () => {
  const pool = Array.from({ length: 12 }, (_, i) =>
    candidate(101 + i, {
      metadata: metadata(i < 8 ? 18 : 16, {
        originalLanguage: i < 8 ? 'ja' : 'fr',
        releaseDate: i < 8 ? '1995-01-01' : '2022-01-01',
      }),
    })
  );
  const first = rank(pool, entries, taste(entries));
  assert.equal(first.length, 6);
  assert.ok(first.filter((r) => r.item.metadata.genres[0].id === 18).length <= 3);
  assert.deepEqual(rank([...pool].reverse(), entries, taste(entries)), first);
  assert.equal(rank(pool, entries, taste(entries), { personal: false })[0].reason.personal, false);
  const duplicates = [...pool, { ...pool[0], quality: { average: 8, votes: 1000 } }];
  assert.deepEqual(
    rank(duplicates, entries, taste(entries)),
    rank([...duplicates].reverse(), entries, taste(entries))
  );
});
test('retrieval sends only bounded public filter categories, never private archive contents', () => {
  const secret = entries.map((e) => ({
    ...e,
    cinemaJournal: { version: 1, status: 'watched', notes: 'PRIVATE SECRET' },
  }));
  const plan = retrievalPlan(taste(secret));
  assert.equal(plan.length, 4);
  assert.deepEqual(plan, [{}, { genre: '18' }, { language: 'ja' }, { period: '1990' }]);
  assert.ok(!JSON.stringify(plan).includes('PRIVATE'));
  assert.ok(!JSON.stringify(plan).includes('local-'));
});
test('missing metadata has no invented match reason or score and Explore stays nonpersonal', () => {
  const item = candidate(88, {
    metadata: { title: 'Missing' },
    quality: { average: null, votes: 0 },
  });
  const row = rank([item], entries, taste(entries))[0];
  assert.ok(Number.isFinite(row.score));
  assert.equal(row.reason.personal, false);
  assert.match(row.reason.text, /unavailable/);
  assert.ok(!row.reason.text.includes('%'));
  assert.throws(() =>
    validatedItem({ ...item, metadata: { title: 'Bad', genres: 'Drama' } }, 'movie')
  );
  assert.throws(() =>
    validatedItem({ ...item, metadata: { title: 'Bad', releaseDate: '2024-02-30' } }, 'movie')
  );
  assert.throws(() => validatedItem({ ...item, metadata: { title: 'Bad\u0000title' } }, 'movie'));
  const clean = validatedItem(
    { ...item, private: 'x', metadata: { ...metadata(), extra: 'discard' } },
    'movie'
  );
  assert.ok(!('quality' in clean));
  assert.ok(!('extra' in clean.metadata));
});
test('1000 watched records keep deterministic local ranking and never change stored fields', () => {
  const archive = Array.from({ length: 1000 }, (_, i) => entry(i, { rating: 1 + (i % 19) / 2 }));
  const before = JSON.stringify(archive);
  const model = taste(archive),
    rows = rank([candidate(1001), candidate(1010)], archive, model);
  assert.equal(rows.length, 2);
  assert.equal(JSON.stringify(archive), before);
  assert.deepEqual(taste([...archive].reverse()), model);
});
