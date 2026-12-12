import { test } from 'node:test';
import assert from 'node:assert/strict';
import { search, details, validatedItem } from '../js/catalog.js';
import { catalogHints } from '../js/views.js';

const item = {
  tmdbId: 77,
  mediaType: 'movie',
  metadata: {
    title: '雪 / The morning 🎞',
    releaseDate: '2024-02-29',
    genres: [{ id: 16, name: 'Animation' }],
    originalLanguage: 'ja',
    posterPath: '/fixture.jpg',
  },
};

test('catalog search validates every hit and preserves usable matches in a mixed response', async (t) => {
  const bad = [
    null,
    { ...item, tmdbId: 0 },
    { ...item, mediaType: 'tv' },
    { ...item, metadata: { ...item.metadata, releaseDate: '2024-13-01' } },
    { ...item, metadata: { ...item.metadata, genres: 'Animation' } },
    { ...item, metadata: { ...item.metadata, posterPath: 'https://evil.example/a.jpg' } },
    { ...item, metadata: { ...item.metadata, title: 'broken\uD800' } },
    { ...item, metadata: { ...item.metadata, overview: 'x'.repeat(262145) } },
  ];
  let response = { results: [...bad, item] };
  t.mock.method(globalThis, 'fetch', async () => Response.json(response));
  assert.deepEqual(await search('movie', 'morning'), [item]);
  for (const invalid of bad) {
    response = { results: [invalid] };
    await assert.rejects(search('movie', 'morning'), /unreadable response/);
  }
});

test('catalog search deduplicates identities and disambiguates only matching title, year and type', async (t) => {
  const alternate = {
    ...item,
    tmdbId: 78,
    metadata: { ...item.metadata, originalTitle: '朝', releaseDate: '2024-04-01' },
  };
  const remake = { ...item, tmdbId: 79, metadata: { ...item.metadata, releaseDate: '2025-02-28' } };
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ results: [item, alternate, item, remake] })
  );
  const hits = await search('movie', 'morning');
  assert.deepEqual(hits, [item, alternate, remake]);
  const series = { ...item, mediaType: 'tv' };
  const hints = catalogHints([...hits, series]);
  assert.equal(hints.size, 2);
  assert.match(hints.get(hits[0]), /2024/);
  assert.match(hints.get(hits[1]), /朝/);
  assert.equal(fetch.mock.callCount(), 1);
});

test('matching catalog facts fall back to short overviews and finally distinct IDs', () => {
  const same = { ...item, tmdbId: 78 };
  const other = { ...item, tmdbId: 79, metadata: { ...item.metadata, overview: '雪'.repeat(200) } };
  const hints = catalogHints([item, same, other]);
  assert.match(hints.get(item), /TMDB 77/);
  assert.match(hints.get(same), /TMDB 78/);
  assert.match(hints.get(other), /雪…$/);
  assert.ok(hints.get(other).length < 150);
});

test('catalog search distinguishes an empty page from invalid or oversized payloads', async (t) => {
  let response;
  t.mock.method(globalThis, 'fetch', async () => Response.json(response));
  for (response of [null, {}, { results: {} }, { results: Array(21).fill(item) }])
    await assert.rejects(search('movie', 'morning'), /unreadable response/);
  response = { results: [] };
  assert.deepEqual(await search('movie', 'morning'), []);
});

test('details enforce identity and the same metadata contract as search and Discover', async (t) => {
  let response;
  t.mock.method(globalThis, 'fetch', async () => Response.json(response));
  for (response of [
    null,
    { item: { ...item, tmdbId: 78 } },
    { item: { ...item, mediaType: 'tv' } },
    { item: { ...item, metadata: { ...item.metadata, releaseDate: '2025-02-29' } } },
    { item: { ...item, metadata: { ...item.metadata, genres: [null] } } },
  ])
    await assert.rejects(details(item));
  response = { item };
  assert.deepEqual(await details(item), item);
  const series = { ...item, mediaType: 'tv' };
  response = { item: series };
  assert.deepEqual(await details(series), series);
});

test('only supported catalog and genre fields survive; literal markup remains inert text', () => {
  const title = '<img src=x onerror=alert(1)>';
  const source = {
    ...item,
    secret: 'transport-only',
    metadata: {
      ...item.metadata,
      title,
      unknown: true,
      genres: [{ id: 16, name: 'Animation', token: 'transport-only' }],
    },
  };
  assert.deepEqual(validatedItem(source, 'movie'), {
    ...item,
    metadata: { ...item.metadata, title },
  });
});
