import { assertScope } from './cloud/scope.js';
import { lifecycleReady } from './collection.js';
import { artwork } from './views.js';
import { planned, unfinished, watching } from './validation.js';
import { showDialog, hideDialog, arrive, timing } from './motion.js';

export function setupTonight(getEntries, viewTitle, watchTitle, startTitle) {
  const get = (id) => document.getElementById(id);
  const dialog = get('tonight'),
    type = get('pick-type'),
    genre = get('pick-genre');
  const trigger = get('tonight-open'),
    print = get('pick-print');
  let current,
    closing = false,
    helpers,
    opening = 0,
    reason = '';
  const seen = new Set();
  const preferences = () => ({
    type: type.value,
    genre: genre.value,
    runtime: get('pick-runtime').value,
    strategy: get('pick-strategy').value,
    continuing: get('pick-continue').checked,
  });
  function draw(choose = false) {
    if (!dialog.open || closing || !helpers) return;
    assertScope();
    get('pick-runtime-field').hidden = type.value !== 'movie';
    get('pick-runtime-note').hidden = type.value !== 'movie' || !get('pick-runtime').value;
    get('pick-continue-field').hidden = type.value !== 'tv';
    const pool = getEntries().filter(
      (e) => unfinished(e) && (!type.value || e.mediaType === type.value)
    );
    const genres = new Map();
    for (const e of pool)
      for (const g of e.metadata?.genres || []) genres.set(String(g.id), g.name || 'Genre ' + g.id);
    const priorGenre = genre.value;
    genre.replaceChildren(
      new Option('All genres', ''),
      ...[...genres]
        .sort((a, b) => a[1].localeCompare(b[1]))
        .map(([id, name]) => new Option(name, id))
    );
    genre.value = genres.has(priorGenre) ? priorGenre : '';
    const prefs = preferences();
    const result = helpers.eligibleTonight(getEntries(), prefs);
    const eligible = result.entries;
    const previous = current;
    if (choose || !eligible.some((e) => e.id === current?.id)) {
      const pick = helpers.chooseTonight(getEntries(), prefs, seen);
      current = pick.item;
      reason = pick.reason;
      get('pick-feedback').textContent = pick.restarted
        ? 'You’ve seen all eligible titles. A new round begins.'
        : '';
    } else {
      current = eligible.find((e) => e.id === current.id);
      reason = helpers.explainTonight(current, getEntries(), prefs);
    }
    get('pick-relax').hidden = !result.cap || !!current;
    const changed =
      current?.id !== previous?.id ||
      current?.metadata?.posterPath !== previous?.metadata?.posterPath ||
      current?.title !== previous?.title ||
      choose;
    get('pick-title').textContent =
      current?.title || (pool.length ? 'No match this time.' : 'No screenings yet.');
    get('pick-caption').textContent = current
      ? [
          current.mediaType === 'movie' ? 'Movie' : 'TV series',
          watching(current) ? 'Currently watching' : '',
          current.mediaType === 'movie' && helpers.knownRuntime(current)
            ? current.metadata.runtime + ' min'
            : '',
          current.metadata?.releaseDate?.slice(0, 4),
        ]
          .filter(Boolean)
          .join('  /  ')
      : 'Your watchlist';
    get('pick-summary').textContent = current
      ? current.metadata?.overview || ''
      : result.cap
        ? 'No saved movie with a known runtime fits this limit. Try any runtime or a different selection.'
        : 'Save a title for later or try another selection.';
    get('pick-reason').textContent = current ? reason : '';
    get('pick-reason').hidden = !current;
    get('pick-again').hidden = eligible.length < 2;
    get('pick-detail').hidden = !current;
    get('pick-watched').hidden = !current;
    get('pick-start').hidden =
      !current || current.mediaType !== 'tv' || !planned(current) || !lifecycleReady();
    if (changed || !print.childElementCount) {
      print.replaceChildren();
      if (current) {
        print.append(
          artwork(current.metadata?.posterPath, 'w342', current.mediaType, current.title)
        );
        arrive(
          print,
          { translate: '0 12px', rotate: '-2deg', scale: 0.94 },
          { duration: timing.travel }
        );
      }
    }
    print.hidden = !current;
  }
  async function close() {
    if (closing) return false;
    closing = true;
    await hideDialog(dialog, trigger);
    closing = false;
    trigger.focus({ preventScroll: true });
    return true;
  }
  trigger.onclick = async () => {
    if (dialog.open || closing || trigger.disabled) return;
    const ticket = ++opening;
    trigger.disabled = true;
    try {
      helpers = await import('./tonight-engine.js');
      assertScope();
      if (ticket !== opening || !trigger.getClientRects().length) return;
      showDialog(dialog, trigger);
      draw(true);
      get('tonight-close').focus();
    } catch {
      if (trigger.getClientRects().length) {
        showDialog(dialog, trigger);
        get('pick-title').textContent = 'Pick unavailable.';
        get('pick-summary').textContent = 'Reopen online once to download this part of the app.';
        get('pick-print').hidden = true;
        for (const id of ['pick-again', 'pick-detail', 'pick-start', 'pick-watched'])
          get(id).hidden = true;
        get('tonight-close').focus();
      }
    } finally {
      trigger.disabled = false;
    }
  };
  dialog.oncancel = (e) => {
    e.preventDefault();
    close();
  };
  get('tonight-close').onclick = close;
  get('pick-again').onclick = () => draw(true);
  type.onchange =
    genre.onchange =
    get('pick-runtime').onchange =
    get('pick-strategy').onchange =
    get('pick-continue').onchange =
      () => draw(true);
  get('pick-relax').onclick = () => {
    get('pick-runtime').value = '';
    draw(true);
    get('pick-again').hidden ? get('pick-detail').focus() : get('pick-again').focus();
  };
  get('pick-start').onclick = async (event) => {
    const id = current?.id;
    if (!id) return;
    await startTitle(current, event.currentTarget);
    if (dialog.open && current?.id === id) get('pick-watched').focus({ preventScroll: true });
  };
  get('pick-watched').onclick = async () => {
    const id = current?.id;
    if (await close()) {
      const e = getEntries().find((e) => e.id === id);
      if (e) watchTitle(e, trigger);
    }
  };
  get('pick-detail').onclick = async () => {
    const id = current?.id;
    if (await close()) {
      const e = getEntries().find((e) => e.id === id);
      if (e) viewTitle(e, trigger);
    }
  };
  return draw;
}
