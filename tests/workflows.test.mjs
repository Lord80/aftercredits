import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { loggingFields, savedCatalog } from '../js/logging.js';
import { localMatches, catalogCache } from '../js/search/engine.js';
import { changeMovie, snapshot, STORAGE_KEY } from '../js/collection.js';
import { makeBackup, readBackup } from '../js/backup.js';
import { planned, favorite } from '../js/validation.js';
const film = {
  id: 'one',
  title: 'My Café',
  mediaType: 'movie',
  tmdbId: 1,
  rating: 8.5,
  added: '2021-01-01',
  metadata: { title: 'Café', originalTitle: '朝の雨', genres: [{ id: 18, name: 'Drama' }] },
  cinemaJournal: {
    version: 1,
    status: 'watched',
    favorite: true,
    watchedOn: '2024-02-29',
    notes: '雪 🎬',
  },
};
const plannedEntry = {
  ...film,
  id: 'two',
  mediaType: 'tv',
  rating: null,
  cinemaJournal: { version: 1, status: 'planned' },
};
const intent = (entry = film) => ({
  entry,
  status: 'watched',
  chosen: true,
  rating: entry.rating,
  notes: entry.cinemaJournal?.notes || '',
  watchedOn: entry.cinemaJournal?.watchedOn || '',
});
let values, denied;
beforeEach(() => {
  values = new Map([[STORAGE_KEY, JSON.stringify({ version: 3, entries: [film, plannedEntry] })]]);
  denied = false;
  globalThis.localStorage = {
    getItem: (k) => values.get(k) ?? null,
    setItem: (k, v) => {
      if (denied && k === STORAGE_KEY) throw new DOMException('Full', 'QuotaExceededError');
      values.set(k, v);
    },
  };
  Object.defineProperty(navigator, 'locks', {
    configurable: true,
    value: { request: async (k, o, fn) => fn() },
  });
});
test('new watched logs require deliberate valid half-point ratings; planned logs never invent a rating or date', () => {
  for (const rating of [null, 0, 7.2, 11, NaN])
    assert.throws(() => loggingFields({ ...intent(), rating }), /rating/);
  assert.throws(() => loggingFields({ ...intent(), chosen: false }), /Choose/);
  for (const rating of [1, 7.5, 10])
    assert.equal(loggingFields({ ...intent(), rating }).rating, rating);
  assert.deepEqual(loggingFields({ status: 'planned', chosen: false }), {
    rating: null,
    journal: { status: 'planned', notes: '', watchedOn: '' },
  });
  assert.deepEqual(loggingFields({ status: 'watched', chosen: true, rating: 6.5 }), {
    rating: 6.5,
  });
  assert.throws(() => loggingFields({ ...intent(), watchedOn: '2025-02-29' }), /date/);
  assert.throws(() => loggingFields({ ...intent(), notes: 'x'.repeat(12001) }), /12,000/);
  assert.throws(() => loggingFields({ ...intent(), notes: '\uD800' }), /plain text/);
});
test('confirmed status correction and combined journal logging preserve identity and round-trip offline', async () => {
  const before = values.get(STORAGE_KEY);
  assert.throws(() => loggingFields({ ...intent(), status: 'planned' }), /Confirm/);
  assert.equal(values.get(STORAGE_KEY), before);
  await changeMovie({
    id: film.id,
    originalEntry: film,
    ...loggingFields({ ...intent(), status: 'planned', confirmed: true }),
  });
  const moved = snapshot().items.find((e) => e.id === film.id);
  assert.equal(moved.rating, null);
  assert.ok(planned(moved));
  assert.ok(!favorite(moved));
  assert.ok(!('watchedOn' in moved.cinemaJournal));
  assert.equal(moved.cinemaJournal.notes, film.cinemaJournal.notes);
  for (const key of ['id', 'added', 'metadata', 'tmdbId', 'mediaType'])
    assert.deepEqual(moved[key], film[key]);
  await changeMovie({
    id: film.id,
    originalEntry: moved,
    ...loggingFields({
      entry: moved,
      status: 'watched',
      chosen: true,
      rating: 9.5,
      notes: '<b>A thought</b>',
      watchedOn: '2026-01-01',
    }),
  });
  const restored = snapshot().items.find((e) => e.id === film.id);
  assert.equal(restored.rating, 9.5);
  assert.equal(restored.cinemaJournal.watchedOn, '2026-01-01');
  assert.equal(restored.cinemaJournal.notes, '<b>A thought</b>');
  assert.deepEqual(
    readBackup(JSON.stringify(makeBackup(snapshot().items))).entries,
    snapshot().items
  );
});
test('stale status edits, duplicate catalog submissions and storage failures preserve current bytes', async () => {
  await changeMovie({ id: film.id, originalEntry: film, rating: 9 });
  let before = values.get(STORAGE_KEY);
  await assert.rejects(
    changeMovie({
      id: film.id,
      originalEntry: film,
      ...loggingFields({ ...intent(), status: 'planned', confirmed: true }),
    }),
    /changed/
  );
  assert.equal(values.get(STORAGE_KEY), before);
  await assert.rejects(
    changeMovie({ title: film.title, mediaType: film.mediaType, match: film, rating: 7 }),
    /already/
  );
  assert.equal(values.get(STORAGE_KEY), before);
  denied = true;
  await changeMovie({ id: film.id, ...loggingFields({ ...intent(), rating: 6 }) });
  assert.match(snapshot().notice, /tab session/);
  assert.equal(values.get(STORAGE_KEY), before);
});
test('global local search crosses shelves and media, uses Unicode and original titles, and bounds rendering', () => {
  assert.equal(localMatches([film, plannedEntry], '朝 雨').total, 2);
  assert.equal(localMatches([film, plannedEntry], 'CAFE').total, 2);
  assert.deepEqual(localMatches([film, plannedEntry], 'nothing').entries, []);
  assert.equal(
    localMatches(
      Array.from({ length: 1000 }, (_, i) => ({ ...film, id: String(i), tmdbId: i + 1 })),
      ''
    ).entries.length,
    12
  );
  assert.equal(savedCatalog({ mediaType: 'tv', tmdbId: 1 }, [film, plannedEntry]), plannedEntry);
  assert.equal(savedCatalog({ mediaType: 'movie', tmdbId: 2 }, [film]), undefined);
  assert.equal(
    savedCatalog({ mediaType: 'movie', tmdbId: null }, [{ ...film, tmdbId: null }]),
    undefined
  );
});
test('public catalog cache has bounded TTL and capacity; no private fields are added', () => {
  let time = 0;
  const cache = catalogCache(() => time),
    items = [{ tmdbId: 1, mediaType: 'movie', metadata: { title: 'Catalog' } }];
  cache.put(' Café ', items);
  assert.equal(cache.get('café'), items);
  time = 300000;
  assert.equal(cache.get('café'), undefined);
  for (let i = 0; i < 13; i++) cache.put(String(i), items);
  assert.equal(cache.get('0'), undefined);
  assert.equal(cache.get('1'), items);
});
