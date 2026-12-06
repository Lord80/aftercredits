# Phase 6A.3.1 — Detail viewport fitting

The original projection combined 144px of outer vertical padding, width-based headings up to 77px, generous panel padding, and expanding metadata/journal sections. At laptop heights even a standard description could overflow. The two-column layout, poster proportions, backdrop, glass, colors, controls and animations are unchanged.

`motion.js` measures layout before the existing entrance animation. Original styling is retained whenever it fits. Otherwise CSS first reduces padding, spacing and metadata density, then uses a height-aware heading and a 15px minimum description at the denser tier. Poster height is bounded for short windows. A ResizeObserver rechecks viewport, font and content changes only while the dialog is open; animation transforms do not affect measurement. Mobile retains its existing composition. No content is truncated or removed, and the existing scroller remains available for long prose, notes and small/zoomed viewports.

## Focused verification

`python tests/detail-viewport.browser.py` passed in Chromium using isolated archives and intercepted fixture artwork:

- Standard movie, exceptionally long movie title, and metadata-heavy series at **1366×768**, **1920×1080** and **390×844**.
- Desktop scroll overflow changed from **61 / 467 / 363px to 0 / 0 / 0px** at 1366×768, and **0 / 192 / 70px to 0 / 0 / 0px** at 1920×1080 for those fixtures. The spacious standard title and mobile sizing retain their original styles.
- Poster aspect ratio, full title/description text, resize restoration, normal/reduced motion, reachable controls, Escape/focus restoration and unchanged stored collection bytes checked.
- Exceptionally long descriptions/notes and a 683×384 available viewport retain accessible scrolling without horizontal overflow. This is a small-viewport check, not a physical-device browser-zoom test.

Actual inspected captures: [desktop series](captures/desktop-series.webp) · [mobile long title](captures/mobile-long-title.webp). Fixtures use repository artwork, not live TMDB or production data. Firefox/WebKit and physical mobile devices were not tested; unrelated historical suites were not repeated.

## Deployment

Review and merge the PR through the existing GitHub Pages workflow. Offline release: **`6a.3.1-detail.1`**; changed runtime files are already in the manifest. Open online and close/reopen old tabs after the shell update completes. Do not clear site data. No backend, SQL, Worker, credentials, configuration or storage changes; no automatic merge or deployment.
