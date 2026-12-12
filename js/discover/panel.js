import { configured, details, imageUrl, validatedItem } from '../catalog.js';
import { artwork, icon, presentDetails } from '../views.js';
import { counted } from '../counts.js';
import { changeMovie, journalReady, lifecycleReady } from '../collection.js';
import { assertScope } from '../cloud/scope.js';
import { planned, unfinished } from '../validation.js';
import { arrive, timing, showDialog, hideDialog } from '../motion.js';
import { genres, languages, periods } from '../../worker/options.mjs';
import { taste, rank, preferenceScore, retrievalPlan, catalogKey } from './engine.js';
import { discover } from './catalog.js';
import { createCatalogPool, remember } from './selection.js';
import { createFeedback, feedbackKey } from './feedback.js';
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};
const button = (label, run, cls = 'button secondary') => {
  const b = el('button', cls, label);
  b.type = 'button';
  b.onclick = (event) => {
    const failed = (error) => {
      if (dialog && !dialog.hidden)
        announce(error.message || 'This action could not finish. Try again.');
    };
    try {
      Promise.resolve(run(event)).catch(failed);
    } catch (error) {
      failed(error);
    }
  };
  return b;
};
let activation = 0;
let preview,
  previewTrigger,
  previewClosing = false;
let dialog, body, status, controls, options, controller, detailController, styleReady, model;
let mode = 'you',
  type = 'movie',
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
const sessions = new Map(),
  recent = { movie: new Set(), tv: new Set() },
  feedback = createFeedback();
let context, freshButton, feedbackBar, lastDismissal;
const mounted = new Map();
function activateContext() {
  refreshProfile();
  const plan = mode === 'you' ? retrievalPlan(model) : [filters];
  const strategies = mode === 'you' && plan.length > 1 ? [...plan.slice(1), plan[0]] : plan;
  const key = JSON.stringify([mode, type, strategies]);
  const priorContext = context;
  context = sessions.get(key);
  if (!context)
    context = {
      key,
      mode,
      type,
      source: createCatalogPool(strategies.map((p) => ({ type, ...p }))),
      visible: [],
      initialized: false,
    };
  if (priorContext !== context) {
    failure = '';
    partial = false;
  }
  sessions.delete(key);
  sessions.set(key, context);
  // Keep each media's For You program while a user explores other directions.
  // Only the four most recently visited Explore selections survive eviction.
  for (const [oldKey, old] of sessions)
    if (old.mode === 'you' && old.type === type && mode === 'you' && oldKey !== key)
      sessions.delete(oldKey);
  const explored = [...sessions.values()].filter((entry) => entry.mode === 'explore');
  for (const old of explored.slice(0, Math.max(0, explored.length - 4))) sessions.delete(old.key);
  pool = context.source.values();
}
function nextRows(limit = 6) {
  const excluded = new Set(
    mode === 'you' ? [...recent[type], ...feedback.read()] : context.visible
  );
  return rank(pool, options.entries(), model, { personal: mode === 'you', limit, excluded });
}
function visibleRows() {
  const owned = new Set(
      options
        .entries()
        .filter((e) => e.tmdbId)
        .map(catalogKey)
    ),
    hidden = mode === 'you' ? feedback.read() : new Set();
  const byKey = new Map(pool.map((item) => [catalogKey(item), item]));
  context.visible = context.visible.filter(
    (key) => byKey.has(key) && !owned.has(key) && !hidden.has(key)
  );
  if (mode === 'you' && context.initialized && context.visible.length < 6) {
    const added = nextRows(6 - context.visible.length).map((r) => catalogKey(r.item));
    context.visible.push(...added);
    remember(recent[type], added);
  }
  return context.visible.map((key) => ({
    item: byKey.get(key),
    ...preferenceScore(byKey.get(key), mode === 'you' ? model : { ...model, ready: false }),
  }));
}
async function dismissPick(item) {
  if (saving || loading) return;
  assertScope();
  const prior = [...context.visible],
    key = catalogKey(item),
    source = context;
  const durable = await feedback.dismiss(key);
  assertScope();
  lastDismissal = { key, context: source.key, prior };
  if (selected && catalogKey(selected) === key) {
    detailController?.abort();
    preview.close();
    selected = null;
  }
  render();
  renderFeedback(
    durable
      ? 'Hidden from For You on this device.'
      : 'Hidden for this tab only; browser storage is unavailable.'
  );
  if (!dialog.hidden && source === context)
    feedbackBar.querySelector('button').focus({ preventScroll: true });
}
function renderFeedback(message = '') {
  feedbackBar.replaceChildren();
  feedbackBar.hidden = !lastDismissal && !message;
  if (message) feedbackBar.append(el('span', '', message));
  if (lastDismissal)
    feedbackBar.append(
      button(
        'Undo',
        async () => {
          const prior = lastDismissal;
          const durable = await feedback.undo(prior.key);
          assertScope();
          lastDismissal = null;
          recent[prior.key.split(':')[0]].delete(prior.key);
          if (context.key === prior.context) context.visible = prior.prior;
          render();
          renderFeedback(
            durable
              ? 'Pick restored on this device.'
              : 'Pick restored for this tab; browser storage is unavailable.'
          );
          freshButton.focus({ preventScroll: true });
        },
        'text-button'
      )
    );
}
function dismissButton(item) {
  const b = button('Not interested', () => dismissPick(item), 'text-button discover-dismiss');
  b.dataset.rejectPick = catalogKey(item);
  b.setAttribute('aria-label', 'Not interested in ' + item.metadata.title);
  b.disabled = !!saving || loading;
  return b;
}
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
        e.title,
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
async function load(retry = false) {
  if (dialog.hidden || loading || saving) return;
  const activeContext = context,
    ticket = activation;
  controller?.abort();
  detailController?.abort();
  selected = null;
  failure = '';
  partial = false;
  loading = true;
  controller = new AbortController();
  const signal = controller.signal;
  try {
    assertScope();
    refreshProfile();
    let rows = nextRows(mode === 'explore' ? Math.min(6, 60 - context.visible.length) : 6);
    render();
    if (
      !rows.length &&
      context.visible.length < (mode === 'you' ? Infinity : 60) &&
      (context.source.canFetch() || (retry && context.source.canRetry()))
    ) {
      if (!configured)
        throw Error('Catalog discovery is not connected. Your collection is available as usual.');
      if (!navigator.onLine)
        throw Error(
          'You’re offline. Your cached selection and Tonight’s Pick are still available.'
        );
      const replies = await context.source.fill(discover, signal, { retry });
      if (signal.aborted || activeContext !== context || ticket !== activation) return;
      assertScope();
      pool = context.source.values();
      partial = replies.failed > 0;
      if (replies.requested && replies.failed === replies.requested)
        throw Error('The catalog is unavailable. Your existing selection is still here.');
      rows = nextRows(mode === 'explore' ? Math.min(6, 60 - context.visible.length) : 6);
    }
    const keys = rows.map((r) => catalogKey(r.item));
    if (mode === 'you' && keys.length) {
      context.visible = keys;
      remember(recent[type], keys);
    } else if (mode === 'explore') context.visible.push(...keys);
    context.initialized = true;
    announce(
      keys.length
        ? counted(keys.length, mode === 'you' ? 'fresh pick' : 'more title') + ' ready.'
        : context.source.canFetch()
          ? 'No new eligible titles in this batch. Try ' +
            (mode === 'you' ? 'Fresh picks' : 'More titles') +
            ' to look further.'
          : 'You’ve reached the end of this selection. Try another screening type or Explore selection.'
    );
  } catch (error) {
    if (signal.aborted) return;
    failure = error.message;
    announce(failure);
  } finally {
    if (!signal.aborted && activeContext === context && ticket === activation) {
      loading = false;
      render();
      if (mode === 'you')
        arrive(
          body.querySelector('.discover-feature'),
          { translate: '0 10px', scale: 0.99 },
          { duration: timing.travel }
        );
    }
  }
}
function chooseMode(next) {
  if (mode === next && !selected) return;
  options.navigate(next);
}
function updateControls() {
  dialog.dataset.mode = mode;
  for (const tab of dialog.querySelectorAll('[data-discover-tab]'))
    tab.setAttribute('aria-pressed', String(tab.dataset.discoverTab === mode));
  freshButton.hidden = mode !== 'you';
  for (const key of ['genre', 'language', 'period'])
    inputs[key].parentElement.hidden = mode === 'you';
  inputs.type.parentElement.hidden = false;
  inputs.type.previousElementSibling.classList.toggle('sr-only', mode === 'you');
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
  if (mode === 'you' && !saved(selected)) actions.append(dismissButton(selected));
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
  const heading = el(featured ? 'h2' : 'h3');
  const title = button(
    item.metadata.title,
    (event) => project(item, reason.text, event.currentTarget),
    'discover-title-link'
  );
  title.dataset.preview = catalogKey(item);
  heading.append(title);
  copy.append(
    el('p', 'discover-meta', subtitle(item)),
    heading,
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
  }
  if (mode === 'you' && featured) actions.append(dismissButton(item));
  copy.append(actions);
  if (mode === 'you' && !featured) copy.append(dismissButton(item));
  section.append(open, copy);
  return section;
}
function render() {
  if (!dialog || dialog.hidden || !context) return;
  const active = document.activeElement;
  const focusKey = active?.dataset.save || active?.dataset.open;
  const focusId = active?.id;
  if (selected) {
    const hadFocus = preview.contains(active),
      backFocused = active?.classList.contains('discover-back');
    projection();
    if (!preview.open) showDialog(preview, previewTrigger);
    if (hadFocus)
      (
        preview.querySelector(backFocused ? '.discover-back' : '[data-save]') ||
        preview.querySelector('button')
      )?.focus({ preventScroll: true });
    return;
  }
  const rows = visibleRows();
  freshButton.disabled =
    loading ||
    !!saving ||
    (!!context.initialized && !nextRows().length && !context.source.canFetch());
  freshButton.textContent = loading ? 'Finding picks…' : 'Fresh picks';
  if (!body.querySelector('.discover-intro')) {
    body.replaceChildren(
      el('header', 'discover-intro'),
      el('section', 'discover-empty'),
      el('div', 'discover-feature-mount'),
      el('p', 'discover-eyebrow discover-program', 'ALSO IN THE PROGRAM'),
      el('div', 'discover-program-list'),
      el('footer', 'discover-tail')
    );
    mounted.clear();
  }
  const intro = body.querySelector('.discover-intro');
  intro.replaceChildren(
    el(
      'p',
      'discover-eyebrow',
      mode === 'you'
        ? model.ready
          ? 'CHOSEN WITH YOUR TASTE IN MIND'
          : 'A FIRST LOOK / NOT PERSONALIZED'
        : 'EXPLORE / A DIFFERENT DIRECTION'
    ),
    el(
      'p',
      '',
      mode === 'you'
        ? model.ready
          ? 'Based on your favorites and personal ratings.'
          : 'A wider-catalog selection. Personal picks begin with five watched titles and a supported taste signal.'
        : 'Follow a genre, language or era. More titles keeps your browsed selection in place.'
    )
  );
  const empty = body.querySelector('.discover-empty');
  empty.hidden = rows.length > 0;
  if (!rows.length) {
    empty.replaceChildren(
      el('h3', '', loading ? 'Finding the next frame…' : 'A little further afield.'),
      el(
        'p',
        '',
        failure ||
          (mode === 'you'
            ? 'No unseen eligible titles in this selection. Try Fresh picks or Explore.'
            : 'No eligible titles match. Try a different genre, language or period.')
      )
    );
    empty.setAttribute('aria-busy', String(loading));
    if (mode === 'explore' && !loading)
      empty.append(
        button('Reset selection', () => {
          filters = { genre: '', language: '', period: '' };
          for (const k of Object.keys(filters)) inputs[k].value = '';
          activateContext();
          load();
        })
      );
  }
  const feature = body.querySelector('.discover-feature-mount'),
    program = body.querySelector('.discover-program-list');
  body.querySelector('.discover-program').hidden = rows.length < 2;
  feature.hidden = !rows.length;
  const next = new Map();
  rows.forEach((row, i) => {
    const key = catalogKey(row.item),
      owned = saved(row.item);
    const signature = [
      mode,
      i === 0,
      row.reason.text,
      owned?.id,
      owned?.title,
      owned?.cinemaJournal?.status,
      journalReady(),
      lifecycleReady(),
      saving,
      mode === 'you' && loading,
    ].join('|');
    const previous = mounted.get(key);
    const record =
      previous?.signature === signature && previous.item === row.item
        ? previous
        : { item: row.item, signature, node: card(row, i) };
    next.set(key, record);
  });
  for (const [key, record] of mounted) if (next.get(key) !== record) record.node.remove();
  const first = rows[0] && next.get(catalogKey(rows[0].item)).node;
  if (first && feature.firstElementChild !== first) feature.replaceChildren(first);
  let sibling = program.firstElementChild;
  for (const row of rows.slice(1)) {
    const node = next.get(catalogKey(row.item)).node;
    if (node === sibling) sibling = sibling.nextElementSibling;
    else program.insertBefore(node, sibling);
  }
  mounted.clear();
  for (const [key, record] of next) mounted.set(key, record);
  const tail = body.querySelector('.discover-tail');
  tail.replaceChildren();
  if (failure || partial)
    tail.append(
      el('p', '', failure || 'Some catalog requests failed. Available results remain usable.')
    );
  if (context.source.canRetry()) tail.append(button('Retry catalog', () => load(true)));
  if (mode === 'explore') {
    const more = button('More titles', () => load());
    more.id = 'discover-more';
    more.disabled =
      loading ||
      !!saving ||
      context.visible.length >= 60 ||
      (!nextRows().length && !context.source.canFetch());
    tail.append(
      el('p', '', counted(rows.length, 'title') + ' in this selection · up to 60 per selection.'),
      more
    );
  } else {
    if (!nextRows().length && !context.source.canFetch() && context.initialized)
      tail.append(
        el(
          'p',
          '',
          'You’ve seen the available picks. Try TV series or Explore for another direction.'
        )
      );
    const why = el('details');
    why.append(
      el('summary', '', 'How these picks work'),
      el(
        'p',
        '',
        'Ranking stays on this device. Shared genres, language and release era connect picks with titles you favor or rate highly. Repeated low ratings, audience quality, metadata coverage and variety also matter. All owned catalog titles are excluded. This is a limited TMDB pool, not the entire catalog.'
      )
    );
    const hidden = feedback.read().size;
    const reset = button(
      'Reset hidden picks' + (hidden ? ' (' + hidden + ')' : ''),
      async () => {
        const hidden = feedback.read();
        const durable = await feedback.reset();
        assertScope();
        for (const key of hidden) recent[key.split(':')[0]].delete(key);
        lastDismissal = null;
        renderFeedback(
          durable
            ? 'Hidden picks reset on this device.'
            : 'Hidden picks reset for this tab; browser storage is unavailable.'
        );
        render();
        freshButton.focus({ preventScroll: true });
      },
      'text-button'
    );
    reset.disabled = !hidden;
    why.append(
      el(
        'p',
        '',
        'Not interested is device-local feedback. It does not change ratings or sync to other devices. The latest 400 hidden identities are kept.'
      ),
      reset
    );
    tail.append(why);
  }
  if (!journalReady())
    tail.append(el('p', '', 'Saving will be available when this archive finishes connecting.'));
  if (focusKey && document.activeElement !== active)
    body
      .querySelector('[data-save="' + focusKey + '"], [data-open="' + focusKey + '"]')
      ?.focus({ preventScroll: true });
  else if (focusId && document.activeElement !== active)
    document.getElementById(focusId)?.focus({ preventScroll: true });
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
  freshButton = button('Fresh picks', () => load(), 'button primary discover-fresh');
  freshButton.id = 'discover-fresh';
  header.append(tabs, freshButton);
  feedbackBar = el('div', 'discover-feedback');
  feedbackBar.hidden = true;
  feedbackBar.setAttribute('role', 'status');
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
    const field = el('label'),
      legend = el('span', 'discover-control-label', label),
      input = el('select');
    input.id = 'discover-' + key;
    values.forEach(([v, n]) => input.add(new Option(n, v)));
    field.append(legend, input);
    controls.append(field);
    inputs[key] = input;
    input.onchange = () => {
      if (key === 'type') {
        type = input.value;
        filters.genre = '';
        updateControls();
      } else filters[key] = input.value;
      controller?.abort();
      loading = false;
      activateContext();
      if (context.initialized) {
        render();
        announce('Your previous selection is ready.');
      } else load();
    };
  }
  body = el('div', 'discover-body');
  status = el('p', 'discover-status');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  dialog.append(masthead, header, controls, feedbackBar, body, status);
  document.getElementById('main-content').append(dialog);
  preview = el('dialog', 'discover-preview');
  preview.id = 'discover-preview';
  preview.setAttribute('aria-label', 'Catalog title');
  preview.oncancel = (event) => {
    event.preventDefault();
    back();
  };
  document.body.append(preview);
  window.addEventListener('storage', (event) => {
    if (event.key === feedbackKey && !dialog.hidden) {
      lastDismissal = null;
      renderFeedback();
      render();
    }
  });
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
  dialog.hidden = false;
  activateContext();
  updateControls();
  if (context.initialized || pool.length) {
    context.initialized = true;
    render();
    announce(navigator.onLine ? 'Your selection is ready.' : 'Offline · your cached selection.');
  } else load();
}
