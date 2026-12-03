import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRoute } from '../js/router.js';

test('routes recognize only public pages and supported sections', () => {
  for (const path of [
    '/library',
    '/library/favorites',
    '/watchlist',
    '/discover',
    '/discover/explore',
    '/insights',
    '/insights/viewing',
    '/account',
    '/account/profile',
    '/account/preferences',
    '/account/data',
    '/account/security',
    '/account/overview',
  ]) {
    const route = parseRoute('#' + path);
    assert.equal(route.path, path);
    assert.equal(route.recovered, false);
  }
  assert.equal(parseRoute('').path, '/library');
  assert.equal(parseRoute('#/discover/').path, '/discover');
});
test('unknown, malformed and nested routes recover without interpreting input', () => {
  for (const hash of [
    '#/settings',
    '#/account/admin',
    '#/discover/explore/nested',
    '#javascript:alert(1)',
    '#/%3Cscript%3E',
    '#//library',
    '#/Library',
    '#/account?token=x',
    '#/constructor',
    '#/__proto__',
    '#/toString',
    '#/hasOwnProperty',
  ]) {
    assert.deepEqual(parseRoute(hash), {
      page: 'library',
      section: '',
      path: '/library',
      recovered: true,
    });
  }
});

test('new archives start in Gallery; existing layout preferences remain intact', async () => {
  const { loadPreferences } = await import('../js/discovery-preferences.js');
  const previous = globalThis.localStorage;
  try {
    let stored = null;
    globalThis.localStorage = { getItem: () => stored };
    assert.equal(loadPreferences().layout, 'gallery');
    for (const layout of ['screening', 'gallery', 'compact']) {
      stored = JSON.stringify({ version: 1, layout });
      assert.equal(loadPreferences().layout, layout);
    }
    stored = '{';
    assert.equal(loadPreferences().layout, 'gallery');
  } finally {
    if (previous === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previous;
  }
});
