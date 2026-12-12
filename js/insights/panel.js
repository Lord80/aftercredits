import { analyze, periodLabel, stories, shareSummary } from './engine.js';
import { counted } from '../counts.js';
import { showDialog, hideDialog, arrive, timing } from '../motion.js';
import { artwork, icon } from '../views.js';
import { assertScope } from '../cloud/scope.js';

const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};
function button(text, action, cls = 'atlas-link') {
  const b = el('button', cls, text);
  b.type = 'button';
  b.onclick = action;
  return b;
}
let activation = 0,
  wrapped,
  wrappedTrigger,
  beforeWrappedMode,
  wrappedClosing = false,
  routeMode;
let dialog, body, periodInput, mediaInput, status, getEntries, browse, report;
let period = 'all',
  media = 'all',
  mode = 'dna',
  chapter = 0,
  styleReady,
  lastInput,
  sharePending = false;
function styles() {
  if (styleReady) return styleReady;
  styleReady = new Promise((resolve, reject) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = new URL('../../css/insights.css', import.meta.url);
    link.onload = resolve;
    link.onerror = () => {
      styleReady = null;
      link.remove();
      reject(new Error('Style unavailable'));
    };
    document.head.append(link);
  });
  return styleReady;
}
function coverage() {
  return (
    'Viewing dates recorded for ' +
    report.coverage.dated +
    ' of ' +
    counted(report.coverage.total, 'watched title') +
    '.' +
    (period === 'all' ? '' : ' Undated titles are outside this period.')
  );
}
export function leaveInsights() {
  activation++;
  if (wrapped?.open) wrapped.close();
  if (dialog) {
    dialog.querySelector('.insights-foot').before(body);
    dialog.hidden = true;
  }
  lastInput = null;
}
async function closeWrapped() {
  if (wrappedClosing || !wrapped.open) return;
  wrappedClosing = true;
  const ticket = activation;
  await hideDialog(wrapped, wrappedTrigger);
  wrappedClosing = false;
  if (ticket !== activation || dialog.hidden) return;
  dialog.querySelector('.insights-foot').before(body);
  mode = beforeWrappedMode || 'dna';
  render();
  wrappedTrigger?.focus({ preventScroll: true });
}
async function discover(filter = {}, targetShelf = 'watched') {
  const selectedMedia = media;
  const dateFilter =
    targetShelf === 'watched' || targetShelf === 'favorites'
      ? { watchedFrom: report.bounds.from, watchedTo: report.bounds.to }
      : {};
  assertScope();
  browse({ ...filter, ...dateFilter }, selectedMedia, targetShelf);
}
function heading(kicker, title, copy) {
  const head = el('header', 'atlas-heading');
  head.append(el('p', 'atlas-kicker', kicker), el('h2', '', title));
  if (copy) head.append(el('p', 'atlas-copy', copy));
  return head;
}
function metric(value, label) {
  const node = el('div', 'atlas-metric');
  node.append(el('strong', '', value), el('span', '', label));
  return node;
}
function posters(entries) {
  const list = el('div', 'atlas-prints');
  for (const entry of entries.slice(0, 3)) {
    const figure = el('figure');
    figure.append(
      artwork(entry.metadata?.posterPath, 'w342', entry.mediaType, entry.title, 'lazy'),
      el('figcaption', '', entry.title)
    );
    list.append(figure);
  }
  return list;
}
function tasteMap() {
  const wrap = el('section', 'taste-map');
  wrap.setAttribute('aria-label', 'Genre frequency and rating map');
  const header = el('header', 'map-heading');
  header.append(
    el('h3', '', 'Your taste, in focus.'),
    el('p', '', 'Rating / 10 ↑ · Share of watched titles →')
  );
  wrap.append(header);
  const ns = 'http://www.w3.org/2000/svg';
  const svg = (tag, attrs) => {
    const node = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    return node;
  };
  const chart = svg('svg', {
    viewBox: '0 0 480 370',
    role: 'img',
    'aria-label':
      'Genre map. Horizontal axis is percent of watched titles, from zero to one hundred. Vertical axis is average personal rating, from one to ten. Select a labeled genre below to browse it.',
  });
  for (const p of [0, 25, 50, 75, 100]) {
    const x = 55 + p * 3.7;
    chart.append(svg('path', { d: 'M' + x + ' 26V316', class: 'map-grid' }));
    const text = svg('text', { x, y: 339, 'text-anchor': 'middle' });
    text.textContent = p + '%';
    chart.append(text);
  }
  for (const r of [1, 4, 7, 10]) {
    const y = 316 - ((r - 1) / 9) * 290;
    chart.append(svg('path', { d: 'M55 ' + y + 'H425', class: 'map-grid' }));
    const text = svg('text', { x: 39, y: y + 4, 'text-anchor': 'end' });
    text.textContent = r;
    chart.append(text);
  }
  const xTitle = svg('text', { x: 240, y: 363, 'text-anchor': 'middle' });
  xTitle.textContent = 'Share of watched titles';
  chart.append(xTitle);
  const top = report.genres.slice(0, 6);
  const legend = el('div', 'map-legend');
  for (const [i, g] of top.entries()) {
    const x = 55 + (g.count / report.total) * 370,
      y = 316 - ((g.average - 1) / 9) * 290;
    const dot = svg('circle', {
      cx: x,
      cy: y,
      r: 8,
      class: 'taste-dot',
      'data-genre': g.key,
      'data-tone': i,
    });
    const title = svg('title', {});
    const summary = counted(g.count, 'title') + ' · ' + g.average.toFixed(1) + '/10';
    title.textContent = g.label + ' · ' + summary;
    dot.append(title);
    chart.append(dot);
    const b = button(g.label, () => discover({ genres: [g.key] }), 'map-key');
    b.dataset.tone = i;
    b.setAttribute(
      'aria-label',
      g.label +
        ', ' +
        counted(g.count, 'watched title') +
        ', average ' +
        g.average.toFixed(1) +
        ' out of ten. Open collection.'
    );
    b.append(el('small', '', summary));
    b.onmouseenter = b.onfocus = () => dot.setAttribute('r', '13');
    b.onmouseleave = b.onblur = () => dot.setAttribute('r', '8');
    legend.append(b);
  }
  wrap.append(
    chart,
    legend,
    el(
      'p',
      'atlas-note',
      top.length
        ? 'Up to six most-watched genres. Each multi-genre title counts in every listed genre.'
        : 'Saved genre metadata will bring this map into focus.'
    )
  );
  return wrap;
}
function sampleLabel() {
  return el(
    'p',
    'sample-label',
    report.dna.confidence + ' · ' + counted(report.total, 'watched title')
  );
}
function renderDNA() {
  const spread = el('div', 'atlas-spread');
  const left = el('section', 'dna-intro');
  left.append(
    heading('CINEMA DNA / ' + report.label, report.dna.name, report.dna.line),
    sampleLabel()
  );
  const stats = el('div', 'atlas-numbers');
  stats.append(
    metric(report.movie, report.movie === 1 ? 'Movie' : 'Movies'),
    metric(report.tv, 'TV series'),
    metric(report.average === null ? '—' : report.average.toFixed(1), 'Average / 10')
  );
  left.append(stats);
  if (report.total < 10)
    left.append(
      el(
        'p',
        'atlas-note',
        'A taste identity needs at least ten watched titles. Your recorded facts are already here.'
      )
    );
  else left.append(el('p', 'atlas-copy', report.dna.ratingHabit));
  if (report.favorites.length)
    left.append(
      button(counted(report.favorites.length, 'personal favorite') + ' →', () =>
        discover({}, 'favorites')
      )
    );

  const why = el('details', 'atlas-method');
  why.append(el('summary', '', 'How this identity is chosen'));
  why.append(
    el(
      'p',
      '',
      'Profiles use watched titles in this selection. With at least ten titles and 80% metadata coverage, four languages suggest World wanderer, or four release decades spanning forty years suggest Time traveler. A genre in 60% of titles with known genres suggests a genre devotee. Otherwise, Personal curator celebrates your individual choices. Rules apply in that order. A smaller collection remains an Opening chapter.'
    )
  );
  why.append(
    el(
      'p',
      '',
      'Genre data for ' +
        counted(report.coverage.genre, 'title') +
        ', release dates for ' +
        counted(report.coverage.release, 'title') +
        ' and original languages for ' +
        counted(report.coverage.language, 'title') +
        '. Rating preference requires three titles per genre.'
    )
  );
  left.append(why);
  spread.append(left, tasteMap());
  body.append(spread);
  const highlights = el('section', 'atlas-highlights');
  highlights.append(
    heading(
      'YOUR PERSONAL PRINTS',
      report.favorites.length ? 'The ones that stayed.' : 'Your high notes.',
      report.favorites.length
        ? 'Explicitly chosen favorites, independent of rating.'
        : 'A selection of your highest-rated saved titles.'
    )
  );
  highlights.append(posters(report.favorites.length ? report.favorites : report.highest));
  if (report.total) body.append(highlights);
}
function chartSection(title, description) {
  const box = el('section', 'insight-section');
  box.append(el('h3', '', title), el('p', 'atlas-note', description));
  return box;
}
function bars(rows, total, filter) {
  const list = el('div', 'atlas-bars');
  for (const row of rows) {
    const b = button('', () => discover(filter(row)), 'atlas-bar');
    const line = el('span', 'bar-label');
    line.append(el('span', '', row.label), el('strong', '', row.count));
    const track = el('span', 'bar-track'),
      fill = el('span');
    fill.style.width = (100 * row.count) / Math.max(total, 1) + '%';
    track.append(fill);
    b.append(line, track);
    list.append(b);
  }
  return list;
}
function renderViewing() {
  body.append(
    heading(
      'VIEWING INSIGHTS / ' + report.label,
      'A life in screenings.',
      'Open a genre, decade or rating to explore the matching movies and series.'
    )
  );
  const columns = el('div', 'insight-columns');
  const ratings = chartSection(
    'Your personal scale',
    report.total
      ? counted(report.total, 'rating') + ' · average ' + report.average.toFixed(1) + ' / 10'
      : 'Your ratings will appear here.'
  );
  const histogram = el('div', 'rating-histogram'),
    peak = Math.max(1, ...report.ratings.map((r) => r.count));
  for (const r of report.ratings) {
    const b = button(
      '',
      () => discover({ ratingFrom: r.rating, ratingTo: r.rating }),
      'rating-column'
    );
    b.disabled = !r.count;
    b.setAttribute('aria-label', r.rating + ' out of 10, ' + counted(r.count, 'title'));
    const count = el('small', '', r.count || ''),
      track = el('span', 'rating-track'),
      fill = el('i');
    fill.style.height = (100 * r.count) / peak + '%';
    track.append(fill);
    b.append(count, track, el('span', '', r.key));
    histogram.append(b);
  }
  ratings.append(
    histogram,
    el(
      'p',
      'atlas-note',
      report.total
        ? 'Bar heights show title counts. The tallest bar is ' + peak + '.'
        : 'Each position represents an exact half-point rating.'
    )
  );
  const genres = chartSection(
    'Worlds you return to',
    'Counts include every genre of a multi-genre title. ' +
      counted(report.total - report.coverage.genre, 'title has', 'titles have') +
      ' no genre.'
  );
  genres.append(bars(report.genres, report.total, (g) => ({ genres: [g.key] })));
  const preference = el('p', 'genre-preference');
  preference.textContent = report.highestGenres.length
    ? 'A highest-rated genre · ' +
      report.highestGenres[0].label +
      ' · ' +
      report.highestGenres[0].average.toFixed(1) +
      '/10 across ' +
      report.highestGenres[0].count +
      ' titles.'
    : 'A highest-rated genre needs at least three titles.';
  genres.append(preference);
  const decades = chartSection(
    'Across release eras',
    counted(report.total - report.coverage.release, 'title has', 'titles have') +
      ' no release date.'
  );
  decades.append(
    bars(report.decades, report.total, (g) => ({
      yearFrom: g.key.padStart(4, '0'),
      yearTo: String(Number(g.key) + 9).padStart(4, '0'),
    }))
  );
  const languages = chartSection(
    'Original languages',
    counted(report.total - report.coverage.language, 'title has', 'titles have') +
      ' no specific original language. Undetermined, multiple-language and nonlinguistic codes are excluded from diversity counts.'
  );
  languages.append(bars(report.languages, report.total, (g) => ({ languages: [g.key] })));
  const activity = chartSection(
    'Recorded viewing activity',
    coverage() +
      ' ' +
      (report.activity.length > 12
        ? 'Showing the latest twelve recorded months.'
        : 'Months with recorded viewings.')
  );
  const log = el('ol', 'activity-log');
  for (const row of report.activity.slice(-12))
    log.append(el('li', '', row.label + ' · ' + counted(row.count, 'title')));
  activity.append(log);
  if (!report.activity.length)
    activity.append(
      el(
        'p',
        '',
        'Add an optional date watched in a title’s journal to start recording viewing activity.'
      )
    );
  const next = chartSection(
    'Still to come',
    'Current watchlist across the selected media. This snapshot is independent of the viewing period.'
  );
  next.append(
    el('p', 'watchlist-total', report.watchlist.total + ' to finish'),
    el(
      'p',
      '',
      counted(report.watchlist.movie, 'movie') +
        ' · ' +
        report.watchlist.tv +
        ' series' +
        (report.watchlist.watching ? ' · ' + report.watchlist.watching + ' currently watching' : '')
    ),
    el(
      'p',
      'atlas-note',
      report.watchlist.genres
        .slice(0, 3)
        .map((g) => g.label + ' · ' + g.count)
        .join(' / ')
    ),
    button('Open watchlist →', () => discover({}, 'planned'))
  );
  columns.append(ratings, genres, decades, languages, activity, next);
  body.append(columns);
}
function setMode(next) {
  if (!report) return;
  if (next !== 'wrapped') {
    if (wrapped?.open) {
      closeWrapped();
      return;
    }
    routeMode(next);
    return;
  }
  beforeWrappedMode = mode;
  wrappedTrigger = document.activeElement;
  mode = next;
  chapter = 0;
  wrapped.append(body);
  showDialog(wrapped, wrappedTrigger);
  render();
  wrapped.querySelector('.insights-close').focus({ preventScroll: true });
}
async function share() {
  if (sharePending) return;
  sharePending = true;
  const data = shareSummary(report);
  status.textContent = 'Composing your card…';
  try {
    const { downloadCard } = await import('./share.js');
    assertScope();
    await downloadCard(data, assertScope);
    if (!dialog.hidden)
      status.textContent = 'Share card generated. It contains aggregate facts only.';
  } catch {
    if (!dialog.hidden) status.textContent = 'The card could not be generated. Please try again.';
  } finally {
    sharePending = false;
  }
}
function renderWrapped() {
  const chapters = stories(report);
  chapter = Math.min(chapter, chapters.length - 1);
  const story = chapters[chapter],
    stage = el('section', 'wrapped-stage');
  stage.dataset.chapter = story.key;
  const words = heading(story.eyebrow, story.title, story.body);
  words.querySelector('h2').id = 'wrapped-title';
  stage.setAttribute('aria-labelledby', 'wrapped-title');
  stage.append(words);
  if (['favorites', 'highlights'].includes(story.key))
    stage.append(posters(story.key === 'favorites' ? report.favorites : report.highest));
  if (story.key === 'dna') stage.append(sampleLabel());
  if (story.key === 'final')
    stage.append(
      button('Download share card', share, 'button primary'),
      button(
        'Replay',
        () => {
          chapter = 0;
          render();
        },
        'text-button'
      )
    );
  const nav = el('nav', 'wrapped-controls');
  nav.setAttribute('aria-label', 'Recap chapters');
  const previous = button('← Previous', () => step(-1), 'button secondary');
  previous.disabled = chapter === 0;
  const progress = el('div', 'wrapped-progress');
  for (const [i, c] of chapters.entries()) {
    const b = button(
      '',
      () => {
        chapter = i;
        render();
      },
      'chapter-dot'
    );
    b.setAttribute('aria-label', 'Chapter ' + (i + 1) + ' · ' + c.eyebrow);
    if (i === chapter) b.setAttribute('aria-current', 'step');
    progress.append(b);
  }
  const next = button(
    chapter === chapters.length - 1 ? 'Finish' : 'Next →',
    () => (chapter === chapters.length - 1 ? setMode('dna') : step(1)),
    'button primary'
  );
  nav.append(previous, progress, next);
  body.append(stage, nav);
  const counter = el('p', 'chapter-counter', 'Chapter ' + (chapter + 1) + ' of ' + chapters.length);
  counter.setAttribute('role', 'status');
  body.append(counter);
  arrive(stage, { translate: '0 14px', scale: 0.985, opacity: 0.35 }, { duration: timing.travel });
}
function step(direction) {
  if (!report) return;
  chapter = Math.max(0, Math.min(stories(report).length - 1, chapter + direction));
  render();
}
function render() {
  if (!dialog || dialog.hidden) return;
  const focused = document.activeElement;
  const focusName = body.contains(focused)
    ? focused.getAttribute('aria-label') || focused.textContent
    : null;
  dialog.dataset.mode = mode;
  dialog
    .querySelectorAll('[data-insight-tab]')
    .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.insightTab === mode)));
  body.replaceChildren();
  if (mode === 'wrapped') renderWrapped();
  else if (mode === 'viewing') renderViewing();
  else renderDNA();
  body.scrollTop = 0;
  dialog.querySelector('.insight-coverage').textContent = coverage();
  if (focusName) {
    const match = [...body.querySelectorAll('button')].find(
      (b) => (b.getAttribute('aria-label') || b.textContent) === focusName
    );
    (match || body).focus({ preventScroll: true });
  }
}
function update() {
  assertScope();
  const entries = getEntries();
  // Notes and descriptions do not participate in analytics or the invalidation signature.
  const signature = JSON.stringify(
    entries.map((e) => [
      e.id,
      e.title,
      e.mediaType,
      e.rating,
      e.metadata?.genres,
      e.metadata?.releaseDate,
      e.metadata?.originalLanguage,
      e.metadata?.posterPath,
      e.cinemaJournal?.status,
      e.cinemaJournal?.favorite,
      e.cinemaJournal?.watchedOn,
    ])
  );
  const key = period + '|' + media + '|' + signature;
  if (key === lastInput) return;
  lastInput = key;
  report = analyze(entries, period, media);
  periodInput.replaceChildren(
    new Option('All time', 'all'),
    ...report.periods.map((p) => new Option(periodLabel(p), p))
  );
  if (period !== 'all' && !report.periods.includes(period))
    periodInput.add(new Option(periodLabel(period), period));
  periodInput.value = period;
  render();
}
export function updateInsights() {
  if (!dialog || dialog.hidden) return;
  try {
    update();
  } catch {
    report = null;
    dialog.querySelector('.insight-coverage').textContent = '';
    body.replaceChildren(
      el(
        'p',
        'atlas-copy',
        'Some saved records need review. Open Data & backup to check your archive.'
      )
    );
    status.textContent = 'Insights unavailable for this snapshot.';
  }
}
function mount() {
  dialog = el('section', 'insights-window route-view');
  dialog.hidden = true;
  dialog.id = 'insights-dialog';
  dialog.setAttribute('aria-label', 'Insights');
  const masthead = el('header', 'page-masthead insights-masthead');
  const title = el('h1', '', 'Your cinema, in perspective.');
  title.tabIndex = -1;
  title.id = 'insights-heading';
  masthead.append(el('p', 'page-eyebrow', 'A PERSONAL CINEMA STORY'), title);
  const header = el('header', 'insights-header');
  const brand = el('div', 'insights-brand');
  brand.append(icon('insights-icon'), el('strong', '', 'Insights'));
  const tabs = el('nav', 'insight-tabs');
  tabs.setAttribute('aria-label', 'Insights sections');
  for (const [key, label] of [
    ['dna', 'Cinema DNA'],
    ['viewing', 'Viewing'],
    ['wrapped', 'Wrapped'],
  ]) {
    const b = button(label, () => setMode(key));
    b.dataset.insightTab = key;
    tabs.append(b);
  }
  header.append(tabs);
  const controls = el('div', 'insight-selectors');
  periodInput = el('select');
  periodInput.id = 'insight-period';
  mediaInput = el('select');
  mediaInput.id = 'insight-media';
  mediaInput.append(
    new Option('Movies & TV series', 'all'),
    new Option('Movies', 'movie'),
    new Option('TV series', 'tv')
  );
  for (const [label, input] of [
    ['Viewing period', periodInput],
    ['Collection', mediaInput],
  ]) {
    const field = el('label', '', label);
    field.append(input);
    controls.append(field);
  }
  periodInput.onchange = () => {
    period = periodInput.value;
    chapter = 0;
    updateInsights();
  };
  mediaInput.onchange = () => {
    media = mediaInput.value;
    chapter = 0;
    updateInsights();
  };
  body = el('div', 'insights-body');
  body.tabIndex = -1;
  const foot = el('footer', 'insights-foot');
  foot.append(el('p', 'insight-coverage'));
  status = el('p', 'insight-status');
  status.setAttribute('role', 'status');
  foot.append(status);
  dialog.append(masthead, header, controls, body, foot);
  document.getElementById('main-content').append(dialog);
  wrapped = el('dialog', 'insights-window wrapped-window');
  wrapped.id = 'wrapped-dialog';
  wrapped.dataset.mode = 'wrapped';
  wrapped.setAttribute('aria-label', 'AFTERCREDITS Wrapped');
  const bar = el('header', 'wrapped-bar');
  const exit = button('', closeWrapped, 'icon-button insights-close');
  exit.setAttribute('aria-label', 'Exit Wrapped');
  exit.append(icon('x'));
  bar.append(el('strong', '', 'AFTERCREDITS / WRAPPED'), exit);
  wrapped.append(bar);
  document.body.append(wrapped);
  wrapped.oncancel = (e) => {
    e.preventDefault();
    closeWrapped();
  };
  wrapped.onkeydown = (e) => {
    if (mode !== 'wrapped' || e.target.closest('select,input,textarea')) return;
    if (['ArrowRight', 'ArrowLeft'].includes(e.key)) {
      e.preventDefault();
      step(e.key === 'ArrowRight' ? 1 : -1);
    }
  };
  let touch;
  body.addEventListener(
    'touchstart',
    (e) => {
      touch = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
    },
    { passive: true }
  );
  body.addEventListener(
    'touchend',
    (e) => {
      if (!touch || mode !== 'wrapped' || e.target.closest('button,select')) return;
      const dx = e.changedTouches[0].clientX - touch.x,
        dy = e.changedTouches[0].clientY - touch.y;
      touch = null;
      if (Math.abs(dx) > 65 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1);
    },
    { passive: true }
  );
}
export async function openInsights(opener, snapshot, navigate, onMode, routeSection = '', signal) {
  const ticket = ++activation;
  await styles();
  if (signal?.aborted || ticket !== activation) return;
  assertScope();
  if (!dialog) mount();
  getEntries = snapshot;
  browse = navigate;
  routeMode = onMode;
  mode = routeSection === 'viewing' ? 'viewing' : 'dna';
  lastInput = null;
  status.textContent = '';
  dialog.hidden = false;
  updateInsights();
}
