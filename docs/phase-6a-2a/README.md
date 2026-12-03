# Phase 6A.2A — Intelligent Core Workflows

This frontend release connects everyday title logging and search across the approved five-page product. It retains the cinema street, Splice identity, shared application state and existing protected storage/synchronization paths.

**No SQL, Worker endpoints/contracts, credentials, account configuration, primary storage keys or backup formats changed. No production records or live infrastructure were accessed.** The comparison baseline is deployed Phase 6A.1, commit `e16c363`.

## Findings and changes

| Observed problem | Implemented behavior |
| --- | --- |
| Five local changes put a warning-colored dot on Data & backup, regardless of successful cloud sync. | Routine backup guidance no longer creates a global warning dot. Connected users see quiet independent-backup information in Data & backup. Guests retain dismissible device-local guidance. Export dates, change counters, dismissal bookkeeping and recovery protection are unchanged. |
| New watched entries silently started at 7/10. | New watched entries and planned-to-watched transitions start with an unselected **—**. Saving requires deliberate rating input. Existing ratings remain selected when editing. The underlying range starts at its neutral position only for interaction; it is never submitted without explicit selection. |
| Initial logging could not include a viewing date or notes; the detail leaf had a separate editor. | Add, Edit, Mark as watched and journal shortcuts use one logger. An optional disclosure holds the viewing date and plain-text notes. Planned entries show notes only and remain unrated. |
| Discover primarily offered watchlist saves. | Featured recommendations and catalog previews offer **Watch later** plus a restrained **Watched** action. Watched opens the same logger and asks for a rating. Tonight’s Pick also offers Mark as watched. |
| Common search navigated to the current collection’s local search field. | A focused search window is available from every main page without changing its URL. Saved records across Movies, Series, Library, Watchlist and Favorites appear first; TMDB results have their own labelled section. Existing page-specific filters/search remain unchanged. |
| A mistaken viewing status required indirect workarounds. | Change status in Edit while retaining the existing identity. Watched → planned shows an inline warning and requires explicit confirmation before clearing the rating, favorite selection and viewing date. Notes, metadata, identity and original date added are preserved. |

The five routes remain unchanged. No new navigation destination, status category, rewatch history, recommendation algorithm or catalog-identity replacement was added.

## Logging and data integrity

`js/logging.js` translates deliberate form intent into an existing `changeMovie` mutation. `js/app.js` owns the shared editor. `js/journal.js` now renders the personal detail leaf and delegates editing to that editor; it retains the existing protected favorite action.

- A single mutation saves the personal display title, rating, status, optional notes and optional viewing date. No intermediate partially saved record is created.
- The existing validator still enforces 1–10 ratings in 0.5 steps, null planned ratings, valid dates and the 12,000-character note limit. Blank dates remain unknown; no date is inferred from creation or release dates.
- A new ordinary watched record with no journal fields can retain its existing legacy-compatible shape. The already-supported `cinemaJournal` fields and envelope versions are reused when needed.
- Watched → planned clears incompatible fields only after the warning’s checkbox is checked and Save is explicitly submitted. No hidden history or placeholder rating is stored. Cancelling does not write.
- `originalEntry` concurrency checks, Web Locks, scope checks, validation, durable account queues, revisions, idempotency and three-way reconciliation remain authoritative. A record edited in another tab cannot be overwritten by an old form.
- Selecting an already-owned catalog result adopts its current entry into the logger. It preserves the original metadata snapshot instead of replacing it with a new catalog fetch. Same-name remakes and equal numeric IDs across movie/TV remain distinct.
- Contextual logging returns to Discover, Search’s originating page or Watchlist without changing their filters or scroll position. Journal/Mark-watched shortcuts from a saved detail pane return to that detail pane. Only one focused dialog is open at a time.

The guest archive retains its established memory-only fallback and visible storage warning when browser storage fails. Account writes still require durable storage. This phase does not change those recovery semantics or claim that a generated download is safely stored elsewhere.

## Unified search

`js/search/panel.js`, `js/search/engine.js` and `css/search.css` are lazy-loaded on first use. The shared header action is named **Search titles**.

- Local results reuse `js/discovery.js`: Unicode-normalized, case-insensitive token matching of personal, catalog and original titles, existing deterministic relevance ordering, and recent ordering for an empty query. They use the active shared archive; no separate collection or persistent search index is created.
- Up to 12 saved records are rendered, with the total matching count. Status, rating and explicit favorite selection are shown. Local search remains available offline, including after an installed shell reopens offline.
- Catalog queries require two characters, wait 300 ms and issue at most one existing movie-search request and one TV-search request per settled term. Requests are cancelled on input changes, dismissal, route changes and offline transitions. Existing catalog validation, timeout and redirect protections remain in use.
- The result window shows at most six movie and six TV matches, interleaved. An in-memory cache retains at most 12 successful public query responses for five minutes. It stores no ratings, notes, ownership decisions, sessions or private titles from local entries; nothing is persisted as a second archive.
- External results resolve ownership by **media type + TMDB ID**, never by display title. Owned results expose View title or Mark as watched. Unsaved results offer Watch later and Watched. A watchlist save uses `changeMovie`, then immediately refreshes shared results. The recommendation engine continues to exclude owned identities.
- Current collection changes refresh visible actions without another catalog request. Stale search responses are ignored. Pending saves block dialog dismissal/navigation until their existing protected mutation resolves. Scope changes retain the established full-page account guard and cannot carry results or forms into another account.
- Offline, unavailable, partial and empty catalog responses are labelled honestly; they do not suppress local results. A failed details request can still use the validated search summary, matching the existing picker behavior.

Native search fields can consume Escape to clear text. The search window now handles Escape explicitly to close, cancel outstanding requests and restore focus. Enter moves to the first result action. Results remain ordinary semantic buttons, without an unnecessary custom listbox/keyboard model.

## Save status and backup guidance

Global save status remains driven by the existing sync lifecycle and storage notice, independently of backup counters:

| Condition | Global presentation |
| --- | --- |
| Guest collection | On this device |
| Account mutation pending or in flight | Saving changes |
| Account offline | Offline · on this device |
| Successful sync with no pending/flight work | All changes saved |
| Genuine sync conflict/error | Needs attention |
| Unavailable/protected device storage | Check device storage |

A backup reminder cannot change a synchronized account to a warning state. Cloud saving and an independent downloadable backup remain separate protections. Local recovery snapshots still do not survive browser-data deletion. The app does not promise execution after the browser closes.

## Rendered review and captures

These are actual Chromium screenshots from isolated browser fixtures, with the repository’s original artwork standing in for remote poster/backdrop images. They are not production collections or screenshots of live TMDB responses. Both revisions use the same viewport, fixture, fonts and reduced-motion setting.

| Journey | Before, desktop / mobile | After, desktop / mobile |
| --- | --- | --- |
| New title: default score → deliberate selection | [1280px](captures/before/new-title-1280.webp) · [390px](captures/before/new-title-390.webp) | [1280px](captures/after/new-title-1280.webp) · [390px](captures/after/new-title-390.webp) |
| Journal: separate inline form → shared logger | [1280px](captures/before/journal-1280.webp) · [390px](captures/before/journal-390.webp) | [1280px](captures/after/journal-1280.webp) · [390px](captures/after/journal-390.webp) |
| Common search: collection shortcut → local + catalog | [1280px](captures/before/common-search-1280.webp) · [390px](captures/before/common-search-390.webp) | [1280px](captures/after/common-search-1280.webp) · [390px](captures/after/common-search-390.webp) |
| Combined rating, date and notes | — | [Desktop](captures/after/logging-1280.webp) · [Mobile](captures/after/logging-390.webp) |
| Informed status correction | — | [Desktop](captures/after/correction-1280.webp) · [Mobile](captures/after/correction-390.webp) |

The logger reuses the floating catalog/rating composition, adding a compact personal leaf instead of another screen. The search window has a stable input/header, scrollable results and clear local/catalog separation. Phone actions have 44px touch targets. Short editor viewports retain the established fixed Save/Cancel row and internal scrolling. Actual checks covered 320, 360, 390, 430, 768 and 844px widths, including 390×385 and 844×390 short/landscape viewports. These approximate constrained keyboard layouts; they are not physical keyboard tests.

## Measurements

[Matched raw measurements](performance.json) · [New unified-search measurements](search-performance.json)

Five alternating fresh-context runs per revision in Chromium 156, localhost, 1152×760, reduced motion, no CPU/network throttling, identical 1,000-title manual fixtures and intercepted catalog responses. Gallery is explicitly selected on both revisions. The editor and lazy-page timings include layout. Medians in milliseconds:

| Operation | Phase 6A.1 | This release |
| --- | ---: | ---: |
| Collection ready | 211.1 | 133.9 |
| Open title editor | 22.3 | 25.6 |
| Poster step | 4.8 | 4.7 |
| Existing collection search/render | 25.4 | 23.8 |
| Insights open | 54.5 | 60.0 |
| Discover selection ready | 89.9 | 90.3 |
| Mounted gallery records | 24 | 24 |
| Discovery catalog requests | 1 | 1 |

This release makes **no startup speedup claim**: the local startup difference is subject to host/cache variability, and no corresponding startup optimization was undertaken. The small editor/Insights timing differences are reported rather than hidden. These samples are not field performance or a simulation of corporate-network request stalls.

For the new search window, five fresh contexts at 1280×900 with 1,000 mixed movie/TV watched/planned records measured **46.9 ms** median first open (including lazy JS/CSS and layout), and **11.9 ms** for an offline local query plus result rendering/layout. Only 12 local result rows were mounted. There was no equivalent global-search window in the baseline, so no artificial before/after ratio is presented. The shared immutable entry references reuse the discovery engine’s normalization cache; catalog requests and artwork never block local matches.

## Verification

[Recorded suite results](test-results.json)

- **71 Node tests passed**, including new deliberate-rating, status-correction, atomic-field preservation, stale-edit, duplicate, storage-failure, Unicode/mixed-media search, render-bound and cache tests.
- All **17 existing regression suites** passed (including the Node run): account/auth, Account Center, cloud synchronization, picker, journal, Insights, Discover, Data Vault, discovery layouts, motion, final layout polish, perfection, readiness, routed product journeys, service-worker upgrade and RPC/RLS authorization/restore integration.
- Two additional targeted browser suites cover the new workflows: `tests/workflows.browser.py` and `tests/workflows-cloud.browser.py`.
- Targeted browser coverage includes deliberate half-point ratings; combined initial logging; owned catalog selection; direct Watched from Discover and search; Tonight’s Pick; both status directions; informed clearing; identity/date/notes preservation; cross-media/original-language search; cache reuse, debounce, cancellation, errors and retry; immediate action updates from another tab; stale form rejection; focus/route preservation; short mobile layouts; and reduced motion.
- Real isolated Auth/PostgREST/PostgreSQL services and disposable users verified offline pending changes, truthful saving/offline indicators, synchronized status corrections, concurrent independent notes edits, new watched ratings, synchronized backup-reminder independence, sign-out from another tab and search isolation after switching accounts. No production account was used.
- The upgrade suite starts with `e16c363`, installs the new waiting worker, closes old clients and verifies offline reopening with sessions, pending edits and scoped presentation preferences intact. New search/logging modules are in the same versioned offline shell. There is no forced `skipWaiting` or storage reset.
- Axe WCAG A/AA checks passed for the affected logger/search states and the existing page suites. Keyboard and rendered overflow/focus checks supplement these automated checks; this is not an accessibility certification.

Existing journey tests were adapted where intentional behavior changed: new watched saves explicitly choose ratings, old journal controls use the shared logger, and the common search shortcut remains on its originating route. Data-preservation and security assertions were retained. Stage-specific upgrade tests explicitly select Screening Room rather than assuming a new-user default.

### Reproduction

Use disposable origins and the existing isolated service fixtures described in [Phase 6A](../phase-6a/README.md#reproduction). Test URLs must serve fixture public configuration, not production credentials. The catalog/browser suites intercept external requests; the cloud suite starts its own isolated site and services.

```sh
node --test tests/*.test.mjs
AXE_JS=/path/to/local/axe.min.js python tests/workflows.browser.py <fixture-url> <capture-folder>
python tests/workflows-cloud.browser.py
python tests/discovery-upgrade.browser.py <e16c363-checkout>
python tests/workflows_captures.py <baseline-fixture-url> <current-fixture-url> <capture-folder>
python tests/product_perf.py <baseline-fixture-url> <current-fixture-url>
python tests/workflows_perf.py <current-fixture-url>
```

The test-results file lists every existing suite invocation. All automation uses isolated fixtures. No test should be pointed at an actual user's browser profile or account.

## Exact deployment requirements

1. Review this pull request and the recorded tests. Confirm the deployment already has the existing Phase 4B/migration 002 journal activation and deployed Phase 5A Worker; those are existing prerequisites, not new changes to apply for this phase.
2. Preserve `js/cloud-config.js`, `js/config.js`, `js/account-config.js`, `js/journal-config.js`, `worker/wrangler.toml`, existing Supabase settings and secrets. **No Worker deployment, SQL execution, credential rotation or production-setting change is required.**
3. After approval, manually merge the complete frontend commit into the branch used by GitHub Pages (the documented setup is `main`, repository root). Keep the existing Pages configuration. No build step or dependency installation is needed. Deploy the HTML, CSS, JavaScript and `offline.js` from the same commit, including `js/logging.js`, `js/search/engine.js`, `js/search/panel.js`, `css/logging.css` and `css/search.css`.
4. The shell release is **`6a.2a-workflows.1`**. Let its complete manifest install. Existing open clients retain their current compatible shell; close all AFTERCREDITS tabs and reopen to activate the waiting version. Do not clear site data, caches manually, sessions or queues as an upgrade step. There is no storage migration to run.
5. Smoke-test on a disposable beta account/guest archive: open all five routes, search local+catalog, save a watched title with an explicit half-point rating and optional notes, save a planned title without a score, confirm a status correction, reload offline, reconnect and verify all pending changes are saved. Check Data & backup independently from global sync status.
6. If rollback is necessary, revert the frontend to the approved Phase 6A.1 files and publish a **new unique offline release identifier**. The stored fields and protocol remain compatible; do not downgrade the schema, remove journal data or clear pending operations. Let all clients close before the replacement shell takes control.

The task prepares a reviewable pull request only; it does not merge or deploy it.

## Limitations

- Chromium automation was available. Firefox/WebKit, physical iOS/Android keyboards, assistive screen readers and real-device safe areas were not verified in this phase.
- Production TMDB availability, production Supabase accounts and real internet/corporate-network latency were deliberately not exercised. Catalog tests use validated intercepted responses; cross-device tests use real isolated database/auth services.
- Local search shows the first 12 ranked matches. Existing Library/Watchlist filters and paged layouts remain the tools for exhaustive browsing. Catalog search shows a bounded first selection, not an endless feed.
- Search caches public metadata in memory only. Fresh external search and uncached artwork require a connection. Current titles and cached application files remain available offline.
- Browser downloads, local snapshots and cloud synchronization remain distinct protections. Actual downloaded-file retention and synchronization after browser closure cannot be guaranteed by the frontend.
