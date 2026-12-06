import { enableViewingLifecycle } from '../js/lifecycle-config.js';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { validEntry, watching, unfinished, favorite } from '../js/validation.js';
import { loggingFields } from '../js/logging.js';
import { changeMovie, snapshot, STORAGE_KEY } from '../js/collection.js';
import { makeBackup, readBackup, csvText } from '../js/backup.js';
import { blank, validateCache, withEntries, reconcile, acknowledge } from '../js/cloud/cache.js';
import { planImport, mergedEntries } from '../js/import-plan.js';
import { analyze } from '../js/insights/engine.js';
import { validatedItem } from '../js/catalog.js';
import { mapTitle } from '../worker/index.mjs';
import { mapTitle as bundledTitle } from '../docs/phase-6a-2b/worker-bundle.mjs';
const series = {
  id: 'stable',
  title: 'My private title',
  mediaType: 'tv',
  tmdbId: null,
  metadata: null,
  rating: null,
  added: '2021-02-03T12:00:00Z',
  cinemaJournal: { version: 2, status: 'watching', notes: '雪 <b>private</b>' },
};
const match = (id = 44) => ({
  tmdbId: id,
  mediaType: 'tv',
  metadata: {
    title: 'Catalog title',
    originalTitle: '朝の雨',
    releaseDate: '2020-01-02',
    seasonCount: 2,
    episodeCount: 24,
    releaseStatus: 'Ended',
    genres: [{ id: 18, name: 'Drama' }],
    posterPath: '/rain.jpg',
  },
});
let bytes;
beforeEach(() => {
  bytes = new Map([[STORAGE_KEY, JSON.stringify({ version: 4, entries: [series] })]]);
  globalThis.localStorage = {
    getItem: (k) => bytes.get(k) ?? null,
    setItem: (k, v) => bytes.set(k, v),
  };
  Object.defineProperty(navigator, 'locks', {
    configurable: true,
    value: { request: async (k, o, fn) => fn() },
  });
});
test('watching is an unrated series state, excluded from completed statistics and favorites', () => {
  assert.ok(validEntry(series) && watching(series) && unfinished(series) && !favorite(series));
  for (const invalid of [
    { ...series, mediaType: 'movie' },
    { ...series, rating: 7 },
    { ...series, cinemaJournal: { ...series.cinemaJournal, version: 1 } },
    { ...series, cinemaJournal: { ...series.cinemaJournal, favorite: true } },
    { ...series, cinemaJournal: { ...series.cinemaJournal, watchedOn: '2024-01-01' } },
  ])
    assert.ok(!validEntry(invalid));
  const r = analyze([series]);
  assert.equal(r.total, 0);
  assert.equal(r.average, null);
  assert.equal(r.watchlist.watching, 1);
  assert.equal(r.coverage.dated, 0);
  assert.throws(
    () => loggingFields({ status: 'watching', mediaType: 'movie', lifecycleEnabled: true }),
    /series/
  );
  assert.throws(() => loggingFields({ status: 'watching', mediaType: 'tv' }), /upgrade/);
  assert.equal(
    loggingFields({ status: 'watching', mediaType: 'tv', lifecycleEnabled: true }).rating,
    null
  );
});
test('completion and confirmed correction preserve local identity, notes, added date and version fence', async () => {
  assert.throws(
    () => loggingFields({ entry: series, status: 'watched', chosen: false, rating: 7 }),
    /Choose/
  );
  await changeMovie({
    id: series.id,
    originalEntry: series,
    ...loggingFields({
      entry: series,
      status: 'watched',
      chosen: true,
      rating: 8.5,
      notes: series.cinemaJournal.notes,
    }),
  });
  const done = snapshot().items[0];
  assert.equal(done.rating, 8.5);
  assert.equal(done.cinemaJournal.version, 2);
  assert.equal(done.cinemaJournal.status, 'watched');
  assert.ok(!done.cinemaJournal.watchedOn);
  assert.throws(
    () => loggingFields({ entry: done, status: 'watching', lifecycleEnabled: true }),
    /Confirm/
  );
  const back = loggingFields({
    entry: done,
    status: 'watching',
    lifecycleEnabled: true,
    confirmed: true,
    notes: done.cinemaJournal.notes,
  });
  assert.equal(back.rating, null);
  for (const k of ['id', 'added', 'metadata', 'tmdbId', 'title'])
    assert.deepEqual(done[k], series[k]);
  assert.equal(JSON.parse(bytes.get(STORAGE_KEY)).version, 4);
  const before = bytes.get(STORAGE_KEY);
  if (enableViewingLifecycle) {
    await changeMovie({ id: done.id, originalEntry: done, ...back });
    assert.ok(watching(snapshot().items[0]));
  } else {
    await assert.rejects(changeMovie({ id: done.id, originalEntry: done, ...back }), /upgrade/);
    assert.equal(bytes.get(STORAGE_KEY), before);
  }
});
test('catalog linking, refresh and replacement preserve every personal field and reject ambiguity', async () => {
  const before = bytes.get(STORAGE_KEY);
  await assert.rejects(
    changeMovie({
      id: series.id,
      originalEntry: series,
      catalogUpdate: { kind: 'replace', match: match() },
    }),
    /Confirm/
  );
  await assert.rejects(
    changeMovie({
      id: series.id,
      originalEntry: series,
      catalogUpdate: {
        kind: 'replace',
        match: { ...match(), mediaType: 'movie' },
        confirmed: true,
      },
    }),
    /Invalid/
  );
  assert.equal(bytes.get(STORAGE_KEY), before);
  await changeMovie({
    id: series.id,
    originalEntry: series,
    catalogUpdate: { kind: 'replace', match: match(), confirmed: true },
  });
  const linked = snapshot().items[0];
  for (const k of ['id', 'added', 'title', 'rating', 'cinemaJournal'])
    assert.deepEqual(linked[k], series[k]);
  assert.deepEqual(linked.metadata, match().metadata);
  const fresh = { ...match(), metadata: { ...match().metadata, episodeCount: 25 } };
  await changeMovie({
    id: linked.id,
    originalEntry: linked,
    catalogUpdate: { kind: 'refresh', match: fresh },
  });
  assert.equal(snapshot().items[0].metadata.episodeCount, 25);
  const current = bytes.get(STORAGE_KEY);
  await assert.rejects(
    changeMovie({
      id: linked.id,
      originalEntry: linked,
      catalogUpdate: { kind: 'replace', match: match(45), confirmed: true },
    }),
    /changed/
  );
  assert.equal(bytes.get(STORAGE_KEY), current);
  const latest = snapshot().items[0];
  await assert.rejects(
    changeMovie({
      id: latest.id,
      originalEntry: latest,
      catalogUpdate: { kind: 'refresh', match: match(45) },
    }),
    /identity/
  );
  await changeMovie({ title: 'Existing', mediaType: 'tv', match: match(45), rating: 9 });
  const withDuplicate = bytes.get(STORAGE_KEY);
  await assert.rejects(
    changeMovie({
      id: latest.id,
      originalEntry: latest,
      catalogUpdate: { kind: 'replace', match: match(45), confirmed: true },
    }),
    /already/
  );
  assert.equal(bytes.get(STORAGE_KEY), withDuplicate);
  await changeMovie({
    id: latest.id,
    originalEntry: latest,
    catalogUpdate: { kind: 'replace', match: match(46), confirmed: true },
  });
  assert.equal(snapshot().items.find((e) => e.id === series.id).tmdbId, 46);
});
test('backup version fences, CSV, legacy readers, recovery snapshots and identity import conflicts', () => {
  const b = makeBackup([series]);
  assert.equal(b.backupVersion, 3);
  assert.equal(b.collection.version, 4);
  assert.deepEqual(readBackup(JSON.stringify(b)).entries, [series]);
  assert.match(csvText([series]), /"watching"/);
  const old = { ...series, rating: 9, cinemaJournal: { version: 1, status: 'watched' } };
  assert.equal(makeBackup([old]).backupVersion, 2);
  assert.deepEqual(readBackup(JSON.stringify(makeBackup([old]))).entries, [old]);
  const corrected = { ...series, ...match() };
  const plan = planImport([series], [corrected]);
  assert.equal(plan.conflicts.length, 1);
  assert.ok(plan.conflicts[0].ambiguous);
  assert.throws(() => mergedEntries([series], plan, new Set([series.id])), /overlap/);
});
test('protocol upgrade preserves pending operation bytes and independent edits; competing identity edits require a choice', () => {
  const original = {
    ...series,
    ...match(),
    cinemaJournal: { version: 1, status: 'planned', notes: 'original' },
  };
  const base = {
    ...blank(),
    version: 2,
    rows: [{ id: original.id, entry: original, revision: 1 }],
    cursor: 1,
    order: [original.id],
  };
  const local = {
    ...original,
    cinemaJournal: { ...original.cinemaJournal, notes: 'offline edit' },
  };
  let c = withEntries(base, [local]);
  c.flight = { id: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa', expected: 1, changes: c.pending };
  const upgraded = validateCache({ ...c, version: 3 });
  assert.deepEqual(upgraded.flight, c.flight);
  assert.deepEqual(upgraded.pending, c.pending);
  assert.equal(acknowledge(upgraded, 2).pending.length, 0);
  const watchingRemote = {
    ...original,
    rating: null,
    cinemaJournal: { ...original.cinemaJournal, version: 2, status: 'watching' },
  };
  const incoming = (e) => ({ cursor: 2, rows: [{ id: original.id, entry: e, revision: 2 }] });
  const joined = reconcile({ ...c, flight: null, version: 3 }, incoming(watchingRemote));
  assert.equal(joined.conflicts.length, 0);
  assert.equal(joined.entries[0].cinemaJournal.notes, 'offline edit');
  assert.ok(watching(joined.entries[0]));
  const corrected = { ...original, ...match(60) };
  const remote = { ...original, ...match(61) };
  const conflict = reconcile(withEntries({ ...base, version: 3 }, [corrected]), incoming(remote));
  assert.equal(conflict.conflicts.length, 1);
  assert.equal(
    reconcile(withEntries({ ...base, version: 3 }, [corrected]), incoming(local)).conflicts.length,
    1
  );
  assert.throws(
    () => validateCache({ ...base, rows: [{ id: series.id, entry: series, revision: 1 }] }),
    /protected/
  );
});
test('catalog facts are bounded, optional, media-specific and validated at the transport boundary', () => {
  assert.deepEqual(
    bundledTitle({ id: 44, name: 'Morning', number_of_episodes: 24, status: 'Ended' }, 'tv'),
    mapTitle({ id: 44, name: 'Morning', number_of_episodes: 24, status: 'Ended' }, 'tv')
  );
  const tv = mapTitle(
    {
      id: 44,
      name: 'Morning',
      number_of_seasons: 2,
      number_of_episodes: 24,
      status: 'Ended',
      runtime: 99,
    },
    'tv'
  );
  assert.equal(validatedItem(tv, 'tv').metadata.episodeCount, 24);
  assert.ok(!('runtime' in tv.metadata));
  const movie = mapTitle({ id: 55, title: 'Morning', runtime: 105, number_of_seasons: 2 }, 'movie');
  assert.equal(validatedItem(movie, 'movie').metadata.runtime, 105);
  assert.ok(!('seasonCount' in movie.metadata));
  for (const n of [null, 0, -1, 1.5, Infinity, 1000001, '24']) {
    const m = mapTitle({ id: 44, name: 'Morning', number_of_episodes: n }, 'tv');
    assert.ok(!('episodeCount' in m.metadata));
    assert.throws(
      () => validatedItem({ ...match(), metadata: { title: 'X', episodeCount: n } }, 'tv'),
      /catalog/i
    );
  }
  assert.throws(
    () => validatedItem({ ...match(), metadata: { title: 'X', releaseStatus: 'invented' } }, 'tv'),
    /release status/i
  );
  // Existing archives allowed safe optional metadata: do not invalidate or rewrite it retrospectively.
  assert.ok(validEntry({ ...series, metadata: { runtime: 'legacy optional field' } }));
});
