# Phase 6A.3 — Visual craftsmanship & everyday usability

Refines the approved five-page product on `b7f9924` (Phase 6A.2C). The scenery, Splice identity, blush palette, shared state, protocol 3 and activated viewing lifecycle remain intact. No new product features, dependencies, storage formats or backend changes.

## Observed issues and improvements

| Observed in the rendered application | Implemented refinement |
| --- | --- |
| Mobile Library repeated introduction text and separated statistics before showing any titles. Rating and favorite controls competed over the posters. | Compact heading/statistics composition; larger five-column desktop posters; continuous poster/caption frames; aligned two-line titles and readable metadata. Favorite, edit and delete remain visible together below the artwork, with 44px mobile targets at tested widths. Date added remains in Compact and details. |
| Watchlist's full-width Tonight banner displaced the collection; series status controls were detached from browsing controls. | Tonight’s Pick sits beside the heading. Series status sits with the collection controls. Explicit Watching/Watch later poster markers distinguish unfinished states without relying on color. |
| Discover repeated detail actions and gave a single media selector an oversized control surface. | Larger featured artwork, quieter controls, clearer reading overlay, and keyboard-accessible title links. Watch later remains primary; Watched and Not interested remain secondary. Existing ranking, exclusions, feedback and browsing context are unchanged. |
| Insights used small graph labels and competing nested translucent surfaces. | Clearer axis description and title counts, larger chart labels, calmer reading surfaces, tighter DNA typography and a single-column mobile legend. No metric or taste calculation changes. |
| Mobile Account navigation clipped Security, while authentication inherited spacing from the old dialog. | All five sections fit the mobile rail; aligned reading pane and form spacing; consistent controls and less decorative profile artwork. Advanced backup/security controls stay progressively disclosed. |
| The logger split one task across separate floating panes and a detached action pill. | One coherent glass window, compact catalog/rating composition, consistent buttons and optional journal disclosure. Existing short-viewport scrolling, cancellation, deliberate half-point ratings and status safeguards remain. |

The final screenshot review also exposed a favorite-save race: navigating away before completion could call `focus()` on an absent selected shelf, showing a JavaScript error in a toast. Focus recovery now requires the original route, no open dialog, and no newer focused control; the fallback is null-safe. The walkthrough verifies successful feedback and preserved destination-heading focus.

## Essential verification

- Ran `node --test tests/*.test.mjs` **once: 83 passed, 0 failed**. Existing lifecycle, sync, backup, validation, recommendation and Worker regressions passed.
- `AXE_JS=/path/to/axe.min.js python tests/craft.browser.py` passed in Chromium. Desktop uses normal motion; mobile uses reduced motion. The targeted walkthrough covers all five pages, Gallery/Compact/Screening Room, filters, favorite navigation, watching-series controls, Tonight’s Pick, Discover preview/dismissal/Undo/Watched, unified search, 5.5-point logging with notes, Wrapped, settings and JSON download.
- Open-tab offline guest saving and persistence after reconnection/reload passed. Empty, 24-title and paginated 300-title fixtures include long titles and missing artwork. No uncaught page errors or horizontal page overflow were observed. Dialog focus restoration, selected WCAG A/AA axe checks, 360px short-viewport Save access and 360/390/430px gallery touch targets passed.
- Only the focused walkthrough was repeated to resolve observed defects. No historical browser suites or unrelated performance benchmarks were repeated. Existing lazy loading, pagination and motion utilities remain; redundant nested backdrop blur was removed where the reading surface supplies contrast.

Tests use isolated browser storage and intercepted synthetic catalog/artwork fixtures. No production accounts, collections or services were contacted. Live authentication, cross-device transport, live TMDB, Firefox/WebKit, physical mobile keyboards and deployed service-worker upgrades were **not reverified**. Automated contrast checks cover selected rendered states, not every possible artwork or assistive technology. Automatic offline shell installation remains account-only; this walkthrough does not claim guest offline reopening.

## Actual captures

These are browser captures, with repository artwork intercepted as fixture posters—not production collections or live catalog results.

| Desktop · 1440 × 960 | Mobile · 390 × 844 |
| --- | --- |
| [Library](captures/library-desktop.webp) | [Library](captures/library-mobile.webp) |
| [Discover](captures/discover-desktop.webp) | [Watchlist](captures/watchlist-mobile.webp) |
| [Account preferences](captures/account-desktop.webp) | [Insights](captures/insights-mobile.webp) |
| | [Shared logger](captures/logger-mobile.webp) |

[Before: mobile Library](captures/before-library-mobile.webp) provides one representative comparison. The revised layout brings the first poster roughly 125px higher at this viewport while preserving the three browsing modes.

## Manual deployment

1. Review and merge the PR through the normal workflow; retain GitHub Pages deployment from `main`, root `/`. **No SQL migration, Worker deployment, secrets, configuration changes or activation flags are required.** Preserve protocol 3 and the enabled lifecycle configuration.
2. Wait for the Pages deployment. The offline release is **`6a.3-craft.1`**. Every changed application file is already in its manifest; no new runtime asset is introduced.
3. Open online once, close older application tabs and reopen after the shell update completes. **Do not clear site data**: sessions, archives, queues and preferences must remain.
4. Check Library, Watchlist status controls, Discover → Watched, and Account on a disposable archive. If rollback is needed, use the compatible activated Phase 6A.2C frontend with a fresh offline release identifier. Do not revert lifecycle migrations or roll back to a pre-protocol-3 client.

This task prepares the PR only; it does not merge, deploy or modify production infrastructure.
