import { configured, details, imageUrl, validatedItem } from '../catalog.js';
import { artwork, icon, presentDetails } from '../views.js';
import { changeMovie, journalReady, lifecycleReady } from '../collection.js';
import { assertScope } from '../cloud/scope.js';
import { planned, unfinished } from '../validation.js';
import { arrive, timing, showDialog, hideDialog } from '../motion.js';
import { genres, languages, periods } from '../../worker/options.mjs';
import { taste, rank, retrievalPlan, catalogKey } from './engine.js';
import { discover } from './catalog.js';
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};
const button = (label, run, cls = 'button secondary') => {
  const b = el('button', cls, label);
  b.type = 'button';
  b.onclick = run;
  return b;
};
let activation = 0;
let preview,
  previewTrigger,
  previewClosing = false;
let dialog, body, status, controls, options, controller, detailController, styleReady, model;
let mode = 'you',
  type = 'movie',
  page = 1,
  pages = 1,
  filters = { genre: '', language: '', period: '' },
  pool = [],
  selected = null,
  selectedReason = '',
  full = new Map();
let loading = false,
  partial = false,
  failure = '',
  saving = '',
  selectionFocus = '',
  selectionControl = 'open',
  lastSignature = '';
const inputs = {};
function styles() {
  if (styleReady) return styleReady;
  return (styleReady = new Promise((resolve, reject) => {
    const l = el('link');
    l.rel = 'stylesheet';
    l.href = new URL('../../css/discover.css', import.meta.url);
    l.onload = resolve;
    l.onerror = () => {
      styleReady = null;
      l.remove();
      reject(Error('Styles unavailable.'));
    };
    document.head.append(l);
  }));
}
const failedDetails = new Map();
function noteDetailFailure(key) {
  if (failedDetails.size >= 40) failedDetails.delete(failedDetails.keys().next().value);
  failedDetails.set(key, Date.now());
}
function rememberDetails(item) {
  const key = catalogKey(item);
  if (full.size >= 40 && !full.has(key)) full.delete(full.keys().next().value);
  full.set(key, item);
  failedDetails.delete(key);
}
function saved(item) {
  return options.entries().find((e) => e.tmdbId === item.tmdbId && e.mediaType === item.mediaType);
}
function announce(text) {
  status.textContent = text;
  const live = preview?.querySelector('.discover-preview-status');
  if (live) live.textContent = text;
}
export function leaveDiscover() {
  activation++;
  controller?.abort();
  detailController?.abort();
  loading = false;
  if (preview?.open) preview.close();
  if (dialog) dialog.hidden = true;
}
function subtitle(item) {
  return [
    item.metadata.releaseDate?.slice(0, 4),
    item.mediaType === 'movie' ? 'Movie' : 'TV series',
    item.metadata.genres
      ?.slice(0, 2)
      .map((g) => g.name)
      .filter(Boolean)
      .join(' / '),
  ]
    .filter(Boolean)
    .join(' · ');
}
function refreshProfile() {
  const entries = options.entries();
  const signature =
    type +
    '|' +
    String(journalReady()) +
    JSON.stringify(
      entries.map((e) => [
        e.id,
        e.tmdbId,
        e.mediaType,
        e.rating,
        e.cinemaJournal?.status,
        e.cinemaJournal?.favorite,
        e.metadata?.genres,
        e.metadata?.originalLanguage,
        e.metadata?.releaseDate,
      ])
    );
  if (signature === lastSignature) return entries;
  model = taste(entries, type);
  lastSignature = signature;
  if (selected) {
    selectedReason = saved(selected)
      ? 'This title is now in your collection.'
      : rank(
          [pool.find((item) => catalogKey(item) === catalogKey(selected)) || selected],
          entries,
          model,
          { personal: mode === 'you' }
        )[0]?.reason.text || '';
  }
  return entries;
}
async function load() {
  if (dialog.hidden) return;
  controller?.abort();
  detailController?.abort();
  selected = null;
  updateControls();
  pool = [];
  failure = '';
  partial = false;
  loading = true;
  controller = new AbortController();
  const signal = controller.signal;
  try {
    assertScope();
    refreshProfile();
    render();
    body.scrollTop = 0;
    if (!configured)
      throw Error('Catalog discovery is not connected yet. Your collection is available as usual.');
    if (!navigator.onLine)
      throw Error('You’re offline. Your saved collection and Tonight’s Pick are still available.');
    const plan = mode === 'you' ? retrievalPlan(model) : [filters];
    const replies = await Promise.allSettled(
      plan.map((params) => discover({ type, ...params, page: String(page) }, signal))
    );
    if (signal.aborted) return;
    assertScope();
    const ok = replies.filter((r) => r.status === 'fulfilled').map((r) => r.value);
    if (!ok.length)
      throw Error(
        'Discover is unavailable right now. Please try again shortly. Your collection is unaffected.'
      );
    partial = ok.length < replies.length;
    pool = ok.flatMap((r) => r.results);
    pages = Math.max(...ok.map((r) => r.pages));
    refreshProfile();
  } catch (error) {
    if (signal.aborted) return;
    failure = error.message;
  } finally {
    if (!signal.aborted) {
      loading = false;
      render();
      arrive(
        body.querySelector('.discover-feature'),
        { translate: '0 14px', scale: 0.985 },
        { duration: timing.travel }
      );
      announce(
        failure || (partial ? 'A partial catalog selection is available.' : 'Selection ready.')
      );
    }
  }
}
function chooseMode(next) {
  if (mode === next && !selected) return;
  options.navigate(next);
}
function updateControls() {
  for (const tab of dialog.querySelectorAll('[data-discover-tab]'))
    tab.setAttribute('aria-pressed', String(tab.dataset.discoverTab === mode));
  for (const key of ['genre', 'language', 'period'])
    inputs[key].parentElement.hidden = mode === 'you';
  inputs.type.parentElement.hidden = false;
  inputs.genre.replaceChildren(
    new Option('Every genre', ''),
    ...genres[type].map(([v, label]) => new Option(label, String(v)))
  );
  inputs.genre.value = filters.genre;
}
function saveButton(item) {
  const existing = saved(item),
    pending = saving === catalogKey(item);
  const b = button(
    existing
      ? unfinished(existing)
        ? planned(existing) && existing.mediaType === 'tv' && lifecycleReady()
          ? 'Start watching'
          : 'Mark as watched'
        : 'Already watched'
      : pending
        ? 'Saving…'
        : 'Watch later',
    () => {
      const current = saved(item);
      return current
        ? planned(current) && current.mediaType === 'tv' && lifecycleReady()
          ? options.start(current, b)
          : unfinished(current)
            ? logTitle(item)
            : viewSaved(current)
        : save(item);
    },
    'button primary discover-save'
  );
  b.dataset.save = catalogKey(item);
  b.setAttribute(
    'aria-label',
    existing
      ? (unfinished(existing) ? 'Update viewing status: ' : 'View saved ') + existing.title
      : 'Save ' + item.metadata.title + ' to watchlist'
  );
  b.disabled = pending || (!existing && (!journalReady() || !!saving));
  return b;
}
function logTitle(item, caller = document.activeElement) {
  if (saving) return;
  assertScope();
  detailController?.abort();
  const trigger = preview.open ? previewTrigger : caller;
  if (preview.open) preview.close();
  selected = null;
  render();
  options.log(
    full.get(catalogKey(item)) || item,
    trigger?.isConnected ? trigger : document.getElementById('discover-open')
  );
}
function watchedButton(item) {
  const b = button(
    'Watched',
    (event) => logTitle(item, event.currentTarget),
    'text-button discover-watched'
  );
  b.setAttribute('aria-label', 'Log watched ' + item.metadata.title);
  b.disabled = !!saving;
  return b;
}
function viewSaved(entry) {
  assertScope();
  const opener = preview.open ? previewTrigger : document.activeElement;
  if (preview.open) preview.close();
  selected = null;
  render();
  options.view(entry, opener);
}
async function save(item) {
  if (saving) return;
  assertScope();
  const existing = saved(item);
  if (existing) {
    announce('This title is already saved.');
    render();
    return;
  }
  const savePosition = [...body.querySelectorAll('[data-catalog]')].findIndex(
    (n) => n.dataset.catalog === catalogKey(item)
  );
  saving = catalogKey(item);
  render();
  announce('Adding to your watchlist…');
  const controllerAtSave = new AbortController();
  detailController?.abort();
  detailController = controllerAtSave;
  let brief = Date.now() - (failedDetails.get(saving) || 0) < 30000;
  try {
    let match = full.get(saving) || item;
    if (!full.has(saving) && navigator.onLine && !brief) {
      try {
        match = validatedItem(await details(item, controllerAtSave.signal), item.mediaType);
        rememberDetails(match);
      } catch {
        brief = true;
        if (!controllerAtSave.signal.aborted) noteDetailFailure(saving);
      }
    }
    if (controllerAtSave.signal.aborted) return;
    assertScope();
    // The existing locked mutation path owns duplicate checks, durability and synchronization.
    await changeMovie({
      title: match.metadata.title,
      mediaType: match.mediaType,
      match,
      rating: null,
      journal: { status: 'planned' },
    });
    options.changed();
    announce(
      'Added to your watchlist.' +
        (brief ? ' Full details were unavailable; the catalog summary was saved.' : '')
    );
  } catch (error) {
    if (!controllerAtSave.signal.aborted)
      announce(error.duplicateId ? 'This title was just saved in your collection.' : error.message);
  } finally {
    saving = '';
    if (!dialog.hidden) {
      refreshProfile();
      render();
      const prints = [...body.querySelectorAll('[data-catalog]')];
      const target =
        body.querySelector('[data-save="' + catalogKey(item) + '"]') ||
        prints[Math.min(Math.max(savePosition, 0), prints.length - 1)]?.querySelector('button') ||
        body.querySelector('button');
      target?.focus({ preventScroll: true });
    }
  }
}
async function project(item, reason, caller) {
  if (saving) return;
  detailController?.abort();
  previewTrigger = caller || document.activeElement;
  selected = full.get(catalogKey(item)) || item;
  selectedReason = reason;
  selectionFocus = catalogKey(item);
  selectionControl = caller?.dataset.preview ? 'preview' : 'open';
  updateControls();
  render();
  body.scrollTop = 0;
  arrive(
    preview.querySelector('.discover-projection'),
    { translate: '0 10px', scale: 0.99 },
    { duration: timing.travel }
  );
  preview.querySelector('.discover-back')?.focus({ preventScroll: true });
  if (full.has(catalogKey(item)) || !navigator.onLine) {
    announce(
      navigator.onLine ? 'Title details ready.' : 'Offline · showing cached title information.'
    );
    return;
  }
  detailController = new AbortController();
  const signal = detailController.signal;
  announce('Loading title details…');
  try {
    const checked = validatedItem(await details(item, signal), item.mediaType);
    if (signal.aborted || dialog.hidden) return;
    assertScope();
    rememberDetails(checked);
    selected = checked;
    render();
    announce('Title details ready.');
  } catch {
    if (!signal.aborted) {
      noteDetailFailure(catalogKey(item));
      announce('Full details are unavailable. You can still save this catalog summary.');
    }
  }
}
async function back() {
  if (previewClosing) return;
  previewClosing = true;
  detailController?.abort();
  const ticket = activation;
  await hideDialog(preview, previewTrigger);
  previewClosing = false;
  if (ticket !== activation || dialog.hidden) return;
  selected = null;
  updateControls();
  render();
  announce(
    navigator.onLine
      ? partial
        ? 'A partial catalog selection is available.'
        : 'Selection ready.'
      : 'Offline · showing your cached selection.'
  );
  body
    .querySelector('[data-' + selectionControl + '="' + selectionFocus + '"]')
    ?.focus({ preventScroll: true });
}
function projection() {
  const backButton = button('Close title', back, 'text-button discover-back');
  preview.replaceChildren(backButton);
  const pane = el('article', 'discover-projection');
  pane.append(el('div', 'detail-hero'));
  const poster = el('div', 'discover-project-poster');
  poster.id = 'discover-title-poster';
  const sheet = el('div', 'discover-project-sheet'),
    heading = el('header', 'detail-heading');
  for (const [tag, field] of [
    ['p', 'type'],
    ['h2', 'title'],
    ['p', 'original'],
  ]) {
    const node = el(tag);
    node.id = 'discover-title-' + field;
    heading.append(node);
  }
  const copy = el('p');
  copy.id = 'discover-title-description';
  const facts = el('dl');
  facts.id = 'discover-title-facts';
  const personal = el('div');
  personal.id = 'discover-title-personal';
  personal.append(el('span', 'field-label'));
  const rating = el('span', 'detail-rating'),
    score = el('span');
  score.id = 'discover-title-score';
  rating.append(score);
  personal.append(rating);
  const added = el('time');
  added.id = 'discover-title-added';
  personal.append(added);
  const actions = el('div', 'discover-actions');
  actions.append(saveButton(selected));
  if (!saved(selected)) actions.append(watchedButton(selected));
  sheet.append(heading, el('p', 'discover-reason', selectedReason), copy, facts, personal, actions);
  pane.append(poster, sheet);
  preview.append(pane);
  const live = el('p', 'discover-preview-status', status.textContent);
  live.setAttribute('role', 'status');
  preview.append(live);
  presentDetails(
    pane,
    { ...selected, title: selected.metadata.title, rating: null },
    { prefix: 'discover-title', catalog: true }
  );
}
function card(row, index) {
  const { item, reason } = row,
    featured = index === 0,
    section = el('article', featured ? 'discover-feature' : 'discover-print');
  section.dataset.catalog = catalogKey(item);
  if (featured) {
    const src = imageUrl(item.metadata.backdropPath, 'w780');
    if (src) {
      const image = new Image();
      image.className = 'discover-light';
      image.alt = '';
      image.decoding = 'async';
      image.src = src;
      image.onerror = () => image.remove();
      section.append(image);
    }
  }
  const open = button('', () => project(item, reason.text, open), 'discover-poster');
  open.dataset.open = catalogKey(item);
  open.setAttribute('aria-label', 'View ' + item.metadata.title);
  open.append(
    artwork(
      item.metadata.posterPath,
      'w342',
      item.mediaType,
      item.metadata.title,
      featured ? 'eager' : 'lazy'
    )
  );
  const copy = el('div', 'discover-caption');
  copy.append(
    el('p', 'discover-meta', featured ? 'THE FEATURE / ' + subtitle(item) : subtitle(item)),
    el(featured ? 'h2' : 'h3', '', item.metadata.title),
    el('p', 'discover-reason', reason.text)
  );
  if (featured)
    copy.append(
      el(
        'p',
        'discover-overview',
        item.metadata.overview || 'Open this title for available catalog details.'
      )
    );
  const actions = el('div', 'discover-actions');
  actions.append(saveButton(item));
  if (featured) {
    actions.append(watchedButton(item));
    const view = button(
      'View title',
      (event) => project(item, reason.text, event.currentTarget),
      'text-button'
    );
    view.dataset.preview = catalogKey(item);
    actions.append(view);
  }
  copy.append(actions);
  section.append(open, copy);
  return section;
}
function render() {
  if (!dialog || dialog.hidden) return;
  const active = document.activeElement,
    focusKey = active?.dataset.save || active?.dataset.open,
    backFocused = active?.classList.contains('discover-back');
  const scroll = body.scrollTop;
  if (selected) {
    const hadFocus = preview?.contains(active);
    projection();
    if (!preview.open) showDialog(preview, previewTrigger);
    if (hadFocus)
      (
        (backFocused
          ? preview.querySelector('.discover-back')
          : preview.querySelector('[data-save]')) || preview.querySelector('button')
      )?.focus({ preventScroll: true });
    return;
  }
  body.replaceChildren();
  {
    const intro = el('header', 'discover-intro');
    intro.append(
      el(
        'p',
        'discover-eyebrow',
        mode === 'you' && model?.ready
          ? 'CHOSEN WITH YOUR TASTE IN MIND'
          : mode === 'you'
            ? 'A FIRST LOOK / NOT PERSONALIZED'
            : 'EXPLORE / A DIFFERENT DIRECTION'
      ),
      el('span', 'sr-only', mode === 'you' ? 'For You' : 'Explore')
    );
    const copy =
      mode === 'you'
        ? model?.ready
          ? 'Your ratings and Hall of Fame guide a small selection. A few discoveries leave room for the unexpected.'
          : 'A selection from the wider catalog. Personal choices begin after five watched ' +
            (type === 'movie' ? 'movies' : 'series') +
            ' and a supported taste signal.'
        : 'Follow a genre, a language or another era. Your saved titles stay out of the selection.';
    intro.append(el('p', '', copy));
    body.append(intro);
    if (loading || failure) {
      const empty = el('section', 'discover-empty');
      empty.setAttribute('aria-busy', String(loading));
      empty.append(
        el('span', 'discover-orbit', loading ? '✦' : '○'),
        el('h3', '', loading ? 'Finding the next frame…' : 'A pause between screenings.'),
        el('p', '', failure || 'Gathering a small selection from TMDB.')
      );
      if (!loading) empty.append(button('Try again', load));
      body.append(empty);
    } else {
      const rows = rank(pool, options.entries(), model, { personal: mode === 'you' });
      if (rows.length) {
        body.append(card(rows[0], 0));
        if (rows.length > 1) {
          body.append(el('p', 'discover-eyebrow discover-program', 'ALSO IN THE PROGRAM'));
          const strip = el('div', 'discover-program-list');
          rows.slice(1).forEach((row, i) => strip.append(card(row, i + 1)));
          body.append(strip);
        }
      } else {
        const empty = el('section', 'discover-empty');
        empty.append(
          el('h3', '', 'A little further afield.'),
          el(
            'p',
            '',
            pool.length
              ? 'These catalog titles are already in your collection. Try another section or another selection.'
              : 'No titles meet this selection. Try another genre, language or release period.'
          )
        );
        if (mode === 'explore')
          empty.append(
            button('Reset selection', () => {
              filters = { genre: '', language: '', period: '' };
              for (const k of Object.keys(filters)) inputs[k].value = '';
              page = 1;
              load();
            })
          );
        body.append(empty);
      }
      const tail = el('footer', 'discover-tail');
      if (partial)
        tail.append(
          el(
            'p',
            '',
            'Some catalog requests were unavailable. This selection uses the results that arrived.'
          )
        );
      if (mode === 'explore')
        tail.append(
          el('p', '', 'Selection ' + page + ' of ' + pages + ' · ' + rows.length + ' titles shown.')
        );
      if (mode === 'explore' && page < pages)
        tail.append(
          button('More titles', () => {
            page++;
            load();
          })
        );
      if (mode === 'you') {
        const why = el('details');
        why.append(
          el('summary', '', 'How these picks work'),
          el(
            'p',
            '',
            'Ranking happens on this device. Ratings and explicit favorites inform genre, original-language and release-era interests. Audience ratings, available metadata and variety also influence the selection. Watched and watchlisted catalog titles are excluded. TMDB supplies a limited candidate pool, so this is a selection, not the entire catalog.'
          )
        );
        tail.append(why);
      }
      if (!journalReady())
        tail.append(
          el('p', '', 'Watchlist saving will be available when this archive finishes connecting.')
        );
      body.append(tail);
    }
  }
  body.scrollTop = scroll;
  if (backFocused) body.querySelector('.discover-back')?.focus({ preventScroll: true });
  else if (focusKey)
    body
      .querySelector('[data-save="' + focusKey + '"], [data-open="' + focusKey + '"]')
      ?.focus({ preventScroll: true });
}
export function updateDiscover() {
  if (!dialog || dialog.hidden || saving || !options) return;
  try {
    assertScope();
    const prior = lastSignature;
    refreshProfile();
    if (prior !== lastSignature && !loading) render();
  } catch {
    controller?.abort();
    detailController?.abort();
    pool = [];
    selected = null;
    failure = 'This archive needs attention before recommendations can be shown.';
    loading = false;
    render();
  }
}
function mount() {
  dialog = el('section', 'discover-window route-view');
  dialog.hidden = true;
  dialog.id = 'discover-dialog';
  dialog.setAttribute('aria-label', 'Discover');
  const masthead = el('header', 'page-masthead discover-masthead');
  const title = el('h1', '', 'Find your next story.');
  title.tabIndex = -1;
  title.id = 'discover-heading';
  masthead.append(el('p', 'page-eyebrow', 'BEYOND YOUR LIBRARY'), title);
  const header = el('header', 'discover-bar'),
    brand = el('span', 'discover-brand');
  brand.append(icon('discover-icon'), 'Discover');
  const tabs = el('nav', 'discover-tabs');
  tabs.setAttribute('aria-label', 'Discover sections');
  for (const [key, label] of [
    ['you', 'For You'],
    ['explore', 'Explore'],
  ]) {
    const b = button(label, () => chooseMode(key), 'text-button');
    b.dataset.discoverTab = key;
    tabs.append(b);
  }
  header.append(tabs);
  controls = el('div', 'discover-controls');
  for (const [key, label, values] of [
    [
      'type',
      'Screening',
      [
        ['movie', 'Movies'],
        ['tv', 'TV series'],
      ],
    ],
    ['genre', 'Genre', [['', 'Every genre']]],
    ['language', 'Original language', [['', 'Any language'], ...languages]],
    ['period', 'Release period', [['', 'Any era'], ...periods.map((p) => [p, p + 's'])]],
  ]) {
    const field = el('label', '', label),
      input = el('select');
    input.id = 'discover-' + key;
    values.forEach(([v, n]) => input.add(new Option(n, v)));
    field.append(input);
    controls.append(field);
    inputs[key] = input;
    input.onchange = () => {
      if (key === 'type') {
        type = input.value;
        filters.genre = '';
        updateControls();
      } else filters[key] = input.value;
      page = 1;
      load();
    };
  }
  body = el('div', 'discover-body');
  status = el('p', 'discover-status');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  dialog.append(masthead, header, controls, body, status);
  document.getElementById('main-content').append(dialog);
  preview = el('dialog', 'discover-preview');
  preview.id = 'discover-preview';
  preview.setAttribute('aria-label', 'Catalog title');
  preview.oncancel = (event) => {
    event.preventDefault();
    back();
  };
  document.body.append(preview);
  window.addEventListener('offline', () => {
    if (!dialog.hidden) {
      controller?.abort();
      detailController?.abort();
      loading = false;
      if (!pool.length) failure = 'You’re offline. Your saved collection is still available.';
      render();
      announce('Offline · you can save titles already in this selection.');
    }
  });
  window.addEventListener('online', () => {
    if (!dialog.hidden) announce('You’re back online. Retry to refresh the catalog.');
  });
}
export async function openDiscover(
  opener,
  callbacks,
  initialType = 'movie',
  routeSection = '',
  signal
) {
  const ticket = ++activation;
  await styles();
  if (signal?.aborted || ticket !== activation) return;
  assertScope();
  if (!dialog) {
    mount();
    type = initialType;
  }
  options = callbacks;
  mode = routeSection === 'explore' ? 'explore' : 'you';
  selected = null;
  inputs.type.value = type;
  page = 1;
  dialog.hidden = false;
  updateControls();
  load();
}
