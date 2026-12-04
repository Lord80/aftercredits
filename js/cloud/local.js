import { lifecycleEntry } from '../validation.js';
import { accountKey, owner, assertScope } from './scope.js';

import { cacheAt, withEntries, working } from './cache.js';

function currentAccount() {
  assertScope();
  return cacheAt(accountKey(owner));
}
export function journalReady() {
  try {
    return currentAccount().version >= 2;
  } catch {
    return false;
  }
}
export function lifecycleReady() {
  try {
    return currentAccount().version === 3;
  } catch {
    return false;
  }
}
export function accountEntries() {
  return working(currentAccount());
}
export function saveAccountEntries(entries) {
  const before = currentAccount();
  if (before.version === 1 && entries.some((e) => e.cinemaJournal))
    throw new Error('Upgrade the private archive before saving journal entries.');
  if (before.version < 3 && entries.some(lifecycleEntry))
    throw new Error('Upgrade the archive before saving Currently watching.');
  const c = withEntries(before, entries);
  try {
    localStorage.setItem(accountKey(owner), JSON.stringify(c));
  } catch (error) {
    throw new DOMException(
      'This browser could not save the account change. Its previous copy is intact.',
      error.name
    );
  }
  window.dispatchEvent(new Event('cloud-edit'));
}

export async function prepareOfflineShell() {
  if (!('serviceWorker' in navigator)) return;
  try {
    await navigator.serviceWorker.register(new URL('../../offline.js', import.meta.url), {
      type: 'module',
      updateViaCache: 'none',
    });
    const registration = await navigator.serviceWorker.ready;
    registration.active?.postMessage({
      type: 'warm-scenery',
      urls: performance
        .getEntriesByType('resource')
        .map((entry) => entry.name)
        .filter((url) => url.startsWith(registration.scope + 'assets/')),
    });
    window.dispatchEvent(new Event('cloud-state'));
  } catch {
    /* Open tabs retain offline editing even if shell caching is unavailable. */
  }
}
