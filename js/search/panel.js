import { localMatches, savedCatalog, catalogCache } from './engine.js';
import { configured, search, details } from '../catalog.js';
import { changeMovie, journalReady, lifecycleReady } from '../collection.js';
import { assertScope } from '../cloud/scope.js';
import { planned, unfinished, viewingLabel, favorite } from '../validation.js';
import { artwork, catalogHints, icon } from '../views.js';
import { showDialog, hideDialog } from '../motion.js';
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};
const button = (label, run, cls = 'text-button') => {
  const b = el('button', cls, label);
  b.type = 'button';
  b.onclick = run;
  return b;
};
const cache = catalogCache();
let dialog, input, local, catalog, announcement, catalogStatus, options, trigger, styles;
let controller,
  timer,
  hits = [],
  saving = false,
  closing = false,
  generation = 0;
function cancel() {
  generation++;
  clearTimeout(timer);
  controller?.abort();
}
export function canLeaveSearch() {
  return !saving;
}
export function leaveSearch() {
  cancel();
  if (dialog?.open) dialog.close();
  hits = [];
  local?.replaceChildren();
  catalog?.replaceChildren();
}
async function close() {
  if (saving || closing) return false;
  closing = true;
  cancel();
  const ticket = generation;
  await hideDialog(dialog, trigger);
  closing = false;
  if (ticket !== generation) return false;
  trigger?.focus({ preventScroll: true });
  return true;
}
async function handoff(item, action) {
  if (saving || closing) return;
  assertScope();
  const current = item.id
    ? options.entries().find((e) => e.id === item.id)
    : savedCatalog(item, options.entries());
  if (item.id && !current) {
    render();
    return;
  }
  if (!(await close())) return;
  assertScope();
  if (action === 'view' && current) options.view(current, trigger);
  else options.log(current || item, trigger);
}
function row(item, external = false, hint) {
  const existing = external ? savedCatalog(item, options.entries()) : item;
  const title = existing?.title || item.metadata.title;
  const r = el('article', 'search-result');
  r.dataset.searchIdentity = existing?.id || item.mediaType + ':' + item.tmdbId;
  if (item.tmdbId) r.dataset.catalogKey = item.mediaType + ':' + item.tmdbId;
  const art = el('div', 'search-print');
  art.append(artwork(item.metadata?.posterPath, 'w185', item.mediaType, title));
  const copy = el('div', 'search-copy');
  const heading = el('h3', '', title);
  const facts = [
    item.mediaType === 'tv' ? 'TV series' : 'Movie',
    item.metadata?.releaseDate?.slice(0, 4),
  ];
  if (existing)
    facts.push(
      unfinished(existing)
        ? viewingLabel(existing)
        : 'Watched · ' + existing.rating.toFixed(1) + '/10'
    );
  if (existing && favorite(existing)) facts.push('Favorite');
  copy.append(heading, el('p', '', facts.filter(Boolean).join(' · ')));
  if (hint) copy.append(el('small', 'match-hint', hint));
  else if (item.metadata?.originalTitle && item.metadata.originalTitle !== title)
    copy.append(el('small', '', item.metadata.originalTitle));
  const actions = el('div', 'search-actions');
  if (existing) {
    if (planned(existing) && existing.mediaType === 'tv' && lifecycleReady())
      actions.append(
        button('Start watching', async (event) => {
          await options.start(existing, event.currentTarget);
          render();
        })
      );
    actions.append(button('View title', () => handoff(existing, 'view')));
    if (
      unfinished(existing) &&
      journalReady() &&
      !(planned(existing) && existing.mediaType === 'tv' && lifecycleReady())
    )
      actions.append(button('Mark as watched', () => handoff(existing, 'watched')));
  } else {
    const save = button('Watch later', () => saveLater(item));
    save.disabled = saving || !journalReady();
    actions.append(
      save,
      button('Watched', () => handoff(item, 'watched'))
    );
  }
  r.append(art, copy, actions);
  return r;
}
function render() {
  if (!dialog?.open) return;
  assertScope();
  const active = document.activeElement;
  const identity = active.closest?.('[data-search-identity]')?.dataset.searchIdentity;
  const label = active.textContent;
  const found = localMatches(options.entries(), input.value);
  local.replaceChildren(...found.entries.map((e) => row(e)));
  announcement.textContent = found.total
    ? found.total +
      ' saved ' +
      (found.total === 1 ? 'title' : 'titles') +
      (found.total > 12 ? ' · showing the first 12' : '')
    : 'No saved titles match.';
  if (!found.total)
    local.append(
      el(
        'p',
        'search-empty',
        input.value
          ? 'Try another title, or browse the catalog below.'
          : 'Your saved titles will appear here.'
      )
    );
  const hints = catalogHints(hits);
  catalog.replaceChildren(...hits.map((e) => row(e, true, hints.get(e))));
  if (identity) {
    const result = [...dialog.querySelectorAll('[data-search-identity]')].find(
      (e) => e.dataset.searchIdentity === identity
    );
    const controls = [...(result?.querySelectorAll('button') || [])];
    (controls.find((b) => b.textContent === label) || controls[0])?.focus({ preventScroll: true });
  }
}
function schedule() {
  cancel();
  hits = [];
  render();
  const term = input.value.trim();
  if (term.length < 2) {
    catalogStatus.textContent = 'Enter at least two characters to search TMDB.';
    return;
  }
  if (!configured) {
    catalogStatus.textContent =
      'Catalog search is not connected. Your saved titles are searchable above.';
    return;
  }
  if (!navigator.onLine) {
    catalogStatus.textContent =
      'Offline · search your saved titles above. Catalog search needs a connection.';
    return;
  }
  const remembered = cache.get(term);
  if (remembered) {
    hits = remembered;
    catalogStatus.textContent = hits.length
      ? 'Matching movies and series · TMDB'
      : 'No catalog matches.';
    render();
    return;
  }
  const ticket = generation;
  controller = new AbortController();
  const signal = controller.signal;
  catalogStatus.textContent = 'Searching TMDB…';
  timer = setTimeout(async () => {
    const replies = await Promise.allSettled(
      ['movie', 'tv'].map((type) => search(type, term, signal))
    );
    if (signal.aborted || ticket !== generation || !dialog.open) return;
    assertScope();
    const ok = replies.filter((r) => r.status === 'fulfilled');
    // Interleave media types so movies cannot crowd out series; bound the DOM to 12.
    const groups = ok.map((r) => r.value.slice(0, 6));
    hits = Array.from({ length: 6 }, (_, i) => groups.map((g) => g[i]).filter(Boolean)).flat();
    if (ok.length === 2) cache.put(term, hits);
    catalogStatus.textContent =
      ok.length === 0
        ? 'Catalog search is unavailable. Your local results are unaffected.'
        : ok.length === 1
          ? 'Some catalog results are unavailable.'
          : hits.length
            ? 'Matching movies and series · TMDB'
            : 'No catalog matches. Try another title.';
    if (ok.length < 2) catalogStatus.append(' ', button('Retry', schedule));
    render();
  }, 300);
}
async function saveLater(item) {
  if (saving) return;
  assertScope();
  if (savedCatalog(item, options.entries())) {
    render();
    return;
  }
  saving = true;
  input.disabled = true;
  cancel();
  controller = new AbortController();
  const signal = controller.signal;
  render();
  catalogStatus.textContent = 'Saving to your watchlist…';
  try {
    let match = item;
    if (navigator.onLine) {
      try {
        match = await details(item, signal);
      } catch {
        /* Validated summary remains usable. */
      }
    }
    if (signal.aborted) return;
    assertScope();
    await changeMovie({
      title: match.metadata.title,
      mediaType: match.mediaType,
      match,
      rating: null,
      journal: { status: 'planned' },
    });
    options.changed();
    catalogStatus.textContent = 'Saved to your watchlist.';
  } catch (error) {
    catalogStatus.textContent = error.duplicateId ? 'This title is already saved.' : error.message;
  } finally {
    saving = false;
    input.disabled = false;
    render();
    [...catalog.children]
      .find((e) => e.dataset.catalogKey === item.mediaType + ':' + item.tmdbId)
      ?.querySelector('button')
      ?.focus({ preventScroll: true });
  }
}
function mount() {
  dialog = el('dialog', 'search-window glass-sheet');
  dialog.id = 'global-search';
  dialog.setAttribute('aria-labelledby', 'global-search-heading');
  const header = el('header', 'search-header');
  header.append(el('h2', '', 'Find a story.'));
  header.firstChild.id = 'global-search-heading';
  header.append(button('Close', close));
  const field = el('label', 'search-field');
  field.append(icon('search'), el('span', 'sr-only', 'Search your archive and TMDB'));
  input = el('input');
  input.type = 'search';
  input.id = 'global-query';
  input.maxLength = 160;
  input.autocomplete = 'off';
  input.placeholder = 'A title, in any language…';
  input.oninput = schedule;
  input.onkeydown = (event) => {
    // A native search field otherwise consumes Escape to clear its text first.
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      dialog.querySelector('.search-result button')?.focus();
    }
  };
  field.append(input);
  const scroll = el('div', 'search-scroll');
  const archive = el('section');
  archive.setAttribute('aria-labelledby', 'search-archive-heading');
  const archiveHeading = el('h3', 'search-section-heading', 'Your archive');
  archiveHeading.id = 'search-archive-heading';
  announcement = el('p', 'search-status');
  announcement.setAttribute('role', 'status');
  local = el('div', 'search-results');
  local.id = 'search-local';
  archive.append(archiveHeading, announcement, local);
  const external = el('section');
  external.setAttribute('aria-labelledby', 'search-catalog-heading');
  const catalogHeading = el('h3', 'search-section-heading', 'TMDB catalog');
  catalogHeading.id = 'search-catalog-heading';
  catalogStatus = el('p', 'search-status');
  catalogStatus.setAttribute('role', 'status');
  catalog = el('div', 'search-results');
  catalog.id = 'search-catalog';
  external.append(catalogHeading, catalogStatus, catalog);
  scroll.append(archive, external);
  dialog.append(header, field, scroll);
  dialog.oncancel = (event) => {
    event.preventDefault();
    close();
  };
  document.body.append(dialog);
  window.addEventListener('archive-updated', () => {
    if (dialog.open) render();
  });
  window.addEventListener('offline', () => {
    if (dialog.open && !saving) schedule();
  });
  window.addEventListener('online', () => {
    if (dialog.open && !saving) schedule();
  });
}
export async function openSearch(opener, callbacks) {
  const ticket = ++generation;
  if (!styles)
    styles = new Promise((resolve, reject) => {
      const link = el('link');
      link.rel = 'stylesheet';
      link.href = new URL('../../css/search.css', import.meta.url);
      link.onload = resolve;
      link.onerror = () => {
        link.remove();
        styles = null;
        reject(Error('Search could not open. Try again.'));
      };
      document.head.append(link);
    });
  await styles;
  if (ticket !== generation) return;
  assertScope();
  if (!dialog) mount();
  if (dialog.open || closing) return;
  options = callbacks;
  trigger = opener;
  input.value = '';
  hits = [];
  showDialog(dialog, opener);
  schedule();
  input.focus({ preventScroll: true });
}
