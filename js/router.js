// One hash router, one collection. History stores presentation state only.
const sections = {
  library: ['', 'favorites'],
  watchlist: [''],
  discover: ['', 'explore'],
  insights: ['', 'viewing'],
  account: ['', 'overview', 'profile', 'preferences', 'data', 'security'],
};
export function parseRoute(hash = '') {
  const path = hash.replace(/^#/, '').replace(/\/$/, '') || '/library';
  const [page, section = '', ...extra] = path.slice(1).split('/');
  if (
  !path.startsWith('/') ||
  extra.length ||
  !Object.hasOwn(sections, page) ||
  !sections[page].includes(section)
)
    return { page: 'library', section: '', path: '/library', recovered: true };
  return { page, section, path: '/' + page + (section ? '/' + section : ''), recovered: false };
}
const titles = {
  library: 'Library',
  watchlist: 'Watchlist',
  discover: 'Discover',
  insights: 'Insights',
  account: 'Account & Settings',
};
export function createRouter({ before, leave, enter, failed }) {
  let active,
    controller,
    sequence = 0;
  const positions = new Map();
  const id = () => globalThis.crypto.randomUUID();
  history.scrollRestoration = 'manual';
  function state(route) {
    const old = history.state?.aftercreditsRoute;
    if (old?.path === route.path && typeof old.key === 'string') return old;
    const value = { key: id(), path: route.path };
    history.replaceState({ ...history.state, aftercreditsRoute: value }, '', '#' + route.path);
    return value;
  }
  async function transition() {
    const route = parseRoute(location.hash);
    if (active?.route.path === route.path && !route.recovered) return;
    if (before && !before()) {
      if (active)
        history.replaceState(
          { ...history.state, aftercreditsRoute: active.state },
          '',
          '#' + active.route.path
        );
      return;
    }
    if (active) positions.set(active.state.key, { x: scrollX, y: scrollY });
    controller?.abort();
    controller = new AbortController();
    const signal = controller.signal;
    const serial = ++sequence;
    leave?.();
    const entry = state(route);
    active = { route, state: entry };
    document.body.dataset.page = route.page;
    document.title = titles[route.page] + ' — AFTERCREDITS';
    for (const link of document.querySelectorAll('[data-route]')) {
      const target = parseRoute('#' + link.dataset.route);
      if (
        target.page === route.page &&
        !link.classList.contains('brand') &&
        !link.classList.contains('footer-brand')
      )
        link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
    try {
      const heading = await enter(route, signal);
      if (signal.aborted || serial !== sequence) return;
      // Let native history focus/scroll restoration finish before applying ours.
      await new Promise(requestAnimationFrame);
      if (signal.aborted || serial !== sequence) return;
      heading?.focus({ preventScroll: true });
      const position = positions.get(entry.key);
      window.scrollTo({ left: position?.x || 0, top: position?.y || 0, behavior: 'instant' });
    } catch (error) {
      if (!signal.aborted) failed(error, route);
    }
  }
  async function navigate(path, { replace = false } = {}) {
    const route = parseRoute('#' + path);
    if (active?.route.path === route.path) return;
    if (before && !before()) return;
    if (active) positions.set(active.state.key, { x: scrollX, y: scrollY });
    history[replace ? 'replaceState' : 'pushState'](
      { aftercreditsRoute: { key: id(), path: route.path } },
      '',
      '#' + route.path
    );
    await transition();
  }
  document.addEventListener('click', (event) => {
    const link = event.target.closest('a[data-route]');
    if (
      !link ||
      event.defaultPrevented ||
      event.button ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    navigate(link.dataset.route);
  });
  window.addEventListener('popstate', transition);
  window.addEventListener('hashchange', transition);
  return { start: transition, navigate, current: () => active?.route };
}
