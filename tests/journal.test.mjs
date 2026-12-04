import test from 'node:test';
import assert from 'node:assert/strict';
import { makeBackup, csvText, readBackup } from '../js/backup.js';
import { validEntry, inspectEntries, favorite, planned } from '../js/validation.js';
import { defaults, indexCollection, runQuery } from '../js/discovery.js';
import { blank, reconcile, withEntries } from '../js/cloud/cache.js';
import { planImport } from '../js/import-plan.js';

const film = {
  id: 'stable',
  title: '朝の窓',
  tmdbId: 111,
  mediaType: 'movie',
  added: '2021-06-05',
  rating: 7.5,
  metadata: {
    originalLanguage: 'ja',
    genres: [{ id: 18, name: 'Drama' }],
    releaseDate: '1957-07-01',
  },
};
const later = { ...film, rating: null, cinemaJournal: { version: 1, status: 'planned' } };
const watched = {
  ...film,
  rating: 8.5,
  cinemaJournal: {
    version: 1,
    status: 'watched',
    notes: '=雪, "rain"\nsecond scene',
    favorite: true,
    watchedOn: '2026-10-01',
  },
};
test('legacy watched and unrated planned records have distinct invariants', () => {
  assert.ok(validEntry(film));
  assert.ok(validEntry(later));
  assert.ok(!favorite(film) && planned(later));
  for (const invalid of [
    { ...film, rating: null },
    { ...later, rating: 7 },
    { ...later, cinemaJournal: { ...later.cinemaJournal, favorite: true } },
    { ...later, cinemaJournal: { ...later.cinemaJournal, watchedOn: '2026-01-01' } },
    { ...watched, cinemaJournal: { ...watched.cinemaJournal, watchedOn: '2025-02-29' } },
    { ...watched, cinemaJournal: { ...watched.cinemaJournal, notes: 'a'.repeat(12001) } },
    { ...watched, cinemaJournal: { ...watched.cinemaJournal, version: 3 } },
  ]) {
    assert.ok(!validEntry(invalid));
    assert.equal(inspectEntries([invalid]).invalid, 1);
  }
  assert.equal(planImport([later], [watched]).conflicts.length, 1);
});
test('portable formats and safe CSV retain notes, identity, unknown dates and null scores', () => {
  for (const entry of [film, later, watched]) {
    const b = makeBackup([entry]);
    assert.equal(b.backupVersion, entry.cinemaJournal ? 2 : 1);
    assert.deepEqual(readBackup(JSON.stringify(b)).entries, [entry]);
  }
  assert.match(csvText([later]), /"movie","","111"/);
  assert.match(csvText([watched]), /"'=雪, ""rain""\nsecond scene"/);
});
test('unrated titles sort after rated titles and only match unrestricted rating ranges', () => {
  const rows = indexCollection([film, { ...later, id: 'other', tmdbId: 222 }]).movie;
  for (const sort of ['highest', 'lowest'])
    assert.equal(runQuery(rows, { ...defaults(), sort })[0].id, film.id);
  assert.deepEqual(
    runQuery(rows, { ...defaults(), genres: ['18'], languages: ['ja'], ratingFrom: 7.5 }),
    [film]
  );
});
test('first journal edits on two devices merge independent fields and preserve genuine conflicts', () => {
  const base = {
    ...blank(),
    rows: [{ id: film.id, revision: 1, entry: film }],
    cursor: 1,
    order: [film.id],
  };
  const local = { ...film, cinemaJournal: { version: 1, status: 'watched', favorite: true } };
  const remote = {
    ...film,
    cinemaJournal: { version: 1, status: 'watched', notes: 'Great final scene.' },
  };
  const cache = withEntries(base, [local]);
  const incoming = (e) => ({ cursor: 2, rows: [{ id: film.id, revision: 2, entry: e }] });
  const joined = reconcile(cache, incoming(remote));
  assert.equal(joined.conflicts.length, 0);
  assert.deepEqual(joined.entries[0].cinemaJournal, { ...remote.cinemaJournal, favorite: true });
  const changed = withEntries(base, [
    { ...local, cinemaJournal: { ...local.cinemaJournal, notes: 'Other ending' } },
  ]);
  assert.equal(reconcile(changed, incoming(remote)).conflicts.length, 1);
  assert.equal(reconcile(cache, incoming(null)).conflicts.length, 1);
});
