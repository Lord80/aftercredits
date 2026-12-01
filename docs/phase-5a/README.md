# Phase 5A — Discover

Discover is one editorial window for choosing a next screening. **For You** offers up to six locally ranked titles, with one projected feature and five mounted prints. **Explore** offers only media type, genre, original language and release decade. Its More titles action replaces the selection instead of extending an endless feed.

The frontend is implemented and tested with isolated fixtures. **The existing Cloudflare Worker must receive the code and rate-limit binding below before live discovery will work.** Production deployment was not performed during this task.

## The experience

- Open **Discover** beside Insights. Its JavaScript and stylesheet execute/load on demand, and catalog requests begin only after opening the experience.
- Switch between Movies and TV series. Personalization uses the watched titles in that media section. An insufficient sample is explicitly labeled **Not personalized**.
- Every selection excludes catalog identities already in either the watched collection or watchlist. A movie and series can legitimately have the same numeric TMDB ID.
- Open a poster to read the available description, original title, release/first-air date, genres and language in the same window. The shared `presentDetails` renderer supplies these facts. Unsaved catalog titles have no personal rating or invented date added.
- **Watch later** uses the existing `changeMovie` mutation, Web Lock, duplicate check and private synchronization path. It creates one planned record with a genuine null rating. Audience scores remain recommendation data and never become personal ratings or stored metadata.
- If full details fail, the validated catalog summary can still be saved. A recent detail failure is remembered for thirty seconds so saving immediately afterward does not repeat the failed request. If a title becomes saved while its detail view is open, its action opens the established collection detail workflow.
- Failed requests, partial selections, unavailable artwork, sparse metadata and offline conditions have explicit states. A title already loaded in Discover can be saved offline. A fresh discovery selection requires a connection.

The design uses the approved Splice identity, scene, typography and glass language. The projected feature establishes hierarchy, while the remaining prints use concise factual reasons and visible actions. Mobile uses a full-screen window with a two-column Explore control area. The existing header switches its Discover/Insights controls to accessible icons at tablet widths to avoid crowding. The screening room, Account Center and other pages retain their layouts.

## How For You works

`js/discover/engine.js` is a pure local ranking module. It reuses the Phase 4C analytics engine’s validated watched counts, genre means, release eras, language groups and explicitly chosen favorites. Planned records never inform a watched-rating preference.

Personal ranking starts at **five watched titles in the selected media section**, with at least one positive, supported signal. A signal needs **three titles or two explicit favorites**. This is a different purpose and threshold from the ten-title Cinema DNA identity, whose rules remain unchanged. Sparse or metadata-free collections use audience quality, metadata availability and variety, with no personal claim.

### Candidate retrieval

For You makes at most four discovery requests per selection.

1. A broad catalog pool.
2. Up to two supported preferred genres, combined with TMDB’s OR syntax.
3. One supported preferred original language.
4. One supported preferred release decade.

Each pool has at most twenty titles. The client combines and deduplicates them, then excludes existing movie/series catalog identities. Only these public filter categories and a page number go to the proxy. Archive IDs, watched-title lists, ratings, favorites, notes, email addresses and profile descriptions are never sent to the catalog proxy.

TMDB supplies a popularity-ordered candidate pool restricted to titles with an average audience rating of at least six and at least 100 movie votes or 50 series votes. Release/first-air dates are bounded by the current UTC day. This is a deliberately limited candidate source, not a claim to search or recommend every TMDB title. Less-rated and unreleased titles remain accessible through the existing catalog search.

### Local ranking and variety

For each genre, language and decade, interest combines the actual mean personal rating, explicit favorite share and observed frequency. Sample size shrinks weak evidence by `n / (n + 3)`. Genre/language/era frequency uses the square root of its share among titles with known metadata. The rating component is centered on six, with bounded negative and positive evidence. Explicit favorites provide a positive floor even for someone who uses a low personal rating scale.

Candidate relevance weights genre interest by 0.48, language by 0.22 and release era by 0.14. Multi-genre relevance averages over the candidate’s genres, preventing a longer genre list from receiving a simple additive advantage. Audience quality contributes 0.24 using a weighted mean with 100 prior votes at 6.5. Metadata availability contributes 0.06. These are documented ranking heuristics, not trained probabilities, match percentages or claims about the user’s personality.

Greedy selection applies a maximum genre-overlap penalty of 0.16, plus smaller language and decade repetition penalties. After three chosen titles carry a genre, a genuinely different candidate is preferred while one exists. The selection can relax that cap when the remaining pool lacks alternatives. Stable TMDB-ID tie-breaking and deterministic duplicate choice keep the result independent of response order.

Reasons come from a positive, supported ranking signal, such as a real genre mean or a counted Hall of Fame choice. A candidate without supported personal evidence gets a clearly identified wider-catalog reason based on its actual TMDB audience score and vote count, or states that the score is unavailable. No match percentages are displayed. Changes to the active archive update exclusions, ranking and open-detail explanations locally without another discovery request.

Explore uses audience quality, metadata availability and diversity, with personal ranking switched off. It retains the same owned-title exclusion. Genre selection is single-select in the interface. Thirty original-language choices and release decades from 1900 through the current decade are supported. This curated vocabulary is shared between the UI and the Worker allowlist.

## Architecture, privacy and persistence

| Source | Responsibility |
| --- | --- |
| `js/discover/engine.js` | Taste signals, bounded retrieval plans, exclusions, ranking, diversity and reasons |
| `js/discover/catalog.js` | Discovery transport, response validation and bounded public-candidate memory cache |
| `js/discover/panel.js` | Accessible native dialog, editorial views, cancellation, detail loading and watchlist actions |
| `css/discover.css` | Glass surfaces, poster composition, responsive controls and restrained motion |
| `js/catalog.js`, `js/validation.js` | Shared request path and strict supported-metadata validation |
| `js/views.js` | Shared title-detail renderer with an optional catalog presentation |
| `worker/index.mjs`, `worker/discover.mjs` | Existing search/details plus the new allowlisted discovery route |
| `worker/options.mjs` | Shared public genre, language, decade and page vocabulary |

There is no new collection database, storage key, SQL migration or recommendation watchlist. `aftercredits.collection.v2`, account caches, backups, queues and sync contracts retain their existing formats. Collection persistence remains owned by the existing abstraction. Normal collection edits, imports, restores, recovery and cloud changes continue to emit the same archive update event.

Catalog results use a five-minute, twenty-query memory cache. Full details and recent failed-detail attempts are bounded to forty items each. These are transient public catalog records. Personal ranking stays in memory and is recomputed for the current archive. Scope assertions run around asynchronous operations, and existing account reload boundaries discard the old account’s interface. Journal readiness participates in invalidation, so save controls become available after a connection upgrade even if no record changes.

All displayed strings use text nodes. Catalog metadata is allowlisted and validated before saving, including dates, IDs, genres, artwork paths, Unicode validity and field lengths. Unknown transport fields and audience-quality fields are omitted from collection entries. The same official artwork helper and missing-artwork treatment are used throughout.

`offline.js` advances to **`5a-discover.1`** and includes the new modules, stylesheet and shared option vocabulary in its complete application shell. Module execution and catalog traffic remain lazy. The existing offline installer precaches public application files for signed-in use; it does not prefetch recommendation results or their artwork. A waiting worker retains the old complete shell until old clients close.

An already open guest tab supports offline collection editing and cached Discover saves. As in the preceding release, fresh offline reopening requires an installed shell, normally prepared after account connection. Offline reopening of an account archive and the new Discover offline state are tested. Discover does not pretend to obtain new TMDB recommendations while offline.

## Worker API and safeguards

The only new public route is `GET /discover`. Existing `/search` and `/details` response shapes, `TMDB_READ_TOKEN`, `ALLOWED_ORIGINS` and fixed upstream origin remain in place. Unknown or repeated query keys are now rejected on all three routes.

| Parameter | Allowed values |
| --- | --- |
| `type` | Required, `movie` or `tv` |
| `genre` | Empty or one/two distinct IDs from that media type’s shared genre vocabulary. Two IDs use comma-separated input and map to upstream OR. |
| `language` | Empty or one of the thirty explicitly supported original-language codes |
| `period` | Empty or a supported decade’s starting year |
| `page` | Integer string `1` through `5`, default `1` |

A discovery response contains `results`, `page` and bounded `pages`. Each result has the existing `tmdbId`, `mediaType` and `metadata` shape plus transient `quality.average` and `quality.votes` fields. Missing audience facts remain null/zero and are labeled unavailable in the UI.

Safeguards include the following.

- Only fixed TMDB paths can be reached. URL length is bounded, parameters are allowlisted, adult/video results are excluded, and callers cannot select arbitrary upstream URLs, sort methods or vote thresholds.
- A required **`CATALOG_LIMITER`** Cloudflare binding allows 45 requests per sixty seconds per edge-supplied IP key. It applies to all catalog routes after deployment. Missing or failed protection disables Discover with 503. Legacy search/details retain a bounded isolate-local fallback when the new binding is absent.
- CORS retains the configured origin allowlist. **CORS is not authentication.** A script can claim an Origin header, so the public endpoint also uses rate limits, bounded query space, capped responses and concurrency limits.
- Upstream requests have a seven-second timeout and inherit caller cancellation. They use `redirect: 'manual'`, so the TMDB Bearer token is not forwarded to a redirect destination.
- At most twelve upstream requests run concurrently per isolate. Response reads stop at one MiB and output is limited to twenty titles. Rate and concurrency failures have retry information. Unusable responses fail without including upstream secret-bearing headers or bodies.
- Successful public discovery responses use a fifteen-minute Cloudflare Cache API lifetime and five-minute browser caching. Canonical keys normalize genre order and include the media type and effective date constraints. Cached bodies contain only public catalog data, and CORS is reapplied for each requesting origin. Errors, search queries and details responses remain `no-store`.

The native rate limiter is approximate and location-aware. The concurrency cap and fallback counters are per isolate. These protections are not authentication, a global spending cap or a guarantee against distributed abuse. Shared-IP users share the rate limit. Monitor the existing Worker and TMDB quotas when opening the product to more users.

## Exact manual deployment

Deploy the Worker first, then the frontend. No live service was changed by this implementation.

### Supported terminal sequence

This can run from a repository terminal in the browser, such as GitHub Codespaces, or an existing Node environment. It does not require application environment variables or a new TMDB token. Use Node 22 or newer and the reviewed Phase 5A repository revision.

1. Open `worker/wrangler.toml`. Confirm the existing Worker name `aftercredits-catalog` and its existing allowed origins. Preserve any additional production origins that were configured outside this repository. Keep the working `js/config.js` URL unchanged.
2. The configuration adds `CATALOG_LIMITER` with namespace `1001`, limit 45 and period 60. Confirm that the numeric namespace is dedicated to this catalog in the Cloudflare account. If it already belongs to another limiter, choose an unused namespace before deployment and retain that value in subsequent releases.
3. Authenticate Wrangler to the account that already owns this Worker and inspect the account identity.

```sh
npx --yes wrangler@4.166.0 login
npx --yes wrangler@4.166.0 whoami
```

4. Run the reviewed code’s checks and a non-publishing bundle build.

```sh
node --test tests/*.test.mjs
npx --yes wrangler@4.166.0 deploy --dry-run --config worker/wrangler.toml --outdir /tmp/aftercredits-worker
```

5. Confirm that the existing Worker still has the **`TMDB_READ_TOKEN`** secret. The deployment reuses it. `ALLOWED_ORIGINS` remains the existing public-origin configuration. Deploy the code and binding together to that same Worker.

```sh
npx --yes wrangler@4.166.0 deploy --keep-vars --config worker/wrangler.toml
```

`--keep-vars` preserves dashboard variables not declared in the configuration; explicitly declared variables still use the reviewed configuration. Worker Secrets remain secrets. If the Cloudflare account or plan cannot provision the rate-limit binding, leave Discover unavailable until the binding is configured rather than removing its protection.

6. From an allowed frontend origin, check an existing movie search, a series detail request and `/discover?type=movie&page=1`. The discovery route should return the documented public JSON shape. A bare Worker visit without an Origin header is still rejected. Check an invalid page such as `99` returns 400.
7. Merge/deploy the frontend through the existing GitHub Pages workflow. Close older app tabs and reopen online to activate the new complete shell. Open Discover, verify real posters and reasons, then exercise a watchlist save in a disposable account or test browser profile. Verify the ordinary collection and offline reopening.

### Browser editor artifact

[worker-bundle.mjs](worker-bundle.mjs) is the actual Wrangler 4.166.0 dry-run output with its source-map reference removed. It can be pasted into the existing Worker’s module editor **after the rate-limit binding is present**. Code pasting alone cannot provision the new binding. The supported sequence above provisions both together.

The maintained sources are in `worker/`. Rebuild the bundle after changing them. A regression test compares the supplied bundle with the source handler on successful and rejected requests. The frontend requires no build and continues using relative GitHub Pages asset paths. The TMDB attribution and footer remain in place.

## Verification

All checks used isolated data. Browser catalog requests and images were intercepted with controlled fixtures, and cloud checks used disposable PostgreSQL 17, Supabase Auth, PostgREST and Mailpit containers. Production account data, live credentials and production services were outside the test environment.

- **57 Node tests passed.** New coverage includes sparse collections, explicit favorites independent of rating, deterministic ties/duplicates, supported truthful reasons, genre diversity, catalog-identity exclusions, metadata gaps, 1,000-entry profiles, private-parameter exclusion and strict catalog validation. Worker tests cover route/parameter limits, required rate protection, caching/CORS separation, redirects, oversized/malformed upstream responses, cancellation, concurrency and the supplied browser-editor bundle.
- **All eleven existing browser suites passed.** Accounts, Account Center, cloud synchronization, Data Vault, collection discovery, catalog picker, cinema journal, Insights, motion, visual edge cases and service-worker upgrades remain covered.
- **The new Discover suite passed.** It verifies zero catalog traffic and no Discover runtime imports before opening, six-title bounds, owned-title exclusion, movies and series saved with null ratings, unchanged watched counts, persistence after reload, shared details, partial failures, full outages, slow/stale request cancellation and save-after-detail-failure without a second failed request.
- New browser checks cover guest cached saves while offline, an honest fresh offline state, empty/nonpersonal selections, rapid tab interruption, focus restoration and layouts at 320, 360, 390, 430 and 768 CSS pixels. axe-core WCAG A/AA checks passed for desktop selection/details and mobile selection.
- Two disposable devices verified that a remotely saved title disappears from the open selection and that a new planned series synchronizes through the existing protocol. Sign-out, guest mode and a second account use their own exclusion sets. A controlled empty-cache readiness transition verifies that saving can become enabled without record changes.
- The upgrade suite uses actual Phase 4C commit `43e31e2`. It verifies waiting-worker isolation, complete-shell activation, byte-preserved sessions/pending archive/preferences, offline reopening and editing, Insights, and Discover’s offline message.
- Wrangler **4.166.0** successfully bundled the Worker in dry-run mode and recognized the 45-per-sixty-second rate-limit binding. This verifies packaging and configuration syntax, not a live Cloudflare deployment or its distributed limiting behavior.

Run the new tests from the repository root. Browser checks need Python Playwright, Chromium, Pillow and Docker. Set `AXE_JS` to a local axe-core bundle to enable its assertions.

```sh
node --test tests/*.test.mjs
python3 tests/discover.browser.py docs/phase-5a/captures
git worktree add --detach /tmp/aftercredits-4c 43e31e2
python3 tests/discovery-upgrade.browser.py /tmp/aftercredits-4c
```

The existing self-contained suites are `accounts.browser.py`, `center.browser.py`, `cloud.browser.py`, `journal.browser.py`, `insights.browser.py` and `picker.browser.py`. Pass a local static-preview URL as the first argument to `vault.browser.py`, `discovery.browser.py`, `motion.browser.py` and `finish.browser.py`.

## Captures and startup check

These are actual Chromium captures at 1440 × 960 and 390 × 844. Their fictional catalog records use project-owned fixture artwork. They demonstrate the rendered implementation, not live TMDB responses.

| Desktop | Mobile |
| --- | --- |
| [For You](captures/for-you-desktop.webp) | [For You](captures/for-you-mobile.webp) |
| [Explore](captures/explore-desktop.webp) | [Title details](captures/title-mobile.webp) |
| [Title details](captures/title-desktop.webp) | |

![For You on desktop](captures/for-you-desktop.webp)

![Discover title details](captures/title-desktop.webp)

The existing 1,000-title browsing benchmark ran five alternating fresh-context measurements per revision on localhost, Chromium 156, 1152 × 760, with reduced motion and no CPU/network throttling. Discover remained unopened.

| Median | Phase 4C | Phase 5A |
| --- | --- | --- |
| Reload through first result count | 70.0 ms | 71.5 ms |
| Search through forced layout | 8.1 ms | 8.1 ms |
| Mounted screening records | 72 | 72 |
| Result DOM elements | 1,801 | 1,801 |

These are actual local browser measurements. Small differences are within run-to-run variation and do not predict production network latency. [Raw runs and method](performance.json)

## Limitations

Live TMDB discovery, official poster availability and the new rate-limit/cache behavior on Cloudflare were not exercised. The frontend gracefully reports unavailable discovery until the manual Worker deployment is complete. No production credentials, Supabase settings, ownership rules or SQL migrations were changed.

Recommendations are deterministic heuristics over a bounded TMDB pool and the available personal metadata. They cannot infer undocumented dislikes, runtimes, streaming availability or missing history. Explore intentionally supports a curated language vocabulary and at most five pages. Manual entries with no TMDB identity cannot reliably exclude a particular catalog release.

Physical mobile devices, Safari, Firefox and a manual screen-reader walkthrough remain unverified. Mobile results come from Chromium viewport emulation. New catalog retrieval needs connectivity; already-loaded metadata and the existing collection continue to work under the offline behavior described above.
