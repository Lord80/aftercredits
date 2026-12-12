import { validatedItem } from './catalog.js';
import { enableViewingLifecycle } from './lifecycle-config.js';
import {
  cleanTitle,
  equal,
  validJournal,
  unfinished,
  watching,
  lifecycleEntry,
  validType,
  validEntry,
  legacyEntry,
  identity,
  requireEntries,
} from './validation.js';
import { noteChanges } from './vault-status.js';
export { cleanTitle, titleKey, validRating, validType } from './validation.js';

import { owner, accountKey, assertScope } from './cloud/scope.js';
import { enableCinemaJournal } from './journal-config.js';
let accountStore;
let guestVersion = 2;
export function journalReady() {
  return (
    enableCinemaJournal &&
    Boolean(globalThis.navigator?.locks) &&
    (!owner || accountStore?.journalReady())
  );
}
export function lifecycleReady() {
  return enableViewingLifecycle && journalReady() && (!owner || accountStore?.lifecycleReady());
}
export const STORAGE_KEY = owner ? accountKey(owner) : 'aftercredits.collection.v2';
export const LEGACY_KEY = 'aftercredits.collection.v1';
const temporary = 'Browser storage is unavailable. Changes will last for this tab session.';
let memoryOnly = false;
let items = [];
let notice = '';

function read() {
  if (owner) {
    try {
      items = accountStore.accountEntries();
      notice = '';
    } catch {
      items = [];
      notice = 'The account cache could not be read. Its stored data is protected.';
    }
    return;
  }
  if (memoryOnly) return;
  let raw, legacy;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) legacy = localStorage.getItem(LEGACY_KEY);
  } catch {
    memoryOnly = true;
    notice = temporary;
    return;
  }
  notice = '';
  try {
    let entries;
    if (raw === null) {
      const old = legacy === null ? [] : JSON.parse(legacy);
      if (!Array.isArray(old)) throw new Error();
      entries = old.map(legacyEntry);
    } else {
      const data = JSON.parse(raw);
      if (![2, 3, 4].includes(data?.version) || !Array.isArray(data.entries)) throw new Error();
      guestVersion = data.version;
      entries = data.entries;
    }
    items = entries.filter(validEntry);
    if (items.length !== entries.length) {
      notice =
        'Some records need recovery. Your stored archive is protected. Changes will last for this tab session.';
      memoryOnly = true;
    }
    return raw === null && legacy !== null;
  } catch {
    notice =
      'The saved archive could not be read. Its data is protected. Changes will last for this tab session.';
    memoryOnly = true;
    items = [];
  }
}

export function persistEntries(next) {
  assertScope();
  if (owner) accountStore.saveAccountEntries(next);
  else {
    const hasJournal = next.some((e) => e.cinemaJournal);
    if (hasJournal && guestVersion < 3 && !journalReady())
      throw new Error('Upgrade the journal before saving these titles.');
    const hasLifecycle = next.some(lifecycleEntry);
    if (hasLifecycle && guestVersion < 4 && !lifecycleReady())
      throw new Error('Currently watching requires the upgraded archive.');
    const version = Math.max(guestVersion, hasLifecycle ? 4 : hasJournal ? 3 : 2);
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version, entries: next }));
    guestVersion = version;
  }
}
function write(next, changes = 0, requirePersistence = false) {
  if (owner || requirePersistence) {
    // A batch save clears the draft. Only do that after durable local storage succeeds.
    if (memoryOnly)
      throw new Error('Title not saved. Use the primary save button to keep it only in this tab.');
    try {
      persistEntries(next);
    } catch (error) {
      if (owner || !['QuotaExceededError', 'SecurityError'].includes(error.name)) throw error;
      throw new Error('Could not save in this browser. Check available storage and try again.');
    }
    items = next;
    if (changes) noteChanges(changes);
    return;
  }
  if (next.some(lifecycleEntry) && guestVersion < 4 && !lifecycleReady())
    throw new Error('Currently watching requires the upgraded archive.');
  items = next;
  if (!memoryOnly) {
    try {
      persistEntries(next);
      if (changes) noteChanges(changes);
    } catch {
      memoryOnly = true;
      notice = temporary;
    }
  }
}

export const withLock = (task, options = {}) =>
  navigator.locks
    ? navigator.locks.request(STORAGE_KEY, options, async () => {
        assertScope();
        return task();
      })
    : owner
      ? Promise.reject(
          new Error(
            'Safe account writes require Web Locks. Open the HTTPS site in a current browser.'
          )
        )
      : task();

export async function initialize() {
  if (owner) accountStore = await import('./cloud/local.js');
  // Reading v2 is atomic. Only the legacy copy needs to coordinate with writers.
  if (read() && !memoryOnly) {
    await withLock(() => {
      if (read() && !memoryOnly) write(items);
    });
  }
  return { items, notice };
}

export function snapshot() {
  read();
  return { items, notice };
}

export function changeMovie({
  action,
  id,
  title,
  rating,
  mediaType,
  match,
  originalEntry,
  journal,
  catalogUpdate,
  requirePersistence,
}) {
  return withLock(() => {
    read();
    const existing = items.find((entry) => entry.id === id);
    if (id && !existing) throw new Error('This entry has already been removed.');
    if (existing && originalEntry && !equal(existing, originalEntry))
      throw new Error(
        'This title changed while it was open. Reopen it to review the latest version.'
      );
    if (action === 'delete') {
      write(
        items.filter((entry) => entry.id !== id),
        1
      );
      return;
    }
    if (journal && !journalReady())
      throw new Error('Journal changes are waiting for this archive to finish upgrading.');
    const cleaned = title === undefined && existing ? existing.title : cleanTitle(title ?? '');
    if (!cleaned) throw new Error('Enter a title.');
    if (
      cleaned !== existing?.title &&
      (cleaned.length > 65536 || /[\u0000\uD800-\uDFFF]/u.test(cleaned))
    )
      throw new Error('This title contains invalid text or is too long.');

    const type = existing?.mediaType ?? mediaType;
    let catalogPatch;
    if (catalogUpdate) {
      if (!existing || !originalEntry || !['refresh', 'replace'].includes(catalogUpdate.kind))
        throw new Error('Reopen this entry before changing its catalog details.');
      const checked = validatedItem(catalogUpdate.match, type);
      if (catalogUpdate.kind === 'refresh' && checked.tmdbId !== existing.tmdbId)
        throw new Error('A refresh cannot change the catalog identity.');
      if (catalogUpdate.kind === 'replace' && catalogUpdate.confirmed !== true)
        throw new Error('Confirm the selected catalog match before saving.');
      catalogPatch = { tmdbId: checked.tmdbId, metadata: checked.metadata };
    }
    const tmdbId = catalogPatch
      ? catalogPatch.tmdbId
      : existing
        ? existing.tmdbId
        : (match?.tmdbId ?? null);
    if (
      !validType(type) ||
      (match && (match.mediaType !== type || !Number.isSafeInteger(tmdbId) || tmdbId < 1))
    ) {
      throw new Error('Select a valid movie or TV series.');
    }
    const key = identity({ mediaType: type, tmdbId, title: cleaned });
    const duplicate = items.find((entry) => entry.id !== id && identity(entry) === key);
    if (duplicate) {
      const error = new Error(
        'This title is already in your ' +
          (unfinished(duplicate) ? 'watchlist.' : 'watched collection.')
      );
      error.duplicateId = duplicate.id;
      throw error;
    }
    const patch = {
      ...catalogPatch,
      title: cleaned,
      rating: rating === undefined ? existing?.rating : rating,
    };
    if (journal) {
      if (journal.status === 'watching' && !watching(existing || {}) && !lifecycleReady())
        throw new Error('Currently watching is waiting for the compatible archive upgrade.');
      patch.cinemaJournal = {
        version: 1,
        status: 'watched',
        ...existing?.cinemaJournal,
        ...journal,
      };
      if (journal.status === 'watching') patch.cinemaJournal.version = 2;
      if (!patch.cinemaJournal.watchedOn) delete patch.cinemaJournal.watchedOn;
      if (!patch.cinemaJournal.notes) delete patch.cinemaJournal.notes;
    }
    if (!validJournal({ mediaType: type, ...existing, ...patch }))
      throw new Error(
        'Check the viewing date, note length and rating. Watched titles need a rating from 1 to 10 in half steps.'
      );
    if (existing) {
      const updated = { ...existing, ...patch };
      if (catalogUpdate) requireEntries([updated]);
      if (!equal(existing, updated))
        write(
          items.map((entry) => (entry.id === id ? updated : entry)),
          1
        );
      return id;
    } else {
      const newId =
        globalThis.crypto?.randomUUID?.() ??
        Date.now().toString(36) + Math.random().toString(36).slice(2);
      const entry = {
        id: newId,
        mediaType: type,
        tmdbId,
        metadata: match?.metadata ?? null,
        ...patch,
        added: new Date().toISOString(),
      };
      // Validate the new record before touching storage. Historical reader
      // compatibility stays unchanged; never rewrite or discard older entries.
      requireEntries([entry]);
      write([entry, ...items], 1, requirePersistence);
      return newId;
    }
  });
}

export { selectMovies } from './discovery.js';
