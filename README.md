# AFTERCREDITS

A personal watch journal for movies and TV series. The static frontend runs on GitHub Pages. A small Cloudflare Worker handles optional TMDB catalog requests. Guest collections stay in the browser. Account holders can sign in to a private cross-device archive with Supabase.

Before inviting beta users, follow the [production readiness audit and operator checklist](docs/phase-6a/). It includes verified security fixes, isolated test results, backup/restore procedures and the remaining deployment gates.

The journal connects **Library, Watchlist, Discover, Insights, and Account & Settings** through addressable pages and shared desktop/mobile navigation. Gallery is the default for new archives; existing layout preferences are preserved. [Product architecture, before-and-after captures and verification](docs/phase-6a-1/)

Use **Search titles** in the shared header to find saved movies and series across the whole archive, with TMDB results shown separately. Add, Edit and Mark as watched share one logger with deliberate half-point ratings and optional viewing dates/notes. Status corrections preserve identity and require confirmation before clearing viewing information. Backup guidance stays separate from automatic cloud save status. [Core workflows, verification and deployment](docs/phase-6a-2a/)

**Screening Room** remains an optional view overlooking the cinema street. Browse mounted posters, jump to a title in the filmstrip, or open its full-window projection. Swipe, use the arrow keys or choose a print to bring it forward. **Ambient motion** in the footer pauses the moving weather. [Final visual and performance review](docs/phase-2e/) · [Motion design](docs/phase-2d/) · [Screening room layout](docs/screening-room/) · [Earlier spatial design](docs/phase-2c-1/) · [Splice identity](docs/phase-2b/) · [Cinema street](docs/phase-2a/)

Use **Gallery** to browse by poster or **Compact** for a denser list. Search personal, catalog and original titles, then open **Filters** to narrow the current section. Views and filters work offline and stay on this device. [Discovery guide, screenshots and performance measurements](docs/phase-4a/)

Choose **Account** in the shared header to sign in and open your private collection. In the Account Center you can edit your profile, choose the layout and sort order, and manage your password. Changes save automatically while the journal is open and connected. Guest titles stay on this device until you choose to import them. Self-service registration is disabled by default. [Account Center guide and screenshots](docs/phase-4a-2/) · [Email templates and rollout settings](docs/phase-4a-1/)

The **Data & backup** shortcut opens the Account page’s Data & backup section. Download a complete JSON backup or preview a file before adding its titles. Advanced options include CSV and recovery history. Replacing a collection requires a download of the current archive and explicit confirmation. Keep your backup file outside this browser. [Backup file specification](docs/phase-3a/) · [Private cloud setup](docs/phase-3b/)

Phase 4B adds **Watchlist**, **Hall of Fame**, private notes, viewing dates and **Tonight’s Pick**. The configured deployment enables these features with migration 002. New deployments must follow the staged activation instructions before enabling journal writes. [Personal cinema journal, captures and rollout guide](docs/phase-4b/)

**Insights** brings Cinema DNA, viewing facts and a cinematic Wrapped into one private, offline-capable experience. Explore genre frequency versus personal ratings, open matching collection filters, choose an actual viewing period and download an aggregate share card. [Insights guide, captures and measurements](docs/phase-4c/)

**Discover** adds a small For You selection and a focused Explore view, with direct saves to the existing watchlist. Ranking stays local and explains its strongest supported signals. Live discovery requires the accompanying Worker update and rate-limit binding. [Discover guide, captures and exact deployment steps](docs/phase-5a/)

The [Phase 5B perfection pass](docs/phase-5b/) refines direct title editing, journal forms, filter disclosure, touch controls and save feedback, with before-and-after captures and comparable browser measurements.

Phase 6A.2B adds **Currently watching** for series and safe catalog refresh/link/correction in the shared editor. The configured deployment enables Watching after migration 003; other deployments must complete the reviewed activation sequence before enabling writes. [Lifecycle, compatibility and manual deployment](docs/phase-6a-2b/)

**Fresh picks** rotates locally ranked recommendations, with device-only Not interested/Undo feedback. Explore preserves browsed selections, and Tonight’s Pick adds optional runtime, genre and continuing-series preferences without leaving the watchlist. [Phase 6A.2C implementation, verification and deployment](docs/phase-6a-2c/)

The [Phase 6A.3 craftsmanship pass](docs/phase-6a-3/) refines poster browsing, mobile composition, Discover, Insights, Account and the shared logger, with actual captures and focused verification.

## What works

| Capability | Availability |
| --- | --- |
| Separate Movies and TV Series collections, manual entry, half-point ratings, editing, confirmed deletion, locally ranked search, totals and average rating | Available on first visit |
| JSON backup, CSV export, previewed merge, full restore and bounded recovery history | Local to this browser. Applying an import requires Web Locks and sufficient storage. |
| Private accounts, offline editing, cross-device sync and conflict review | Open **Account** on the configured deployment. [Account setup](docs/phase-4a-1/) |
| Migration from the original film journal, persistent personal ratings, cached title details, cross-tab updates | Available without an API connection |
| Live catalog search, exact-title selection, official posters, and richer detail views | Uses the public Worker configured in `js/config.js`. New deployments can follow the setup below. |
| Gallery, compact list, combined filters and sorting by relevance, title, rating, release or date added | Available in guest and account archives. Each section remembers its filters. |

Choose **Movies** or **TV Series**, then **Add a title**. With the catalog connected, search by title, choose the correct poster and year, set your rating, and save. Anime films and series use the same two TMDB catalogs and can be searched by their original or translated names. **Enter manually** also works without TMDB. Use the side posters, arrow buttons or a horizontal swipe to browse. Select the center poster or a filmstrip title to see its description, genres, release or first-air date, language, backdrop, and personal rating when available. Each filmstrip entry has visible edit and remove controls. The collection totals cover both sections.

## Publish the frontend in Chrome

1. Merge the website branch into `main`.
2. In the GitHub repository, open **Settings → Pages**, choose **Deploy from a branch**, and select **main → / (root)**.
3. Save and wait for the Pages deployment. Open **Visit site** from the Pages settings. The standard repository address is `https://lord80.github.io/aftercredits/`.

No frontend build or dependency installation is needed. For a development preview, run `python3 -m http.server 8000 --bind 0.0.0.0` from the repository root and open port 8000. Use the same origin and browser profile as your earlier journal to migrate it.

## Connect live TMDB search from a browser

1. Sign in to TMDB and register for API access in **Account Settings → API**. Copy your **API Read Access Token** for Bearer authentication. Review the API terms for your intended use. [TMDB API settings](https://www.themoviedb.org/settings/api)
2. Create a Worker such as `aftercredits-catalog`, then follow the [current Worker deployment sequence](docs/phase-6a-2b/README.md#exact-manual-deployment) to publish its modules and rate-limit binding together. For the browser editor, that guide provides a bundled module; `worker/index.mjs` now imports other source modules and cannot be pasted alone.
3. In the Worker’s **Settings → Variables and Secrets**, add **TMDB_READ_TOKEN** as a **Secret** with the TMDB read token. Add **ALLOWED_ORIGINS** as a text variable containing the frontend origin, e.g. `https://lord80.github.io`. Use a comma-separated list for additional origins. Include the scheme and any port. Omit repository paths and trailing slashes. Save and deploy the bindings. For a CLI deployment, the same Worker entry point and production origin are declared in [worker/wrangler.toml](worker/wrangler.toml).
4. Copy the deployed Worker’s public HTTPS **origin**. In GitHub, edit [js/config.js](js/config.js) and set `catalogOrigin` to that origin. For example, if your Worker address ends in `.workers.dev`, paste that complete HTTPS origin between the quotes. This field contains only a public address. The TMDB credential belongs exclusively in the Worker Secret.
5. Commit the public URL through your usual review flow. After Pages redeploys, open **Add a title → Search TMDB**. Verify a known movie and a TV series, confirm the year and poster, save one, and reload. The Worker’s bare URL expects a catalog route and an allowed browser origin.

The Worker accepts GET requests to `/search?type=movie&q=…` and `/details?type=tv&id=…` for the two supported media types. It constructs requests to fixed TMDB endpoints, validates input, applies a timeout, and returns selected metadata fields. It sends the Bearer token only to TMDB. Official images load from `image.tmdb.org`. The origin allowlist controls browser access. A public endpoint still consumes the owner’s TMDB quota, and requests can be throttled. The UI reports rate limits and supports retry or manual entry.

## Data, migration, and offline behavior

The guest LocalStorage key is `aftercredits.collection.v2`. Its envelope contains an `entries` array and starts at `version: 2`. Enabling the cinema journal advances the envelope to version 3 on its first journal write while retaining the same key.

| Entry field | Purpose |
| --- | --- |
| `id` | Stable local identity for edits and deletes |
| `mediaType`, `tmdbId` | Movie or TV identity. The TMDB ID is null for manual and legacy entries. |
| `title`, `rating`, `added` | Personal display title, half-point rating, and original timestamp |
| `metadata` | A snapshot of the catalog title, original title, release or first-air date, genre IDs and available names, original language, overview, and poster/backdrop paths. Manual entries have null metadata. |

On first use with an existing v1 archive, the app writes a v2 copy. Original IDs, titles, timestamps, and ratings carry over into Movies. The original v1 value remains available as a backup. Subsequent visits use this key, including after you delete the last entry. If the stored data is damaged or uses an unsupported version, the app protects the stored bytes and lets you work with readable entries in memory for the current session.

The combination of media type and TMDB ID identifies a catalog entry. Remakes can share a title, and a film and a series can share a numeric ID. Manual entries use normalized, case-insensitive title comparison within their section. Editing the personal display title preserves the original metadata snapshot and added date.

Browsing, searching, editing, rating, and deleting saved entries work when TMDB is offline. If the details request fails after a successful catalog search, you can save the returned search record. Gallery cards display a typographic cover made from the title’s initials when a poster is missing or unreachable. The app stores artwork paths, so viewing uncached images requires a connection. Browser profiles and origins have separate journals. Clearing site data removes the guest archive and this device’s account caches. Guest mode can fall back to tab memory with a visible notice. Connected accounts keep separate durable caches and report an unsaved change if storage is full.

## Implementation and verification

- `js/cloud/` handles optional auth, account-scoped storage, three-way comparison and synchronization. The SQL migration and security boundaries are documented in the [private cloud guide](docs/phase-3b/).
- `js/collection.js` manages the active archive. `js/discovery.js` indexes saved records, counts filter options and orders local results.
- `js/catalog.js` calls the proxy and builds allowlisted image URLs. `js/picker.js` manages debouncing, cancellation, selection, and partial detail recovery.
- `js/stage.js` positions the three posters and handles stage navigation. `js/filmstrip.js` manages the archive’s native horizontal scrolling.
- `js/app.js`, `js/views.js`, and `js/motion.js` connect the collection, picker, and title projection, including focus restoration and reduced-motion behavior.
- `worker/index.mjs` implements the proxy and maps TMDB’s movie and TV fields into a common shape.
- Run `node --test tests/*.test.mjs` with Node 22.7 or newer for the storage and Worker contract tests. Test fixtures are isolated from the application and require no credential.
- With Python Playwright and Chromium installed, run `python3 tests/picker.browser.py` to exercise keyboard media selection, catalog retry, preview cleanup, rating persistence, and navigation between the poster stage, filmstrip and title projection. The check starts a temporary local server and uses a fresh browser profile.
- Start the local preview, then run `python3 tests/motion.browser.py http://localhost:8000/` and `python3 tests/finish.browser.py http://localhost:8000/` to check motion interruptions, focus restoration, compact catalog layouts, and concurrent access to the archive.

Browser validation covered migration, CRUD in both sections, reload and full browser restart, cross-tab updates, failed artwork, unavailable storage, keyboard dialogs, and layouts from 320 to 1440 pixels. The search and details flow was tested through the Worker with an isolated upstream test fixture. Wrangler packaged the Worker successfully. During Phase 2A, cloud requests to the deployed Worker and the image CDN returned HTTP 403. The visual walkthrough records the local integration coverage.

The desktop and portrait cinema street illustrations, hydrangeas, engraved camera, and transparent glass film sculpture were generated for AFTERCREDITS. The site self-hosts Instrument Serif, DM Sans, IBM Plex Mono, and GSAP. Font licenses are in `assets/fonts`. [GSAP license](https://gsap.com/standard-license/)

This product uses the TMDB API but is not endorsed or certified by TMDB. Catalog artwork and metadata are supplied by TMDB and the respective rights holders. The interface includes the TMDB mark and attribution in its footer. [TMDB](https://www.themoviedb.org/)
