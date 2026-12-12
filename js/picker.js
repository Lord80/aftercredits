import { configured, details, imageUrl, search } from './catalog.js';
import { arrive, canMove, focusPrint, timing } from './motion.js';
import { viewingLabel } from './validation.js';
import { artwork, catalogHints, resultButton } from './views.js';

const get = (id) => document.getElementById(id);
const query = get('catalog-query'),
  status = get('catalog-status'),
  list = get('matches'),
  type = get('movie-form').elements['media-type'];
let controller,
  timer,
  picked = null,
  mode = 'manual',
  callbacks = {},
  editing = null,
  managing = null;
function cancel() {
  clearTimeout(timer);
  controller?.abort();
}
function setReady(ready) {
  get('save').disabled = get('save-another').disabled = !ready;
}
function resetResults() {
  cancel();
  picked = null;
  get('catalog-consent').checked = false;
  get('catalog-consent-label').hidden = true;
  get('form-error').textContent = '';
  get('title').removeAttribute('aria-invalid');
  query.removeAttribute('aria-invalid');
  list.replaceChildren();
  get('picked').replaceChildren();
  get('picked').hidden = true;
  get('lookup-fields').hidden = false;
  get('retry').hidden = true;
  delete status.dataset.loading;
  delete status.dataset.error;
  status.textContent = '';
  setReady(mode !== 'lookup');
}
function setMode(value) {
  mode = value;
  resetResults();
  const lookup = value === 'lookup';
  get('lookup-mode').setAttribute('aria-pressed', String(lookup));
  get('manual-mode').setAttribute('aria-pressed', String(!lookup));
  get('manual-panel').hidden = lookup && !editing;
  get('catalog-panel').hidden = !lookup;
  get('title').required = Boolean(editing) || !lookup;
  if (get('editor').open)
    arrive(lookup ? get('catalog-panel') : get('manual-panel'), {
      translate: '0 5px',
      opacity: 0.69,
    });
  if (lookup && query.value.trim()) schedule();
}
function schedule() {
  resetResults();
  const term = query.value.trim();
  if (!term) return;
  status.dataset.loading = 'true';
  status.textContent = 'Searching TMDB…';
  controller = new AbortController();
  const signal = controller.signal;
  timer = setTimeout(async () => {
    try {
      const hits = await search(type.value, term, signal);
      if (signal.aborted) return;
      status.textContent = hits.length
        ? 'Choose the matching title.'
        : 'No titles found. Try the original title or a different spelling.';
      const batch = document.createDocumentFragment();
      const hints = catalogHints(hits);
      for (const item of hits) {
        const button = resultButton(item, false, hints.get(item));
        const existing = callbacks.findSaved?.(item);
        if (existing) {
          const tag = document.createElement('small');
          tag.textContent =
            existing.id === editing?.id
              ? 'Current catalog match'
              : viewingLabel(existing) + ' · already in your archive';
          button.querySelector('.match-info').append(tag);
        }
        button.addEventListener('click', () => choose(item, button, hints.get(item)));
        batch.append(button);
      }
      list.append(batch);
      if (canMove())
        [...list.children]
          .slice(0, 6)
          .forEach((button, i) =>
            arrive(
              button,
              { translate: '0 8px', scale: 0.97, opacity: 0.55 },
              { delay: (i * timing.beat) / 2 }
            )
          );
    } catch (error) {
      if (signal.aborted) return;
      status.textContent = error.message.includes('busy')
        ? error.message
        : 'Search is unavailable. Retry or enter your title manually.';
      status.dataset.error = 'true';
      get('retry').hidden = false;
    } finally {
      if (!signal.aborted) delete status.dataset.loading;
    }
  }, 300);
}
async function choose(item, button, hint) {
  const existing = callbacks.findSaved?.(item);
  if (managing && existing && existing.id !== editing.id) {
    get('form-error').textContent =
      'That catalog title is already saved. Choose a different match; entries will not be merged.';
    return;
  }
  if (!managing && existing) {
    callbacks.selected?.(item);
    return;
  }
  const source = canMove() && button?.querySelector('.artwork')?.getBoundingClientRect();
  resetResults();
  controller = new AbortController();
  const signal = controller.signal;
  const panel = get('picked');
  panel.hidden = false;
  get('lookup-fields').hidden = true;
  const selected = resultButton(item, true, hint);
  const change = document.createElement('span');
  change.className = 'change-match';
  change.textContent = managing === 'refresh' ? 'Refresh preview' : 'Change selection';
  selected.querySelector('.match-info').append(change);
  selected.addEventListener('click', () => {
    if (managing === 'refresh') return;
    schedule();
    query.focus();
  });
  panel.append(selected);
  status.dataset.loading = 'true';
  status.textContent = 'Loading title details…';
  selected.focus({ preventScroll: true });
  focusPrint(selected.querySelector('.artwork'), source);
  try {
    const full = await details(item, signal);
    if (signal.aborted) return;
    picked = full;
    selected.querySelector('.match-info strong').textContent = full.metadata.title;
    selected.querySelector('.match-info small').textContent =
      (full.metadata.releaseDate?.slice(0, 4) || 'Year unavailable') +
      ' · ' +
      (full.mediaType === 'tv' ? 'TV series' : 'Movie');
    if (full.metadata.posterPath !== item.metadata.posterPath)
      selected
        .querySelector('.artwork')
        .replaceWith(
          artwork(full.metadata.posterPath, 'w185', full.mediaType, full.metadata.title)
        );
    if (managing) {
      get('catalog-consent-label').hidden = managing !== 'replace';
      get('catalog-before').textContent =
        managing === 'refresh'
          ? 'Updated catalog details are ready. Save changes to apply them.'
          : 'Replace ' +
            (editing.tmdbId
              ? 'TMDB ' + editing.tmdbId + ' · ' + (editing.metadata?.title || editing.title)
              : 'this manual entry’s catalog details') +
            ' with TMDB ' +
            full.tmdbId +
            ' · ' +
            full.metadata.title +
            '?';
    }
    const backdrop = imageUrl(full.metadata.backdropPath, 'w780');
    if (backdrop) {
      const image = new Image();
      image.className = 'picked-backdrop';
      image.alt = '';
      image.decoding = 'async';
      image.addEventListener('error', () => image.remove(), { once: true });
      image.onload = () => {
        image.dataset.loaded = '';
      };
      image.src = backdrop;
      selected.prepend(image);
    }
    const names = (full.metadata.genres || []).map((genre) => genre.name).filter(Boolean);
    if (names.length) {
      const genres = document.createElement('small');
      genres.textContent = names.slice(0, 2).join(' · ');
      change.before(genres);
    }
    status.textContent = 'Title selected.';
  } catch {
    if (signal.aborted) return;
    if (managing) {
      status.textContent =
        'Catalog details could not be verified. Retry the catalog action or cancel it to edit personal information.';
      status.dataset.error = 'true';
    } else {
      picked = item;
      status.textContent = 'Full details are unavailable. You can save this TMDB search result.';
    }
  }
  delete status.dataset.loading;
  setReady(Boolean(picked));
  if (!managing) callbacks.selected?.(picked);
}
get('lookup-mode').addEventListener('click', () => {
  setMode('lookup');
  query.focus();
});
get('manual-mode').addEventListener('click', () => {
  setMode('manual');
  get('title').focus();
});
query.addEventListener('input', schedule);
query.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    (list.querySelector('button') ?? get('picked').querySelector('button'))?.focus();
  }
});
get('retry').addEventListener('click', () => {
  schedule();
  query.focus();
});
get('add-type').addEventListener('change', (event) => {
  arrive(
    event.target.closest('label').querySelector('.icon'),
    { translate: (type.value === 'tv' ? '-3px' : '3px') + ' 0', scale: 0.86 },
    { duration: timing.tap }
  );
  setMode(mode);
});
export function startPicker(mediaType, isEdit, options = {}) {
  callbacks = options;
  editing = options.entry || null;
  managing = null;
  get('catalog-management').hidden = !editing;
  get('catalog-management').open = false;
  get('catalog-change').hidden = true;
  get('metadata-refresh').hidden = !editing?.tmdbId;
  get('metadata-refresh').disabled = !configured;
  get('metadata-link').disabled = !configured;
  get('metadata-link').textContent = editing?.tmdbId ? 'Correct catalog match' : 'Link to TMDB';
  get('metadata-help').textContent = configured
    ? 'Your personal title, rating, notes and date added stay yours.'
    : 'Catalog service is not configured. Your personal information is still editable.';
  query.value = '';
  type.value = mediaType;
  get('add-options').hidden = isEdit;
  get('add-type').hidden = isEdit;
  get('lookup-mode').disabled = !configured;
  get('connection-note').hidden = configured;
  setMode(!isEdit && !options.manual && (configured || options.match) ? 'lookup' : 'manual');
  if (!isEdit && options.match) choose(options.match);
}
export function focusPicker() {
  const field = mode === 'lookup' ? (get('picked').querySelector('button') ?? query) : get('title');
  field.focus();
}
export function stopPicker() {
  cancel();
}
export function selection() {
  if (mode === 'lookup' && !picked) throw new Error('Select a verified TMDB result first.');
  if (managing === 'replace' && !get('catalog-consent').checked)
    throw Object.assign(new Error('Confirm the new catalog match before saving.'), {
      field: 'catalog-consent',
    });
  return {
    mediaType: type.value,
    ...(managing
      ? {
          catalogUpdate: {
            kind: managing,
            match: picked,
            confirmed: get('catalog-consent').checked,
          },
        }
      : { match: picked }),
    title: editing ? get('title').value : (picked?.metadata.title ?? get('title').value),
  };
}

function beginCatalog(kind) {
  if (!editing || !configured) return;
  managing = kind;
  query.value = kind === 'replace' ? editing.metadata?.title || editing.title : '';
  // Search only when the user asks for it; editing personal fields stays offline.
  setMode('lookup');
  get('catalog-change').hidden = false;
  get('catalog-before').textContent =
    'Review the exact title before saving. Your personal display title stays unchanged.';
  if (kind === 'refresh')
    choose({
      mediaType: editing.mediaType,
      tmdbId: editing.tmdbId,
      metadata: editing.metadata || { title: editing.title },
    });
  else query.focus({ preventScroll: true });
}
get('metadata-refresh').onclick = () => beginCatalog('refresh');
get('metadata-link').onclick = () => beginCatalog('replace');
get('catalog-reset').onclick = () => {
  managing = null;
  setMode('manual');
  get('catalog-change').hidden = true;
  get('metadata-link').focus({ preventScroll: true });
};

get('catalog-consent').onchange = () => {
  get('catalog-consent').removeAttribute('aria-invalid');
  get('form-error').textContent = '';
};
