import { loggingFields, savedCatalog } from './logging.js';
import { counted } from './counts.js';
import { createRouter, parseRoute } from './router.js';
import { owner, configured, reloadScope, session, sessionKey } from './cloud/scope.js';
import { setupJournalLeaf } from './journal.js';
import { setupTonight } from './tonight.js';
import { planned, watching, unfinished, favorite } from './validation.js';
import {
  changeMovie,
  journalReady,
  lifecycleReady,
  snapshot,
  STORAGE_KEY,
  initialize,
  LEGACY_KEY,
} from './collection.js';
import {
  entrance,
  editedFrame,
  setupAtmosphere,
  prepareCounters,
  play,
  canMove,
  timing,
  hideDialog,
  accentRating,
  removeFrame,
  showDialog,
  statistic,
} from './motion.js';
import { backupStatus, reminderDue, STATUS_KEY } from './vault-status.js';
import { defaults, indexCollection, runQuery } from './discovery.js';
import { loadPreferences, persistPreferences } from './discovery-preferences.js';
import { setupDiscovery } from './discovery-controls.js';
import { createLibrary, pageSizes } from './library.js';
import {
  arrangeStage,
  cueFrame,
  currentFrame,
  rememberFrame,
  latestFrame,
  stepFrame,
} from './stage.js';
import { startPicker, stopPicker, focusPicker, selection } from './picker.js';
import { icon, presentDetails } from './views.js';

const byId = (id) => document.getElementById(id);
const results = byId('results');
const query = byId('query');
const order = byId('order');
const editor = byId('editor');
const confirm = byId('confirm');
const title = byId('title');
const rating = byId('rating');
const formError = byId('form-error');
const saveAnother = byId('save-another');
const logConfirmation = byId('log-confirmation');
let confirmationTimer;
let movies = [];
let section = 'movie';
let activePage = parseRoute(location.hash).page;
let discoverPanel, insightsPanel, accountPanel, syncModule, searchPanel;
let searchRequest = 0;
let ratingChosen = false,
  contextualLogging = false,
  returnDetailId = null,
  returnDetailFocus = 'edit-journal';
let watchlistMode = 'all';
let shelf = 'watched',
  index = indexCollection([]),
  watchedCount = { movie: 0, tv: 0 },
  duplicateId;
const queries = () => (shelf === 'watched' ? prefs : prefs.shelves[shelf]);
function groupShelf() {
  const include =
    shelf === 'planned' ? unfinished : shelf === 'favorites' ? favorite : (e) => !unfinished(e);
  for (const type of ['movie', 'tv']) {
    groups[type] = index[type].filter(
      (row) =>
        include(row.entry) &&
        (shelf !== 'planned' ||
          type !== 'tv' ||
          watchlistMode === 'all' ||
          row.entry.cinemaJournal?.status === watchlistMode)
    );
    groupEntries[type] = index[type].filter((row) => include(row.entry)).map((row) => row.entry);
  }
}
function switchShelf(next) {
  return router.navigate(
    next === 'planned' ? '/watchlist' : next === 'favorites' ? '/library/favorites' : '/library'
  );
}
const showLeaf = setupJournalLeaf(
  (id) => {
    refresh();
    const record = records.get(id)?.item;
    if (record && byId('detail-dialog').open && subject === id) {
      originalEntry = record;
      presentDetails(byId('detail-dialog'), record);
    }
    return record;
  },
  (action) => editDetail(action),
  startWatching
);
const drawPick = setupTonight(
  () => movies,
  (e, button) => openPanel('details', e, button),
  (e, button) => openPanel('watched', e, button, { preservePage: true }),
  startWatching
);
let subject = null;
let originalEntry;
let opener = null;
let busy = false;
let renderFrame;
const prefs = loadPreferences();
for (const [type, id] of Object.entries(prefs.frames)) rememberFrame(type, id);
let groups = indexCollection([]),
  groupEntries = { movie: [], tv: [] },
  selected = [],
  page = 0;
const libraryPages = new Map();
const libraryPosition = () => [shelf, section, prefs.layout].join(':');
let lastGroup, lastQuery;
const controls = setupDiscovery({
  getState: () => queries()[section],
  getRows: () => groups[section],
  update(state) {
    queries()[section] = state;
    page = 0;
    persistPreferences(prefs);
    render();
  },
});
const drawLibrary = createLibrary(results, (destination) => {
  page = destination;
  if (prefs.layout === 'screening')
    rememberFrame(section, selected[page * pageSizes.screening]?.id);
  render();
});
let drawing = false;
function drawPage() {
  drawing = true;
  try {
    drawLibrary(
      selected,
      prefs.layout,
      page,
      groupEntries[section].length,
      section,
      shelf,
      journalReady(),
      !owner && !movies.length
    );
  } finally {
    drawing = false;
  }
}
function ensurePage(id, chosen) {
  if (chosen && prefs.frames[section] !== id) {
    prefs.frames[section] = id;
    persistPreferences(prefs);
  }
  const position = selected.findIndex((e) => e.id === id);
  if (position >= 0 && Math.floor(position / pageSizes.screening) !== page) {
    page = Math.floor(position / pageSizes.screening);
    drawPage();
  }
}
let records = new Map();
const lens = document.createElement('i');
lens.className = 'tab-lens';
lens.setAttribute('aria-hidden', 'true');
let toastTimer;

function updateVaultControl() {
  const due = reminderDue(backupStatus());
  const control = byId('vault-open');
  control.removeAttribute('data-due');
  control.toggleAttribute('data-backup-note', !owner && due);
  control.setAttribute(
    'aria-label',
    !owner && due ? 'Data & backup, an independent backup is available' : 'Data & backup'
  );
}
byId('vault-open').onclick = () => openAccount('data', byId('vault-open'));
function refresh(state = snapshot()) {
  updateVaultControl();
  // A storage read parses new objects. Keep equal snapshots referentially stable for the strip and stage.
  const next = new Map();
  const previous = movies;
  movies = state.items.map((item) => {
    const prior = records.get(item.id);
    const bytes = prior?.item === item ? prior.bytes : JSON.stringify(item);
    const record = prior?.bytes === bytes ? prior : { bytes, item };
    next.set(item.id, record);
    return record.item;
  });
  records = next;
  if (previous.length !== movies.length || movies.some((entry, i) => entry !== previous[i])) {
    index = indexCollection(movies);
    groupShelf();
  }
  byId('storage-note').textContent = state.notice;
  byId('storage-note').hidden = !state.notice;
  const watched = movies.filter((e) => !unfinished(e));
  watchedCount.movie = watched.filter((e) => e.mediaType === 'movie').length;
  watchedCount.tv = watched.length - watchedCount.movie;
  statistic(byId('total'), watched.length, (n) => String(Math.round(n)).padStart(2, '0'));
  byId('total-label').textContent = watched.length === 1 ? 'Title watched' : 'Titles watched';
  const mean = watched.length
    ? watched.reduce((sum, film) => sum + film.rating, 0) / watched.length
    : null;
  statistic(byId('average'), mean, (n) => (n === null ? '—' : n.toFixed(1)));
  drawPick();
  window.dispatchEvent(new Event('archive-updated'));
  updateSaveStatus();
  render();
}

function render() {
  cancelAnimationFrame(renderFrame);
  if (!['library', 'watchlist'].includes(activePage)) return;
  document.body.dataset.shelf = shelf;
  byId('journal-shelves').hidden = !journalReady() && !movies.some((e) => e.cinemaJournal);
  byId('tonight-open').hidden = shelf !== 'planned' || byId('journal-shelves').hidden;
  byId('library-heading').textContent =
    shelf === 'planned'
      ? 'Up next.'
      : shelf === 'favorites'
        ? 'Your Hall of Fame.'
        : 'Your library.';
  byId('library-eyebrow').textContent =
    shelf === 'planned'
      ? 'THE WATCHLIST'
      : shelf === 'favorites'
        ? 'PERSONAL FAVORITES'
        : 'YOUR PERSONAL ARCHIVE';
  byId('library-deck').textContent =
    shelf === 'planned'
      ? 'Good stories, waiting for the right evening.'
      : shelf === 'favorites'
        ? 'The ones you chose to keep closest.'
        : 'The stories you keep coming back to.';
  byId('planned-count').textContent =
    counted(movies.filter((e) => unfinished(e) && e.mediaType === 'movie').length, 'movie') +
    ' · ' +
    movies.filter((e) => unfinished(e) && e.mediaType === 'tv').length +
    ' series to finish';
  byId('watchlist-states').hidden =
    shelf !== 'planned' || section !== 'tv' || (!lifecycleReady() && !movies.some(watching));
  for (const b of byId('watchlist-states').querySelectorAll('button'))
    b.setAttribute('aria-pressed', String(b.dataset.watchState === watchlistMode));
  byId('planned-count').hidden = shelf !== 'planned';
  for (const btn of document.querySelectorAll('.shelf-tabs button'))
    btn.setAttribute('aria-pressed', String(btn.dataset.shelf === shelf));
  byId('collection-title').textContent = {
    watched: 'My collection',
    planned: 'Your next screening',
    favorites: 'Hall of Fame',
  }[shelf];
  byId('movie-count').textContent = groups.movie.length;
  byId('tv-count').textContent = groups.tv.length;
  for (const value of ['highest', 'lowest'])
    order.querySelector('option[value="' + value + '"]').disabled = shelf === 'planned';
  controls.sync();
  document.body.dataset.currentSection = section;
  document.body.dataset.browse = prefs.layout;
  const screening = prefs.layout === 'screening';
  byId('opening').hidden = !screening;
  byId('collection-title').removeAttribute('aria-level');
  document
    .querySelectorAll('a.brand,a.footer-brand')
    .forEach((a) => a.setAttribute('href', '#/library'));
  document
    .querySelectorAll('[data-layout]')
    .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.layout === prefs.layout)));
  document
    .querySelectorAll('[data-section]')
    .forEach((button) =>
      button.setAttribute('aria-pressed', String(button.dataset.section === section))
    );
  const tab = document.querySelector('[data-section="' + section + '"]');
  if (lens.parentNode !== tab) {
    const from = lens.isConnected && canMove() && lens.getBoundingClientRect();
    tab.prepend(lens);
    if (from) {
      const to = tab.getBoundingClientRect();
      play(
        lens,
        [
          {
            transform:
              'translateX(' + (from.left - to.left) + 'px) scaleX(' + from.width / to.width + ')',
          },
          { transform: 'none' },
        ],
        { duration: timing.shift }
      );
    }
  }
  if (groups[section] !== lastGroup || queries()[section] !== lastQuery) {
    lastGroup = groups[section];
    lastQuery = queries()[section];
    selected = runQuery(lastGroup, lastQuery);
  }
  page = Math.max(0, Math.min(page, Math.ceil(selected.length / pageSizes[prefs.layout]) - 1));
  drawPage();
  if (screening) arrangeStage(selected, groupEntries[section], section, ensurePage);
}

function highlightRating() {
  const value = rating.valueAsNumber;
  const score = byId('score');
  const direction = ratingChosen ? Math.sign(value - Number(score.textContent)) : 0;
  editor.toggleAttribute('data-unrated', !ratingChosen);
  byId('rating-guidance').hidden = isLater() || ratingChosen;
  if (editor.open && direction) accentRating(score, direction, value >= 9);
  rating.closest('.meter').toggleAttribute('data-high', value >= 9);
  score.textContent = ratingChosen ? value.toFixed(1) : '—';
  const meter = rating.closest('.meter');
  meter.style.setProperty('--sweep', (value - 1) * 30 + 'deg');
  meter.style.setProperty('--progress', ((value - 1) / 9) * 100 + '%');
  rating.setAttribute(
    'aria-valuetext',
    ratingChosen ? value + ' out of 10' : 'No personal rating selected'
  );
  byId('increase').disabled = value >= 10;
  byId('decrease').disabled = value <= 1;
}

function fitEditor() {
  const viewport = window.visualViewport;
  const visual = viewport && viewport.scale === 1;
  const height = visual ? viewport.height : window.innerHeight;
  editor.toggleAttribute('data-tight', height <= 740);
  editor.toggleAttribute('data-short', height <= 480);
  if (height <= 740) {
    editor.style.setProperty('--usable-height', height + 'px');
    const inset = visual ? Math.max(0, window.innerHeight - height - viewport.offsetTop) : 0;
    editor.style.setProperty('--keyboard-inset', inset + 'px');
  }
}
function resizeEditor() {
  if (editor.open) fitEditor();
}
window.addEventListener('resize', resizeEditor);
window.visualViewport?.addEventListener('resize', resizeEditor);
window.visualViewport?.addEventListener('scroll', resizeEditor);

function openPanel(action, film, button, context = {}) {
  if (accountPanel?.canLeaveAccount() === false) {
    feedback('Please wait for this save to finish.');
    return;
  }
  returnDetailId = context.returnDetail ? film?.id : null;
  returnDetailFocus = action === 'watched' ? 'mark-watched' : 'edit-journal';
  subject = film?.id ?? null;
  originalEntry = film;
  opener = button;
  if (action === 'details') {
    const dialog = byId('detail-dialog');
    button.setAttribute('aria-expanded', 'true');
    presentDetails(dialog, film);
    showLeaf(film);
    showDialog(dialog, button, film.id);
    dialog.querySelector('.detail-close').focus({ preventScroll: true });
    return;
  }
  prepareCounters();
  if (action === 'delete') {
    byId('delete-copy').textContent = '“' + film.title + '” will be deleted from your collection.';
    showDialog(confirm, button);
    byId('keep').focus();
    return;
  }
  prepareEditor(action, film, context);
  showDialog(editor, button);
  if (action === 'watched') rating.focus({ preventScroll: true });
  else if (action === 'journal') byId('notes-input').focus({ preventScroll: true });
  else focusPicker();
}

function prepareEditor(action, film, context) {
  clearTimeout(confirmationTimer);
  logConfirmation.textContent = '';
  saveAnother.hidden = Boolean(film);
  clearDuplicate();
  contextualLogging = Boolean(context.preservePage || action === 'watched' || action === 'journal');
  const destination =
    action === 'watched'
      ? 'watched'
      : context.status ||
        film?.cinemaJournal?.status ||
        (film ? 'watched' : journalReady() && shelf === 'planned' ? 'planned' : 'watched');
  editor.querySelector('[name="destination"][value="' + destination + '"]').checked = true;
  byId('watch-destination').hidden = !journalReady();
  byId('status-consent').checked = false;
  byId('notes-input').value = film?.cinemaJournal?.notes || '';
  byId('viewed-input').value = film?.cinemaJournal?.watchedOn || '';
  byId('log-journal').open =
    action === 'journal' || Boolean(film?.cinemaJournal?.notes || film?.cinemaJournal?.watchedOn);
  byId('log-journal').hidden = !journalReady();
  byId('logging-existing').hidden = true;
  for (const field of editor.querySelectorAll('[aria-invalid]'))
    field.removeAttribute('aria-invalid');
  syncDestination();
  byId('editor-heading').textContent =
    action === 'watched' ? 'Log your viewing' : film ? 'Edit your entry' : 'Add a title';
  title.value = film?.title || '';
  ratingChosen = typeof film?.rating === 'number';
  rating.value = film?.rating ?? 5;
  formError.textContent = '';
  title.removeAttribute('aria-invalid');
  highlightRating();
  startPicker(
    film?.mediaType ?? context.match?.mediaType ?? context.mediaType ?? section,
    Boolean(film),
    {
      entry: film,
      match: context.match,
      manual: context.manual,
      findSaved: (item) => savedCatalog(item, snapshot().items),
      selected: adoptSavedSelection,
    }
  );
  updateDestinations();
  fitEditor();
}

function continueLogging(picked) {
  prepareEditor('add', null, {
    mediaType: picked.mediaType,
    manual: !picked.match,
    status: destination(),
    preservePage: contextualLogging,
  });
  editor.scrollTop = editor.querySelector('.editor-body').scrollTop = 0;
  focusPicker();
  logConfirmation.textContent = 'Saved';
  confirmationTimer = setTimeout(() => (logConfirmation.textContent = ''), 2500);
}

function logCatalog(item, caller, status = 'watched') {
  const entry = item.id
    ? snapshot().items.find((e) => e.id === item.id)
    : savedCatalog(item, snapshot().items);
  if (item.id && !entry) {
    feedback('This title is no longer in your archive.');
    return;
  }
  openPanel(
    entry && !unfinished(entry) ? 'edit' : status === 'watched' ? 'watched' : 'add',
    entry,
    caller,
    { preservePage: true, status, match: entry ? undefined : item }
  );
}

function adoptSavedSelection(item) {
  const entry = savedCatalog(item, snapshot().items);
  if (!entry) return;
  const watchNow = !isLater() && unfinished(entry);
  const caller = opener;
  // The existing identity becomes the form subject; no catalog metadata replaces it.
  openPanel(watchNow ? 'watched' : 'edit', entry, caller, { preservePage: contextualLogging });
  byId('logging-existing').hidden = false;
  byId('logging-existing').textContent = 'Already saved · editing your existing entry.';
}

function destination() {
  return editor.querySelector('[name="destination"]:checked').value;
}
function updateDestinations() {
  const type = byId('movie-form').elements['media-type'].value;
  const allowed = type === 'tv' && (lifecycleReady() || watching(originalEntry || {}));
  byId('watching-choice').hidden = !allowed;
  if (!allowed && destination() === 'watching')
    editor.querySelector('[name="destination"][value="planned"]').checked = true;
  syncDestination();
}
byId('add-type').addEventListener('change', updateDestinations);
byId('watchlist-states').onclick = (event) => {
  const mode = event.target.closest('[data-watch-state]')?.dataset.watchState;
  if (!mode) return;
  watchlistMode = mode;
  groupShelf();
  page = 0;
  render();
};
async function startWatching(entry, button) {
  if (busy || !lifecycleReady()) return;
  busy = true;
  try {
    const current = snapshot().items.find((e) => e.id === entry.id);
    if (!current || !planned(current) || current.mediaType !== 'tv')
      throw new Error('This title changed. Review its current status.');
    await changeMovie({
      id: current.id,
      originalEntry: entry,
      rating: null,
      journal: { status: 'watching' },
    });
    refresh();
    if (byId('detail-dialog').open && subject === entry.id) {
      const next = snapshot().items.find((e) => e.id === entry.id);
      originalEntry = next;
      presentDetails(byId('detail-dialog'), next);
      showLeaf(next);
      byId('mark-watched').focus({ preventScroll: true });
    } else if (button?.isConnected && !button.hidden) button.focus({ preventScroll: true });
    feedback('Currently watching. Your journal stays with this series.');
  } catch (error) {
    feedback(error.message);
  } finally {
    busy = false;
  }
}

function isLater() {
  return destination() !== 'watched';
}
function syncDestination() {
  const later = isLater();
  editor.querySelector('.rating-bay').hidden = later;
  editor.querySelector('.future-ticket').hidden = !later;
  byId('rating-guidance').hidden = later || ratingChosen;
  byId('viewed-field').hidden = later;
  byId('log-journal').querySelector('summary').firstChild.textContent = later
    ? 'Personal notes '
    : 'Viewing date & notes ';
  editor.querySelector('.future-ticket strong').textContent =
    destination() === 'watching' ? 'In progress.' : 'Admit one.';
  editor.querySelector('.future-ticket span').textContent =
    destination() === 'watching'
      ? 'Rate this series when you finish'
      : 'Saved for a future screening';
  const clearing = originalEntry && !unfinished(originalEntry) && later;
  byId('status-warning').hidden = !clearing;
  if (clearing)
    byId('status-clear-copy').textContent =
      'This clears your rating' +
      (favorite(originalEntry) ? ', favorite selection' : '') +
      (originalEntry.cinemaJournal?.watchedOn ? ', and viewing date' : '') +
      '. Your title, artwork, date added and notes stay intact.';
  if (!clearing) byId('status-consent').checked = false;
  byId('save').textContent = subject ? 'Save changes' : later ? 'Save to watchlist' : 'Save title';
}
byId('watch-destination').onchange = syncDestination;
async function editDetail(action = 'edit') {
  if (busy) return;
  busy = true;
  const id = subject,
    caller = opener;
  try {
    await closePanel(byId('detail-dialog'));
    const entry = snapshot().items.find((item) => item.id === id);
    if (entry)
      openPanel(action, entry, caller, { preservePage: true, returnDetail: action !== 'edit' });
  } finally {
    busy = false;
  }
}
byId('detail-edit').onclick = () => editDetail();
function clearDuplicate() {
  duplicateId = null;
  byId('open-duplicate').hidden = true;
}
editor.addEventListener('input', clearDuplicate);
editor.addEventListener('click', (event) => {
  if (event.target.closest('#matches, #picked, #manual-mode, #lookup-mode')) clearDuplicate();
});
byId('open-duplicate').onclick = async () => {
  if (busy) return;
  busy = true;
  try {
    const id = duplicateId,
      caller = opener;
    await closePanel(editor);
    const entry = snapshot().items.find((e) => e.id === id);
    if (entry) openPanel('details', entry, caller);
  } finally {
    busy = false;
  }
};
async function closePanel(dialog, updateCollection) {
  if (dialog === editor) stopPicker();
  const previousCard = opener?.closest('[data-film]');
  const neighborId = (previousCard?.nextElementSibling ?? previousCard?.previousElementSibling)
    ?.dataset.film;
  await hideDialog(dialog, opener, subject);
  if (dialog.id === 'detail-dialog') opener?.setAttribute('aria-expanded', 'false');
  updateCollection?.();
  let target = opener;
  if (!target?.isConnected || target.hidden) {
    const cards = [...results.querySelectorAll('[data-film]')];
    const current = cards.find((card) => card.dataset.film === subject);
    const neighbor = cards.find((card) => card.dataset.film === neighborId);
    target =
      [...(current?.querySelectorAll('button') ?? [])].find(
        (button) => button.dataset.action === opener?.dataset.action
      ) ??
      neighbor?.querySelector('.open-card') ??
      results.querySelector('.open-card, [data-clear], [data-add]') ??
      document.querySelector('.header-inner [data-add]');
  }
  target.focus({ preventScroll: true });
  opener = null;
  subject = null;
}

async function dismiss(dialog) {
  if (busy) return;
  busy = true;
  try {
    const id = dialog === editor && returnDetailId,
      caller = opener,
      focus = returnDetailFocus;
    await closePanel(dialog);
    restoreDetail(id, caller, focus);
  } finally {
    busy = false;
  }
}

function restoreDetail(id, caller, focus = 'edit-journal') {
  if (!id) return;
  const entry = snapshot().items.find((e) => e.id === id);
  if (!entry) return;
  openPanel('details', entry, caller?.isConnected ? caller : byId('global-add'));
  const control = byId(focus);
  (control.hidden ? byId('edit-journal') : control).focus({ preventScroll: true });
}

function feedback(message) {
  const toast = byId('toast');
  clearTimeout(toastTimer);
  toast.replaceChildren(icon('check'), message);
  toast.classList.add('visible');
  toastTimer = setTimeout(() => toast.classList.remove('visible'), 2700);
}

async function submit(event) {
  event.preventDefault();
  if (busy) return;
  const dialog = event.target.closest('dialog');
  const deleting = dialog === confirm;
  const action = deleting ? 'delete' : subject ? 'edit' : 'add';
  const submitButton = event.submitter ?? event.target.querySelector('[type="submit"]');
  const another = submitButton === saveAnother;
  if (
    !dialog.open ||
    submitButton.disabled ||
    (another && (action !== 'add' || saveAnother.hidden))
  )
    return;
  busy = true;
  let navigateTo;
  const restingLabel = submitButton.textContent;
  const later = isLater(),
    detailReturn = returnDetailId,
    detailCaller = opener;
  // A contended archive lock must not look like an unresponsive Save button.
  function pending(value) {
    if (!value && !event.target.hasAttribute('aria-busy')) return;
    if (value) event.target.setAttribute('aria-busy', 'true');
    else event.target.removeAttribute('aria-busy');
    submitButton.textContent = value ? (deleting ? 'Removing…' : 'Saving…') : restingLabel;
    for (const control of dialog.querySelectorAll(
      '[data-dismiss], [type="submit"], #open-duplicate'
    ))
      control.disabled = value;
    if (!deleting) dialog.querySelector('.editor-body').inert = value;
  }
  try {
    logConfirmation.textContent = '';
    const picked = deleting ? {} : selection();
    const fields = deleting
      ? {}
      : loggingFields({
          entry: originalEntry,
          status: destination(),
          mediaType: picked.mediaType,
          lifecycleEnabled: lifecycleReady(),
          rating: rating.valueAsNumber,
          chosen: ratingChosen,
          notes: byId('notes-input').value,
          watchedOn: byId('viewed-input').value,
          confirmed: byId('status-consent').checked,
          enabled: journalReady(),
        });
    pending(true);
    const savedId = await changeMovie({
      action,
      id: subject,
      originalEntry,
      requirePersistence: another,
      ...picked,
      ...fields,
    });
    if (another) {
      pending(false);
      refresh();
      continueLogging(picked);
      return;
    }
    await closePanel(dialog, () => {
      if (deleting) removeFrame(opener?.closest('[data-film]'));
      else {
        if (!contextualLogging) section = picked.mediaType;
        if (action === 'add' && !contextualLogging) {
          shelf = later ? 'planned' : 'watched';
          rememberFrame(section, savedId);
          prefs.frames[section] = savedId;
          persistPreferences(prefs);
        }
        if (action === 'add') page = 0;
      }
      refresh();
      if (action === 'edit') editedFrame(subject);
    });
    restoreDetail(detailReturn, detailCaller);
    if (action === 'add' && !contextualLogging) navigateTo = later ? '/watchlist' : '/library';
    feedback(
      {
        add: later ? 'Saved to your watchlist.' : 'Title added to your collection.',
        edit: 'Title updated.',
        delete: 'Title removed.',
      }[action]
    );
  } catch (error) {
    pending(false);
    if (!deleting) {
      duplicateId = error.duplicateId;
      byId('open-duplicate').hidden = !duplicateId;
      formError.textContent = error.message;
      if (error.field) {
        const input = byId(error.field);
        if (input?.closest('details')) input.closest('details').open = true;
        input?.setAttribute('aria-invalid', 'true');
        input?.focus();
        return;
      }
      const field = byId('catalog-panel').hidden
        ? title
        : (byId('picked').querySelector('button') ?? byId('catalog-query'));
      field.setAttribute('aria-invalid', 'true');
      focusPicker();
    } else {
      await closePanel(dialog);
      refresh();
      feedback(error.message);
    }
  } finally {
    pending(false);
    busy = false;
  }
  // Navigation can outlive the dialog. Finish all cleanup before Add can reopen it.
  if (navigateTo) await router.navigate(navigateTo);
}

document.addEventListener('click', async (event) => {
  const button = event.target.closest('button');
  if (!button || busy) return;
  if (button.dataset.shelf) {
    switchShelf(button.dataset.shelf);
    if (!button.isConnected)
      document.querySelector('.primary-navigation [aria-current=page]')?.focus();
    return;
  }
  if (button.dataset.section) {
    section = button.dataset.section;
    page = 0;
    render();
  }
  if (button.dataset.layout) setLayout(button.dataset.layout);
  if (button.hasAttribute('data-add')) openPanel('add', null, button);
  if (button.hasAttribute('data-dismiss')) dismiss(button.closest('dialog'));
  if (button.hasAttribute('data-clear')) {
    watchlistMode = 'all';
    groupShelf();
    controls.clear();
  }
  if (button.id === 'return-latest' && latestFrame()) openPanel('details', latestFrame(), button);
  if (button.dataset.step) stepFrame(Number(button.dataset.step));
  if ((button.id === 'latest' || button.id === 'stage-open') && currentFrame())
    openPanel('details', currentFrame(), button);
  if (button.dataset.action) {
    const film = movies.find((item) => item.id === button.closest('[data-film]').dataset.film);
    if (film) {
      if (button.dataset.action === 'start') {
        startWatching(film, button);
        return;
      }
      if (button.dataset.action === 'watched') {
        openPanel('watched', film, button, { preservePage: true });
        return;
      }
      if (button.dataset.action === 'favorite') {
        const context = location.hash;
        try {
          await changeMovie({
            id: film.id,
            originalEntry: film,
            journal: { favorite: !favorite(film) },
          });
          refresh();
          feedback(favorite(film) ? 'Removed from Hall of Fame.' : 'Added to Hall of Fame.');
          // A completed write must not steal focus from a newly opened page or dialog.
          if (
            location.hash === context &&
            document.activeElement === document.body &&
            !document.querySelector('dialog[open]')
          )
            document
              .querySelector('.shelf-tabs [aria-pressed=true]')
              ?.focus({ preventScroll: true });
        } catch (error) {
          feedback(error.message);
        }
        return;
      }
      if (prefs.layout === 'screening' && button.dataset.action === 'details') cueFrame(film.id);
      openPanel(button.dataset.action, film, button);
    }
  }
});

for (const dialog of [editor, confirm, byId('detail-dialog')]) {
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    dismiss(dialog);
  });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dismiss(dialog);
  });
}
byId('movie-form').addEventListener('submit', submit);
byId('delete-form').addEventListener('submit', submit);
function selectRating() {
  ratingChosen = true;
  if (rating.hasAttribute('aria-invalid')) formError.textContent = '';
  rating.removeAttribute('aria-invalid');
  highlightRating();
}
rating.addEventListener('pointerup', selectRating);
rating.addEventListener('keydown', (e) => {
  if (['Enter', ' '].includes(e.key)) {
    e.preventDefault();
    selectRating();
  }
});
rating.addEventListener('input', selectRating);
byId('increase').addEventListener('click', () => {
  rating.stepUp();
  selectRating();
});
byId('decrease').addEventListener('click', () => {
  rating.stepDown();
  selectRating();
});
title.addEventListener('input', () => {
  formError.textContent = '';
  title.removeAttribute('aria-invalid');
});
query.addEventListener('input', () => {
  queries()[section] = { ...queries()[section], query: query.value };
  page = 0;
  persistPreferences(prefs);
  cancelAnimationFrame(renderFrame);
  renderFrame = requestAnimationFrame(render);
});
function setLayout(layout) {
  if (prefs.layout === layout) return;
  prefs.layout = layout;
  page = 0;
  persistPreferences(prefs);
  render();
}
function setSort(type, sort) {
  prefs[type] = { ...prefs[type], sort };
  page = 0;
  persistPreferences(prefs);
  render();
}
order.addEventListener('change', () => {
  if (shelf === 'watched') setSort(section, order.value);
  else {
    queries()[section] = { ...queries()[section], sort: order.value };
    page = 0;
    persistPreferences(prefs);
    render();
  }
});
window.addEventListener('storage', (event) => {
  if (event.key === STATUS_KEY) updateVaultControl();
  if (event.key === STORAGE_KEY || event.key === LEGACY_KEY || event.key === null) refresh();
});

results.addEventListener('focusin', (event) => {
  const card = event.target.closest('.open-card');
  if (!drawing && card && prefs.layout === 'screening')
    cueFrame(card.closest('[data-film]').dataset.film);
});
results.addEventListener('keydown', (event) => {
  const card = event.target.closest('.open-card')?.closest('[data-film]');
  if (prefs.layout !== 'screening' || !card || !['ArrowLeft', 'ArrowRight'].includes(event.key))
    return;
  event.preventDefault();
  const neighbor =
    event.key === 'ArrowLeft' ? card.previousElementSibling : card.nextElementSibling;
  if (neighbor) neighbor.querySelector('.open-card').focus({ preventScroll: true });
  else {
    const i = selected.findIndex((entry) => entry.id === card.dataset.film);
    const target = selected[i + (event.key === 'ArrowLeft' ? -1 : 1)];
    if (!target) return;
    cueFrame(target.id);
    results
      .querySelector('[data-film="' + CSS.escape(target.id) + '"] .open-card')
      ?.focus({ preventScroll: true });
  }
});
document.querySelector('.projector').addEventListener('keydown', (event) => {
  if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
  event.preventDefault();
  stepFrame(event.key === 'ArrowLeft' ? -1 : 1);
});
const ambient = setupAtmosphere();
refresh(await initialize());
entrance();

window.addEventListener('archive-updated', () => {
  discoverPanel?.updateDiscover();
  insightsPanel?.updateInsights();
});
function browseFromInsights(filter, media, targetShelf = 'watched') {
  libraryPages.clear();
  shelf = targetShelf;
  for (const type of ['movie', 'tv']) queries()[type] = { ...defaults(), ...filter };
  groupShelf();
  section =
    media === 'all' ? (runQuery(groups.movie, queries().movie).length ? 'movie' : 'tv') : media;
  page = 0;
  persistPreferences(prefs);
  return switchShelf(targetShelf);
}

const accountButton = byId('account-open');
function accountLabel() {
  const s = session();
  const name = owner && s?.id === owner && s.displayName;
  accountButton.querySelector('span').textContent = name || 'Account';
  accountButton.setAttribute('aria-label', name ? 'Account, ' + name : 'Account');
}
function openAccount(section = '', trigger) {
  return router.navigate('/account' + (section && section !== 'auth' ? '/' + section : ''));
}
accountLabel();
accountButton.onclick = () => {}; // The shared router owns this link.
window.addEventListener('account-profile', accountLabel);
window.addEventListener('storage', (e) => {
  if (e.key === sessionKey) accountLabel();
});

if (configured) {
  window.addEventListener('cloud-session-ended', () => {
    try {
      sessionStorage.setItem('aftercredits.open-account', '1');
      sessionStorage.setItem('aftercredits.session-ended', '1');
    } catch {}
    reloadScope();
  });
  window.addEventListener('cloud-collection', () => refresh());
  if (owner) import('./cloud/local.js').then((module) => module.prepareOfflineShell());
  if (owner)
    import('./cloud/sync.js')
      .then((module) => {
        const attention = () => {
          try {
            const { state, last } = module.syncStatus();
            const note = byId('first-sync');
            const copy = last
              ? ''
              : state === 'Offline' || state === 'Error'
                ? 'This device still needs to download your private archive. Open Account to check sync.'
                : 'Opening your private collection…';
            if (note.textContent !== copy) note.textContent = copy;
            note.hidden = !copy;
            const needsReview = state === 'Conflict' || state === 'Error';
            accountButton.toggleAttribute('data-attention', needsReview);
            accountButton.title = needsReview ? 'Account · sync needs attention' : 'Account';
            if (needsReview) accountButton.setAttribute('aria-label', accountButton.title);
            else accountLabel();
          } catch {
            accountButton.title = 'Account · check local storage';
          }
        };
        syncModule = module;
        window.addEventListener('cloud-state', () => {
          attention();
          updateSaveStatus();
        });
        attention();
        updateSaveStatus();
        module.startSync();
      })
      .catch(() => feedback('Cloud sync is unavailable. Your archive is kept locally.'));
  try {
    if (owner && sessionStorage.getItem('aftercredits.guest-tip') === owner) {
      sessionStorage.removeItem('aftercredits.guest-tip');
      feedback('Your archive is open. Guest titles can be imported from Account.');
    }
    if (sessionStorage.getItem('aftercredits.open-account')) {
      sessionStorage.removeItem('aftercredits.open-account');
      queueMicrotask(() => openAccount());
    }
  } catch {}
}

// Complete a first connection that was left open in an earlier release without importing guest data.
const unfinishedConnection = configured && !owner && session()?.id;
if (unfinishedConnection) {
  import('./cloud/auth.js')
    .then((auth) => auth.resumeConnection(unfinishedConnection))
    .then(() => {
      history.replaceState(null, '', '#/library');
      reloadScope();
    })
    .catch(() => openAccount());
}

function updateSaveStatus() {
  const node = byId('save-status');
  let text = 'On this device',
    state = 'local';
  if (byId('storage-note').textContent) {
    text = 'Check device storage';
    state = 'attention';
  } else if (owner) {
    try {
      const s = syncModule?.syncStatus();
      if (!s || (!s.last && !s.pending && !s.inFlight)) text = 'Opening archive';
      if (s?.state === 'Offline') {
        text = 'Offline · on this device';
        state = 'offline';
      } else if (['Conflict', 'Error'].includes(s?.state)) {
        text = 'Needs attention';
        state = 'attention';
      } else if (s?.pending || s?.inFlight) {
        text = 'Saving changes';
        state = 'saving';
      } else if (s?.last) {
        text = 'All changes saved';
        state = 'saved';
      }
    } catch {
      text = 'Check device storage';
      state = 'attention';
    }
  }
  node.querySelector('span').textContent = text;
  node.dataset.state = state;
  node.setAttribute('aria-label', 'Save status: ' + text);
}
const router = createRouter({
  before() {
    if (
      busy ||
      accountPanel?.canLeaveAccount() === false ||
      searchPanel?.canLeaveSearch() === false
    ) {
      feedback('Please wait for this save to finish.');
      return false;
    }
    return true;
  },
  leave() {
    searchRequest++;
    if (['library', 'watchlist'].includes(activePage)) libraryPages.set(libraryPosition(), page);
    searchPanel?.leaveSearch();
    discoverPanel?.leaveDiscover();
    insightsPanel?.leaveInsights();
    accountPanel?.leaveAccount();
    for (const dialog of document.querySelectorAll('dialog[open]')) {
      if (dialog === editor) stopPicker();
      dialog.close();
    }
    for (const view of document.querySelectorAll('.route-view')) view.hidden = true;
  },
  async enter(route, signal) {
    activePage = route.page;
    const loading = byId('page-loading');
    loading.hidden = true;
    if (route.page === 'library' || route.page === 'watchlist') {
      shelf =
        route.page === 'watchlist'
          ? 'planned'
          : route.section === 'favorites'
            ? 'favorites'
            : 'watched';
      page = libraryPages.get(libraryPosition()) || 0;
      groupShelf();
      byId('library-page').hidden = false;
      render();
      return byId('library-heading');
    }
    loading.hidden = false;
    loading.querySelector('h1').textContent =
      'Opening ' + (route.page === 'account' ? 'your account' : route.page) + '…';
    loading.querySelector('p').textContent = 'One moment.';
    if (route.page === 'discover') {
      discoverPanel ??= await import('./discover/panel.js');
      if (signal.aborted) return;
      await discoverPanel.openDiscover(
        byId('discover-open'),
        {
          entries: () => snapshot().items,
          changed: () => refresh(),
          view: (entry, caller) => openPanel('details', entry, caller),
          log: logCatalog,
          start: startWatching,
          navigate: (mode) => router.navigate('/discover' + (mode === 'explore' ? '/explore' : '')),
        },
        section,
        route.section,
        signal
      );
    } else if (route.page === 'insights') {
      insightsPanel ??= await import('./insights/panel.js');
      if (signal.aborted) return;
      await insightsPanel.openInsights(
        byId('insights-open'),
        () => snapshot().items,
        browseFromInsights,
        (mode) => router.navigate('/insights' + (mode === 'viewing' ? '/viewing' : '')),
        route.section,
        signal
      );
    } else {
      accountPanel ??= await import('./cloud/panel.js');
      if (signal.aborted) return;
      loading.hidden = true;
      await accountPanel.openAccount(
        route.section || (owner || !configured ? 'overview' : 'auth'),
        accountButton,
        {
          refresh,
          updateVaultControl,
          ambient,
          prefs,
          setLayout,
          setSort,
          counts: () => watchedCount,
          storageNotice: () => byId('storage-note').textContent,
          navigateAccount: (section) => openAccount(section),
        }
      );
    }
    if (signal.aborted) return;
    loading.hidden = true;
    return route.page === 'account' && route.section
      ? byId('account-heading')
      : document.querySelector('.route-view:not([hidden]) h1');
  },
  failed(error, route) {
    const loading = byId('page-loading');
    loading.hidden = false;
    loading.querySelector('h1').textContent = 'This page couldn’t open.';
    const retry = document.createElement('button');
    retry.className = 'button secondary';
    retry.textContent = 'Try again';
    retry.onclick = () => location.reload();
    loading.querySelector('p').replaceChildren('Your collection is unchanged. ', retry);
    loading.querySelector('h1').focus({ preventScroll: true });
  },
});
byId('collection-search').onclick = async () => {
  if (busy || accountPanel?.canLeaveAccount() === false) return;
  const request = ++searchRequest;
  try {
    searchPanel ??= await import('./search/panel.js');
    if (request !== searchRequest) return;
    await searchPanel.openSearch(byId('collection-search'), {
      entries: () => movies,
      changed: refresh,
      view: (entry, caller) => openPanel('details', entry, caller),
      log: logCatalog,
      start: startWatching,
    });
  } catch (error) {
    feedback(error.message);
  }
};
await router.start();

// The skip link moves focus without changing the current page address.
document.querySelector('.skip').addEventListener('click', (event) => {
  event.preventDefault();
  byId('main-content').focus();
});
