# Phase 6A.1 — A connected cinema journal

AFTERCREDITS now has five addressable experiences: **Library, Watchlist, Discover, Insights, and Account & Settings**. A shared desktop glass navigation bar and mobile bottom navigation connect them. The cinema street, Splice identity, blush palette, typography, focused title projection and existing data systems remain in place.

This is a frontend release. No SQL, Worker contracts, production configuration, storage formats, credentials or live services were changed. Verification uses disposable local archives, intercepted catalog fixtures and isolated Supabase Auth/PostgREST/PostgreSQL services. No production account data was accessed.

## Audit and design decisions

The comparison baseline is `3aea352`, the merged Phase 6A implementation. Its primary destinations were split between header icons, collection shelf tabs and a bottom dock. Discover, Insights and Account occupied large dialogs with their own navigation and scrolling. Closing one removed its context; none had a useful page URL. These were information-architecture problems, not a reason to replace the approved scenery.

| Finding | Product change |
| --- | --- |
| Primary destinations were distributed across unrelated controls. | Four consistently labelled navigation destinations, plus a common account control, Add title and collection-search shortcut. Active-page indication is shared by desktop and mobile. |
| The first view prioritized the screening stage over efficient browsing. | Gallery is the default **only when no valid layout preference exists**. Screening Room and Compact remain available; existing saved preferences are respected. |
| Watched and planned titles competed for space in the same shelf selector. | Library owns watched titles and Favorites; Watchlist has its own heading, planned counts and Tonight’s Pick invitation. Movies/TV Series remain recognizable in both. |
| Large dialogs duplicated the application shell and trapped long content in internal scroll panes. | Discover, Insights and Account are document-scrolling pages. Only focused tasks use dialogs. Account section shortcuts open the same routed page. |
| The collection was visually subordinate to its surrounding controls. | A six-column desktop/two-column phone poster gallery, restrained captions, consistent frames and compact media/view/search controls put the archive first. Paging still bounds mounted records. |
| Different reading tasks used the same presentation. | Discover uses one featured recommendation and a short poster selection; Insights pairs an editorial identity with the taste map; Account uses a quiet reading surface and persistent section navigation. |

The material tokens in `css/product.css` distinguish navigation, reading surfaces and poster captions. Blur is reserved for a few structural surfaces rather than every poster. Environmental color remains visible, with stronger text colors and deliberate reading backgrounds. Mobile navigation is fixed to the safe bottom edge; the top bar keeps account, Add title and collection search accessible. Touch actions have generous targets. Existing motion utilities drive focused dialogs; page entrances are short, interruptible CSS effects with reduced-motion alternatives.

Rendered review also removed inherited navigation-pill styling, excess collection spacing, a tablet poster overflow and cramped statistics labels. Discover’s title preview is a focused dialog; Wrapped is a separate full-screen dialog which returns to its originating Insights section. Both restore focus to their actual initiating control.

## Routes and shared architecture

| URL fragment | Experience |
| --- | --- |
| `#/library` | Watched movies and series, existing filters and all three layouts |
| `#/library/favorites` | Explicitly chosen favorites |
| `#/watchlist` | Planned titles and Tonight’s Pick |
| `#/discover`, `#/discover/explore` | For You / Explore |
| `#/insights`, `#/insights/viewing` | Cinema DNA / viewing facts; Wrapped opens from either |
| `#/account` | Sign-in for configured guests, overview for signed-in users |
| `#/account/overview`, `/profile`, `/preferences`, `/data`, `/security` | Account sections; each abbreviated path uses the `#/account` prefix |

`js/router.js` validates a small route allowlist, manages browser history, document titles, active links, heading focus and scroll positions. Unknown paths recover to Library. Fragments work under a GitHub Pages repository subpath without rewrites. The skip link focuses the current main content without changing its URL. Modified clicks retain normal browser link behavior.

There is still **one** collection/account/sync system. `js/app.js` owns that state and supplies snapshots and callbacks to the page modules. Discover and Insights code/styles load when first opened; Account code also loads on demand. Activation tokens and cancellation prevent a late import, stylesheet or catalog response from reopening a page that has been left. Leaving Discover cancels its requests. Collection updates refresh derived page content only while active; returning to Library renders the latest shared snapshot. Library page selection is remembered in memory by shelf, media and layout, while existing scoped filters/layout/sort persistence is unchanged.

An account switch still reloads the security scope. This intentional reload discards the previous account’s projections and forms. Ordinary navigation and account-section changes do not reload. Successful sign-in opens Library; sign-out returns to the account sign-in address; an interrupted first connection resumes into the private Library. Pending editor saves continue to guard navigation. Common actions also wait for an active authentication transaction.

No global-search engine was introduced. The common search action focuses the established collection search, opening Library when needed. Add title, catalog validation, ratings, watched transitions, notes, favorites, backups, import/recovery and sync mutations retain their existing implementations.

## Offline upgrade safety

The shell release is `6a.1-pages.1`; its manifest adds `js/router.js` and `css/product.css`. Existing lazy page assets remain included for authenticated offline reopening. Caching those public files does not execute inactive pages or issue catalog queries.

The service-worker fetch allowlist now removes the URL **fragment** before matching a public asset. A navigation Request can retain that fragment; without normalization, a hash-routed offline reload misses the cached shell. Query strings and arbitrary paths remain outside the allowlist. There is no cache for account/API responses and no change to storage keys, sessions, queues or recovery formats.

The worker keeps the established waiting-update behavior: it does not force `skipWaiting` into an existing session. The upgrade regression starts on the actual Phase 6A checkout, waits with old tabs open, activates the new shell after closure, and verifies exact session/cache/preference bytes, offline route reopening and a queued rating edit.

Deployment remains the existing GitHub Pages workflow: review and merge the frontend PR, allow Pages to publish the complete commit, then close/reopen old tabs to activate the waiting shell. **No Supabase migration, Worker deployment or configuration edit is needed.** Keep the Phase 6A operational checklist and existing staged journal compatibility requirements. A rollback must publish a complete compatible frontend revision with a fresh shell release identifier; do not hand-clear user storage or mix asset versions.

## Actual before-and-after captures

All captures are real Chromium screenshots at 1440 × 960 and 390 × 844. The same synthetic titles and repository-owned artwork fixtures were used on both revisions. These illustrate the interface; they are not claims of live TMDB results or screenshots of a real user’s archive. The baseline retains its default Screening Room; the new-user result defaults to Gallery.

| Experience | Desktop before → after | Mobile before → after |
| --- | --- | --- |
| Library | [Before](captures/before/library-desktop.webp) → [After](captures/after/library-desktop.webp) | [Before](captures/before/library-mobile.webp) → [After](captures/after/library-mobile.webp) |
| Watchlist | [Before](captures/before/watchlist-desktop.webp) → [After](captures/after/watchlist-desktop.webp) | [Before](captures/before/watchlist-mobile.webp) → [After](captures/after/watchlist-mobile.webp) |
| Discover | [Before](captures/before/discover-desktop.webp) → [After](captures/after/discover-desktop.webp) | [Before](captures/before/discover-mobile.webp) → [After](captures/after/discover-mobile.webp) |
| Insights | [Before](captures/before/insights-desktop.webp) → [After](captures/after/insights-desktop.webp) | [Before](captures/before/insights-mobile.webp) → [After](captures/after/insights-mobile.webp) |
| Account sign-in | [Before](captures/before/account-desktop.webp) → [After](captures/after/account-desktop.webp) | [Before](captures/before/account-mobile.webp) → [After](captures/after/account-mobile.webp) |

Additional Account overview: [desktop](captures/after/account-overview-desktop.webp), [mobile](captures/after/account-overview-mobile.webp).

## Measured performance

[Raw runs and method](performance.json) · [Reproducible benchmark](../../tests/product_perf.py)

Five alternating fresh-context runs per revision, Chromium 156, localhost, 1152 × 760, reduced motion, no CPU/network throttling. Both revisions use the same 1,000-title manual archive and an explicit Gallery preference. Poster stepping switches to Screening Room on both. Catalog requests use the same intercepted responses. Timings include DOM/layout work, not live network latency.

| Median, milliseconds unless noted | Phase 6A | Phase 6A.1 |
| --- | ---: | ---: |
| Initial collection ready | 161.6 | 174.4 |
| Mounted gallery entries | 24 | 24 |
| Add-title opening | 20.0 | 19.4 |
| Poster step | 4.6 | 4.7 |
| Search and render | 31.2 | 29.1 |
| First Insights opening | 65.4 | 52.1 |
| First Discover selection | 99.8 | 70.8 |
| Discovery catalog requests | 1 | 1 |

Startup was 12.8 ms slower in this sample; this release does **not** claim a startup speedup. Lazy page opening improved in the matched runs, while search, editor and poster timings remain similar. Five local runs are not a statistical performance guarantee, a field measurement or a simulation of the previously reported corporate-network stalls. No speculative image pipeline, service or dependency was added.

## Verification

[Recorded suite results](test-results.json) · [Routing and page browser checks](../../tests/product.browser.py) · [Route/default-preference tests](../../tests/router.test.mjs)

The suite record contains exact commands, exit codes and output. The Node run passed all 66 tests; all 13 existing browser suites, the additional routing suite, the shell-upgrade suite and the isolated authorization/restore suite passed. Existing tests were adapted from dialog-close/shelf navigation to page navigation; their data and security assertions remain. Stage-specific tests explicitly select Screening Room instead of assuming it is the new-user default.

Coverage includes:

- All five pages, supported section URLs, refresh, unknown routes, back/forward, scroll/focus restoration, rapid interrupted navigation and delayed page activation.
- Gallery default, saved layout preservation, large paged libraries, filters, original-language search and shared title workflows.
- Empty and populated archives, existing 10/100/300/1,000-record suites, desktop, 320/360/390/430/768-pixel layouts and short landscape viewports.
- Focused catalog details, rating/edit/delete flows, watchlist transitions, notes, Tonight’s Pick, Insights charts, Wrapped, share downloads and reduced-motion/animation-failure fallbacks.
- Verified signup/recovery flows on disposable Auth/SMTP, account switching, pending operations, cross-device convergence, conflicts, lost acknowledgements, offline reloads and automatic foreground synchronization.
- JSON/CSV downloads, validated import, explicit replacement, recovery, concurrent writes, storage failures and unchanged original bytes on invalid input.
- Existing Phase 6A authorization/RLS/RPC, forged-token, atomicity, receipt replay and database dump/restore checks on isolated services.
- Automated axe WCAG A/AA checks on the five pages and relevant account/catalog/insight journeys. These supplement keyboard and rendered-layout checks; they are not a claim of complete accessibility certification.

Run `node --test tests/*.test.mjs`. The existing self-contained browser suites and local-URL suites are listed with reproducible invocation details in [Phase 6A](../phase-6a/README.md#reproduction). For this phase, serve isolated configurations at the supplied URLs, run `python tests/product.browser.py <url> <capture-directory>`, and compare against a detached `3aea352` checkout with `--baseline`. `AXE_JS` can point to a local axe script for the accessibility checks. `python tests/product_perf.py <baseline-url> <current-url>` writes the benchmark JSON. Use fresh contexts and fixtures only.

## Limitations

- Browser execution here is Chromium only. Firefox/WebKit binaries are unavailable in this environment. Physical iOS/Android keyboards, safe-area behavior and screen readers still warrant device review.
- Live production TMDB, Supabase accounts, production email delivery and real remote network performance were deliberately not accessed. The account tests use real local Auth/PostgreSQL; catalog tests use intercepted, validated fixtures.
- Share URLs address pages and sections, not private title IDs, personal query strings or account identities. Library paging and scroll positions are session-memory presentation state; Discover starts a fresh catalog selection when reopened, retaining its Explore controls; existing layout/filter preferences retain their established local persistence.
- Discover needs the catalog service for a fresh selection; saved collections, Insights and previously cached application files retain their existing offline behavior. Browsers cannot promise cloud synchronization after closure.
- The shell still uses the existing scenic assets and font system. Screenshots represent their loaded state; functionality does not wait for decorative imagery.
