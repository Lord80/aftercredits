import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.mjs';
import { discoveryTarget } from '../worker/discover.mjs';
const origin = 'https://journal.example';
const env = {
  ALLOWED_ORIGINS: origin,
  TMDB_READ_TOKEN: 'test-only',
  CATALOG_LIMITER: { limit: async () => ({ success: true }) },
};
const call = (query, bindings = env, signal) =>
  worker.fetch(
    new Request('https://worker.example' + query, {
      headers: { Origin: origin, 'CF-Connecting-IP': '192.0.2.1' },
      signal,
    }),
    bindings
  );
const raw = {
  id: 42,
  title: 'Movie fixture',
  name: 'Series fixture',
  genre_ids: [16],
  release_date: '2021-04-01',
  first_air_date: '2021-04-01',
  vote_average: 8.2,
  vote_count: 1234,
  adult: false,
};
test('discovery allows only bounded parameters and correctly maps each media release field', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ results: [raw], total_pages: 800 })
  );
  for (const query of [
    'type=movie&url=https://evil.example',
    'type=movie&page=6',
    'type=movie&page=01',
    'type=movie&genre=10759',
    'type=movie&genre=18,16,35',
    'type=movie&genre=18,18',
    'type=tv&language=xx',
    'type=tv&period=1995',
    'type=tv&type=movie',
    'type=tv&language=ja&language=en',
  ])
    assert.equal((await call('/discover?' + query)).status, 400, query);
  assert.equal(fetch.mock.callCount(), 0);
  for (const type of ['movie', 'tv']) {
    const reply = await call('/discover?type=' + type + '&genre=16&language=ja&period=1990&page=2');
    assert.equal(reply.status, 200);
    const data = await reply.json();
    assert.equal(data.pages, 5);
    assert.equal(data.page, 2);
    assert.equal(data.results[0].metadata.genres[0].name, 'Animation');
    assert.deepEqual(data.results[0].quality, { average: 8.2, votes: 1234 });
    const [url, opts] = fetch.mock.calls.at(-1).arguments;
    assert.equal(url.origin, 'https://api.themoviedb.org');
    assert.equal(url.pathname, '/3/discover/' + type);
    assert.equal(url.searchParams.get('with_original_language'), 'ja');
    assert.equal(opts.redirect, 'manual');
    assert.equal(opts.headers.Authorization, 'Bearer test-only');
    assert.equal(
      url.searchParams.get((type === 'movie' ? 'primary_release_date' : 'first_air_date') + '.gte'),
      '1990-01-01'
    );
    assert.ok(!JSON.stringify(data).includes('test-only'));
  }
  const bounded = discoveryTarget(new URLSearchParams('type=movie&period=2020'), '2026-11-30');
  assert.equal(bounded.searchParams.get('primary_release_date.lte'), '2026-11-30');
});
test('CORS is insufficient, Discover requires the limiter and errors are never publicly cached', async (t) => {
  const upstream = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ results: [raw], total_pages: 1 })
  );
  const missing = { ...env };
  delete missing.CATALOG_LIMITER;
  assert.equal((await call('/discover?type=movie', missing)).status, 503);
  const throttled = await call('/discover?type=movie', {
    ...env,
    CATALOG_LIMITER: { limit: async () => ({ success: false }) },
  });
  assert.equal(throttled.status, 429);
  assert.equal(throttled.headers.get('Retry-After'), '60');
  assert.equal(throttled.headers.get('Cache-Control'), 'no-store');
  assert.equal(upstream.mock.callCount(), 0);
});
test('public caching canonicalizes genre order, varies CORS per request and caches only valid success', async (t) => {
  const old = globalThis.caches,
    store = new Map();
  globalThis.caches = {
    default: {
      match: async (req) => store.get(req.url)?.clone(),
      put: async (req, res) => {
        assert.equal(res.headers.get('Access-Control-Allow-Origin'), null);
        store.set(req.url, res);
      },
    },
  };
  t.after(() => {
    if (old) globalThis.caches = old;
    else delete globalThis.caches;
  });
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ results: [raw], total_pages: 1 })
  );
  const first = await call('/discover?type=movie&genre=18,16');
  assert.equal(first.headers.get('Cache-Control'), 'public, max-age=300');
  await call('/discover?genre=16,18&type=movie');
  assert.equal(fetch.mock.callCount(), 1);
  const other = 'https://another.example';
  const response = await worker.fetch(
    new Request('https://worker.example/discover?genre=16,18&type=movie', {
      headers: { Origin: other },
    }),
    { ...env, ALLOWED_ORIGINS: origin + ',' + other }
  );
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), other);
  assert.equal(fetch.mock.callCount(), 1);
});
test('redirects, bad upstream bodies and oversized responses fail without forwarding secrets', async (t) => {
  let current = () =>
    new Response(null, { status: 302, headers: { Location: 'https://evil.example' } });
  t.mock.method(globalThis, 'fetch', async () => current());
  for (const make of [
    () => new Response(null, { status: 302 }),
    () => Response.json({ bad: [] }),
    () => new Response('x'.repeat(1024 * 1024 + 1)),
  ]) {
    current = make;
    const response = await call('/discover?type=movie');
    assert.ok(response.status >= 500);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
  }
});
test('caller cancellation reaches upstream and concurrent work is capped', async (t) => {
  let entered;
  const start = new Promise((resolve) => (entered = resolve));
  t.mock.method(globalThis, 'fetch', async (_, opts) => {
    entered();
    return new Promise((resolve, reject) =>
      opts.signal.addEventListener('abort', () => reject(Error('aborted')), { once: true })
    );
  });
  const controller = new AbortController();
  const task = call('/discover?type=movie', env, controller.signal);
  await start;
  controller.abort();
  assert.equal((await task).status, 503);
  const pending = [];
  t.mock.method(
    globalThis,
    'fetch',
    () =>
      new Promise((resolve) =>
        pending.push(() => resolve(Response.json({ results: [raw], total_pages: 1 })))
      )
  );
  const tasks = Array.from({ length: 12 }, () => call('/discover?type=movie'));
  while (pending.length < 12) await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal((await call('/discover?type=movie')).status, 503);
  pending.forEach((f) => f());
  await Promise.all(tasks);
});

test('the browser-editor bundle preserves the source contract', async (t) => {
  const bundled = (await import('../docs/phase-5a/worker-bundle.mjs')).default;
  t.mock.method(globalThis, 'fetch', async () => Response.json({ results: [raw], total_pages: 2 }));
  const request = new Request('https://worker.example/discover?type=movie', {
    headers: { Origin: origin },
  });
  assert.deepEqual(
    await (await bundled.fetch(request.clone(), env)).json(),
    await (await worker.fetch(request.clone(), env)).json()
  );
  assert.equal(
    (
      await bundled.fetch(
        new Request('https://worker.example/discover?type=movie&page=99', {
          headers: { Origin: origin },
        }),
        env
      )
    ).status,
    400
  );
});
