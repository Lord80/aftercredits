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
    lastId,
    closing = false;
  function draw(choose = false) {
    if (!dialog.open || closing) return;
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
    const eligible = genre.value
      ? pool.filter((e) => e.metadata?.genres?.some((g) => String(g.id) === genre.value))
      : pool;
    const previous = current;
    if (choose || !eligible.some((e) => e.id === current?.id)) {
      const choices = eligible.length > 1 ? eligible.filter((e) => e.id !== lastId) : eligible;
      current = choices[Math.floor(Math.random() * choices.length)];
    } else current = eligible.find((e) => e.id === current.id);
    const changed =
      current?.id !== previous?.id ||
      current?.metadata?.posterPath !== previous?.metadata?.posterPath ||
      current?.title !== previous?.title ||
      choose;
    if (current) lastId = current.id;
    get('pick-title').textContent = current?.title || 'No screenings yet.';
    get('pick-caption').textContent = current
      ? [
          current.mediaType === 'movie' ? 'Movie' : 'TV series',
          watching(current) ? 'Currently watching' : '',
          current.metadata?.releaseDate?.slice(0, 4),
        ]
          .filter(Boolean)
          .join('  /  ')
      : 'Your watchlist';
    get('pick-summary').textContent = current
      ? current.metadata?.overview || ''
      : 'Save a title for later or try another selection.';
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
  trigger.onclick = () => {
    if (dialog.open || closing) return;
    showDialog(dialog, trigger);
    draw(true);
    get('tonight-close').focus();
  };
  dialog.oncancel = (e) => {
    e.preventDefault();
    close();
  };
  get('tonight-close').onclick = close;
  get('pick-again').onclick = () => draw(true);
  type.onchange = genre.onchange = () => draw(true);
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
