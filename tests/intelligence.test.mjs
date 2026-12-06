import test from 'node:test';
import assert from 'node:assert/strict';
import { taste, rank, titleSimilarity, catalogKey } from '../js/discover/engine.js';
import { createFeedback, cleanFeedback, feedbackLimit } from '../js/discover/feedback.js';
import { createCatalogPool, remember } from '../js/discover/selection.js';
import { eligibleTonight, chooseTonight } from '../js/tonight-engine.js';
const meta = (genre = 18, extra = {}) => ({
  title: 'Catalog',
  genres: [{ id: genre, name: genre === 18 ? 'Drama' : 'Comedy' }],
  releaseDate: '1995-01-01',
  originalLanguage: 'ja',
  ...extra,
});
const entry = (n, extra = {}) => ({
  id: 'local-' + n,
  title: 'Personal ' + n,
  mediaType: 'movie',
  tmdbId: n,
  rating: 8.5,
  added: '2024-01-01',
  metadata: meta(),
  ...extra,
});
const hit = (n, extra = {}) => ({
  tmdbId: n,
  mediaType: 'movie',
  metadata: meta(),
  quality: { average: 7.5, votes: 500 },
  ...extra,
});
const archive = Array.from({ length: 6 }, (_, i) =>
  entry(i + 1, { cinemaJournal: { version: 1, status: 'watched', favorite: i === 0 } })
);
const later = (n, extra = {}) =>
  entry(n, { rating: null, cinemaJournal: { version: 1, status: 'planned' }, ...extra });
test('title comparisons name actual shared metadata and preserve all owned lifecycle exclusions', () => {
  const model = taste(archive);
  const shared = titleSimilarity(hit(100), model);
  assert.match(shared.text, /Shares Drama and Japanese language with your favorite “Personal 1”/);
  assert.equal(
    titleSimilarity(
      hit(100, { metadata: meta(18, { originalLanguage: 'fr', releaseDate: '2024-01-01' }) }),
      model
    ),
    null
  );
  const twoGenres = {
    ...hit(100),
    metadata: meta(18, {
      genres: [
        { id: 18, name: 'Drama' },
        { id: 18, name: 'Drama' },
      ],
      originalLanguage: 'fr',
      releaseDate: '',
    }),
  };
  assert.equal(titleSimilarity(twoGenres, model), null);
  const records = [
    ...archive,
    later(90),
    later(91, { mediaType: 'tv', cinemaJournal: { version: 2, status: 'watching' } }),
  ];
  assert.deepEqual(
    rank([hit(1), hit(90), hit(91), hit(92)], records, taste(records)).map((r) => r.item.tmdbId),
    [91, 92]
  );
  assert.equal(rank([hit(91, { mediaType: 'tv' })], records, taste(records, 'tv')).length, 0);
  const untouched = JSON.stringify(records);
  rank([hit(100)], records, taste(records), { excluded: new Set(['movie:100']) });
  assert.equal(JSON.stringify(records), untouched);
  assert.equal(rank([hit(100)], records, model, { excluded: new Set(['movie:100']) }).length, 0);
});
test('negative ratings require repeated support; audience quality cannot drown out grounded preference', () => {
  const low = archive.map((e) => ({
    ...e,
    rating: 3,
    cinemaJournal: { version: 1, status: 'watched' },
  }));
  assert.equal(taste(low.slice(0, 2)).ready, false);
  assert.equal(taste(low).ready, true);
  const drama = hit(100, { quality: { average: 8, votes: 10000000 } }),
    comedy = hit(101, {
      metadata: meta(35, { originalLanguage: 'fr', releaseDate: '2024-01-01' }),
    });
  assert.equal(rank([drama, comedy], low, taste(low))[0].item.tmdbId, 101);
  assert.equal(rank([hit(100), comedy], archive, taste(archive))[0].item.tmdbId, 100);
  const cold = rank([hit(100)], [], taste([]));
  assert.equal(cold[0].reason.personal, false);
  assert.ok(!cold[0].reason.text.includes('%'));
});
test('bounded device feedback is isolated, reversible, guarded and safe with unavailable storage', async () => {
  const values = new Map(),
    storage = { getItem: (k) => values.get(k) || null, setItem: (k, v) => values.set(k, v) };
  let active = 'a';
  const a = createFeedback({
    key: 'owner:a',
    storage: () => storage,
    guard: () => {
      if (active !== 'a') throw Error('Account changed');
    },
    locks: null,
  });
  const b = createFeedback({
    key: 'owner:b',
    storage: () => storage,
    guard: () => {},
    locks: null,
  });
  await a.dismiss('movie:44');
  await b.dismiss('tv:44');
  assert.deepEqual([...a.read()], ['movie:44']);
  assert.deepEqual([...b.read()], ['tv:44']);
  await a.undo('movie:44');
  assert.equal(a.read().size, 0);
  for (let i = 1; i <= feedbackLimit + 5; i++) await a.dismiss('movie:' + i);
  assert.equal(a.read().size, feedbackLimit);
  assert.ok(!a.read().has('movie:1'));
  const before = JSON.stringify([...values]);
  active = 'b';
  await assert.rejects(a.dismiss('movie:900'), /Account/);
  assert.equal(JSON.stringify([...values]), before);
  active = 'a';
  await a.reset();
  assert.equal(a.read().size, 0);
  assert.equal(b.read().size, 1);
  assert.deepEqual(
    cleanFeedback({
      version: 1,
      dismissed: ['movie:1', 'movie:1', 'evil', 'tv:-1', 'movie:9007199254740992'],
    }),
    ['movie:1']
  );
  const ephemeral = createFeedback({
    key: 'guest',
    guard: () => {},
    locks: null,
    storage: () => ({
      getItem: () => null,
      setItem: () => {
        throw Error('Full');
      },
    }),
  });
  assert.equal(await ephemeral.dismiss('movie:55'), false);
  assert.ok(ephemeral.read().has('movie:55'));
});
test('candidate rotation bounds pages, requests, recent history, explicit retries and cancellation', async () => {
  const pool = createCatalogPool([
    { type: 'movie' },
    { type: 'movie', genre: '18' },
    { type: 'movie', language: 'ja' },
  ]);
  const calls = [];
  const fetcher = async (p) => {
    calls.push(JSON.stringify(p));
    return { results: [hit(Number(p.page) * 10 + (p.genre ? 1 : p.language ? 2 : 0))], pages: 5 };
  };
  let turns = 0;
  while (pool.canFetch()) {
    const result = await pool.fill(fetcher, new AbortController().signal);
    assert.ok(result.requested <= 2);
    assert.ok(++turns <= 8);
  }
  assert.equal(calls.length, 15);
  assert.equal(new Set(calls).size, 15);
  assert.equal(pool.values().length, 15);
  const repeated = createCatalogPool([{}]);
  const repeat = async () => ({ results: [hit(77)], pages: 5 });
  await repeated.fill(repeat, new AbortController().signal);
  await repeated.fill(repeat, new AbortController().signal);
  assert.ok(!repeated.canFetch());
  const failed = createCatalogPool([{}]);
  let errors = 0;
  const reject = async () => {
    errors++;
    throw Error('Offline');
  };
  await failed.fill(reject, new AbortController().signal);
  assert.ok(!failed.canFetch() && failed.canRetry());
  await failed.fill(reject, new AbortController().signal, { retry: true });
  assert.ok(!failed.canRetry());
  assert.equal(errors, 2);
  const aborted = createCatalogPool([{}]),
    controller = new AbortController();
  await assert.rejects(
    aborted.fill(async () => {
      controller.abort();
      return { results: [hit(100)], pages: 5 };
    }, controller.signal),
    /abort/i
  );
  assert.equal(aborted.values().length, 0);
  assert.ok(aborted.canFetch());
  const recent = new Set();
  remember(
    recent,
    Array.from({ length: 450 }, (_, i) => 'movie:' + i)
  );
  assert.equal(recent.size, 400);
  assert.ok(!recent.has('movie:0'));
});
test('Tonight runtime constraints exclude unknown and manual facts; series preference cycles without inferred progress', () => {
  const entries = [
    later(100, { metadata: meta(18, { runtime: 88 }) }),
    later(101, { metadata: meta(18, { runtime: 125 }) }),
    later(102),
    later(103, { tmdbId: null, metadata: meta(18, { runtime: 80 }) }),
    later(104, { mediaType: 'tv', cinemaJournal: { version: 2, status: 'watching' } }),
    later(105, { mediaType: 'tv' }),
  ];
  assert.deepEqual(
    eligibleTonight(entries, { type: 'movie', runtime: '90' }).entries.map((e) => e.id),
    ['local-100']
  );
  assert.equal(eligibleTonight(entries, { type: 'movie', runtime: '90' }).unknown, 2);
  assert.equal(eligibleTonight(entries, { type: 'tv', runtime: '90' }).entries.length, 2);
  assert.equal(
    eligibleTonight(entries, { type: 'movie', runtime: '120', genre: '35' }).entries.length,
    0
  );
  const seen = new Set();
  const first = chooseTonight(
    entries,
    { type: 'tv', continuing: true, strategy: 'surprise' },
    seen,
    () => 0.99
  );
  assert.equal(first.item.id, 'local-104');
  assert.match(first.reason, /Continue/);
  const second = chooseTonight(
    entries,
    { type: 'tv', continuing: true, strategy: 'surprise' },
    seen,
    () => 0
  );
  assert.equal(second.item.id, 'local-105');
  const third = chooseTonight(
    entries,
    { type: 'tv', continuing: true, strategy: 'surprise' },
    seen,
    () => 0
  );
  assert.equal(third.item.id, 'local-104');
  assert.ok(third.restarted);
  const movieSeen = new Set();
  for (let i = 0; i < 4; i++)
    assert.ok(
      chooseTonight(entries, { type: 'movie', strategy: 'surprise' }, movieSeen, () => 0).item
    );
  assert.equal(movieSeen.size, 4);
  assert.equal(chooseTonight([]).item, null);
});
test('Tonight taste-based choices reuse explicit evidence, remain offline and preserve collection bytes', () => {
  const pool = [
    ...archive,
    later(100),
    later(101, { metadata: meta(35, { originalLanguage: 'fr', releaseDate: '2024-01-01' }) }),
  ];
  const before = JSON.stringify(pool);
  const seen = new Set();
  const selected = chooseTonight(pool, { strategy: 'taste', type: 'movie' }, seen, () => 0);
  assert.equal(selected.item.id, 'local-100');
  assert.match(selected.reason, /your favorite/);
  assert.equal(
    chooseTonight(pool, { strategy: 'taste', type: 'movie' }, seen, () => 0).item.id,
    'local-101'
  );
  assert.equal(JSON.stringify(pool), before);
});
