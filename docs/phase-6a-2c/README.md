# Phase 6A.2C — Intelligent Discovery & Tonight’s Pick

Based on `ae61f2e`, which enables the Phase 6A.2B lifecycle. That configuration is preserved. This release changes the recommendation and selection experience, not collection formats, synchronization, SQL or Worker contracts.

## Experience and implementation

**For You** combines supported genre, original-language and release-decade preferences with explicit favorites, highly rated titles, audience quality and variety. Title-level comparisons name actual shared catalog facts: a genre plus language/decade, or two distinct genres. They never infer plot, mood or thematic similarity. Up to 24 favorite/high-rated watched records act as local anchors. Reasons state the strongest positive evidence, or honestly identify a wider-catalog selection.

Personalization requires five watched records of the selected media type and a supported non-neutral signal. A category requires three observations or two explicit favorites. Negative affinity requires an average of 4/10 or lower; sparse dislikes do not become broad exclusions. Audience scores are shrunk toward a neutral prior, and diversity penalizes repeated genres/languages/decades. All owned movie/TV identities are excluded regardless of planned, watching or watched status. Recommendation processing stays on-device; private ratings, favorite titles and notes never reach the catalog proxy. Only existing allowlisted discovery filters are sent.

**Fresh picks** first consumes eligible unseen candidates already retrieved. Each action can then request at most two catalog batches, across up to four supported strategies and five pages each. A successful request is not repeated within its retained context; a failed request permits one explicit retry. Identical successive page responses stop that strategy. Cancellation and activation checks reject late responses. Exhaustion is explained rather than triggering automatic retry loops.

Each context holds at most 400 candidates. Movie and series For You programs survive navigation independently; the four most recent Explore selections are retained. Recent presentation history keeps 400 identities per media type in tab memory. **Explore** appends six results at a time, up to 60 per selection, consuming cached candidates first and retaining existing card nodes and order. Evicted contexts and page reloads may retrieve results again through the existing bounded five-minute public catalog cache. This is a finite TMDB pool, not a search over the entire catalog.

**Not interested** immediately removes a pick and offers Undo. “How these picks work” contains Reset hidden picks. The latest 400 dismissed identities use `keyFor('aftercredits.recommendations.v1')`, isolated between guest and each project/account. Writes use the existing scope guard and Web Locks when available. Storage failures fall back to tab memory with an explicit message. This optional preference is not a rating, collection record, cloud-synchronized field or portable backup field.

**Tonight’s Pick** remains one click. “Shape tonight’s pick” optionally narrows media, genre, known movie runtime, and Taste-based/Surprise selection. Runtime limits accept only saved positive catalog movie runtimes; unknowns cannot match. “Try any runtime” explicitly relaxes an empty constrained selection. Series can prioritize currently-watching titles, without inferring episode progress. Unseen eligible alternatives are exhausted before a new round begins. Taste selection samples a weighted top five using the shared local model; Surprise is random among eligible records (or unseen watching series when that preference applies). History and controls last for the current tab only. No watchlist-wide metadata fetch occurs. View, Start watching and Mark as watched retain the protected shared workflows and deliberate rating selection.

The pure engines are in `js/discover/engine.js`, `selection.js` and `js/tonight-engine.js`; optional feedback persistence is separate in `feedback.js`. Discover and the Tonight engine load on demand. The five-page shell, identity, artwork and existing motion utilities remain intact.

## Essential verification

- Ran `node --test tests/*.test.mjs` once: **83 passed, 0 failed**. New tests cover factual similarity, conservative negatives, owned exclusions, bounded/isolated feedback, request/page/retry limits, cancellation, runtime honesty and non-repeating series selection. Existing storage, lifecycle, sync, validation, backup and Worker tests also passed. The lifecycle test now respects the already-activated configuration instead of assuming its flag is disabled.
- `python tests/intelligence.browser.py` passed in Chromium with isolated fixtures. It covers Fresh picks without extra requests, dismissal/Undo/reload/reset, bounded fetching, Explore context and DOM retention, cancelled late responses, failures and retry exhaustion, cached offline browsing, watchlist saving, account-scoped feedback, offline Tonight selection, runtime relaxation, watching-series preference and keyboard half-point completion through the shared logger. No uncaught page errors or horizontal page overflow were observed.
- Browser development checks exposed and resolved a collision with the shared dialog-dismiss attribute, For You context eviction after Explore navigation, and stale error copy crossing selections. Only this targeted walkthrough was rerun during those fixes; historical browser suites and unrelated benchmarks were not repeated.

Actual inspected captures, using synthetic titles and the repository’s original artwork intercepted as fixture posters:

| Desktop, 1440 × 960 | Mobile, 390 × 844 |
| --- | --- |
| [Discover](captures/desktop-discover.webp) | [Tonight’s Pick](captures/mobile-tonight.webp) |

Both walkthrough contexts used reduced motion. Account isolation uses simulated cached account sessions and the real scope/key code, not live authentication. Production Supabase, cross-device transport, live TMDB results, physical touch/keyboard behavior, Firefox/WebKit and a deployed-service-worker upgrade were not reverified. The public Pages verification request was blocked by this environment’s outbound policy (CONNECT 403). Repository activation was verified; no production data or settings were accessed. Existing request timeouts, validation and rate limiting are unchanged.

## Manual deployment and rollback

1. Review and merge the PR into `main` through the normal repository workflow. **No SQL migration, Worker deploy, secret, account setting or additional activation flag is required.** Keep the activated Phase 6A.2B configuration and backend protocol 3.
2. In GitHub → repository Settings → Pages, retain the existing deployment from `main`, root `/`. Wait for its Pages deployment to complete. Do not replace production configuration files.
3. The offline release is `6a.2c-discovery.1`; its manifest adds `discover/feedback.js`, `discover/selection.js` and `tonight-engine.js`. Open online once, then close old application tabs and reopen to activate the completed shell update. Do not clear site data: sessions, records, pending operations and scoped preferences stay intact.
4. On a disposable beta archive, check Discover → Fresh picks/Undo, Explore → More titles, and Watchlist → Tonight’s Pick with a known runtime and a watching series. Verify offline collection access after the shell is cached. The application does not promise live catalog discovery offline.

Rollback only to the compatible activated Phase 6A.2B frontend, retaining lifecycle/protocol support. Its code ignores the optional recommendation preference key; no collection conversion is needed. Publish a distinct shell release for a rollback and keep pending operations and site data. Do not roll back to a client predating Watching support or revert migration 003 to undo this UI release.
