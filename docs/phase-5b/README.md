# Phase 5B — The perfection pass

This pass starts from the deployed Phase 5A revision, **`a7d1c15`**. It preserves the screening room, scenery, Splice identity, three library layouts, projection, account architecture and recommendation experience. The changes address observed friction in existing flows. There are no new product features, dependencies, services or data formats.

## Audit and priorities

The initial walkthrough used fresh Chromium contexts at 1440 × 960 and 390 × 844, including a separate coarse-pointer/touch pass. It covered the empty journal, sign-in, screening room, gallery, compact list, filters, watched/watchlist/favorite shelves, catalog selection, title projection, journal editing, Tonight’s Pick, Discover, Cinema DNA, viewing insights, Wrapped, preferences and backups. Catalog results and artwork were isolated fixtures. Authentication and private-archive journeys were exercised through the repository's disposable Supabase test stack.

The Phase 2E, 3A/3B, 4A–4C and 5A guides informed the audit, particularly the existing motion, account-isolation, validation, migration and offline guarantees.

| Priority | Observed problem | Resolution |
| --- | --- | --- |
| High | While another tab held the archive lock, Save remained visually unchanged and its fields stayed editable. The writer already protected data, but the interface appeared unresponsive. | The submit action now reads **Saving…** or **Removing…**, reports its busy state, and temporarily disables conflicting controls. Failure restores the form and error focus; completion restores the opener. The write lock and mutation path are unchanged. |
| Medium | A title projection showed the rating but required closing it and locating a separate collection action to edit it. | **Edit title & rating** opens the established editor directly. Planned records say **Edit title**. The projection closes before the editor opens, so only one modal is active. Saving or cancelling returns to the original collection control. |
| Medium | Editing a journal entry repeated its saved date and notes above the date field and textarea, pushing the actions further down a phone screen. | Read and edit presentations are now mutually exclusive. The title/rating edit shortcut also yields to the active journal editor. Opening the editor reveals the complete form where it fits, or prioritizes its focused field in a short viewport. Cancelling restores the exact saved content without a write. |
| Medium | The filter window presented both date ranges and metadata diagnostics alongside ordinary genre/year/rating choices. The phone's decade select was squeezed into a third narrow column. | **Dates & metadata** uses a native disclosure. It opens automatically when one of those filters is active. Active chips, previews, reset and all query semantics remain intact. The phone decade selector has its own full-width row. |
| Medium | Filters used 38-pixel fields; Discover and Insights used 36-pixel selects. Their touch text was 12–14 pixels, unlike the established mobile forms. | Those controls now use 44-pixel minimum heights and 16-pixel text on coarse-pointer devices. Desktop density is retained. |
| Low | Watchlist catalog search instructed users to select “the title you watched”; its Save button and success message did not name the destination. | The picker says **Choose the matching title**, with **Save to watchlist** and **Saved to your watchlist** for planned entries. The destination still defaults from the current shelf and never supplies a rating for a planned entry. |
| Low | The root README still instructed users to paste the now-multifile Worker entry point alone. | The instructions now link to Phase 5A's complete module/binding deployment and browser-editor bundle. No Worker code or configuration changed. |

The audit did not demonstrate a reason to redesign navigation, change the scene or glass materials, add onboarding, alter synchronization, or introduce a rendering abstraction. The existing Account Center already disclosed backup/recovery complexity appropriately. The initial desktop/mobile automated accessibility scans reported no WCAG A/AA violations in the inspected states; those surfaces were retained rather than restyled speculatively.

## Actual before-and-after captures

These screenshots come from the unmodified Phase 5A worktree and the final implementation. Desktop is 1440 × 960. Mobile is 390 × 844 with touch/coarse-pointer emulation. Both use reduced motion, the same fictional titles and project-owned fixture artwork, not production accounts or live TMDB responses. Text that resembles markup in the notes is intentionally rendered as plain text.

| Journey | Phase 5A | Phase 5B |
| --- | --- | --- |
| Desktop title projection | [Before](captures/before/detail-desktop.webp) | [After](captures/after/detail-desktop.webp) |
| Mobile title projection | [Before](captures/before/detail-mobile.webp) | [After](captures/after/detail-mobile.webp) |
| Desktop journal editor | [Before](captures/before/journal-desktop.webp) | [After](captures/after/journal-desktop.webp) |
| Mobile journal editor | [Before](captures/before/journal-mobile.webp) | [After](captures/after/journal-mobile.webp) |
| Desktop filters | [Before](captures/before/filters-desktop.webp) | [After](captures/after/filters-desktop.webp) |
| Mobile filters | [Before](captures/before/filters-mobile.webp) | [After](captures/after/filters-mobile.webp) |
| Desktop watchlist picker | [Before](captures/before/picker-desktop.webp) | [After](captures/after/picker-desktop.webp) |
| Mobile watchlist picker | [Before](captures/before/picker-mobile.webp) | [After](captures/after/picker-mobile.webp) |
| Save waiting for another tab | [Before](captures/before/saving-desktop.webp) | [After](captures/after/saving-desktop.webp) |

![Refined mobile filters](captures/after/filters-mobile.webp)

![The existing projection with direct editing](captures/after/detail-desktop.webp)

## Performance measurements

The audit profiled startup, search, poster navigation, editor opening and the first lazy opening of Insights and Discover. No sustained rendering or request bottleneck was demonstrated, so this phase makes no speculative performance refactor or speedup claim.

Two batches of five alternating runs per revision used the same Chromium 156 build, local HTTP, a fresh context per run, 1152 × 760 viewport, reduced motion, no network/CPU throttling and an identical 1,000-title manual archive. The first startup batch varied enough to justify a second sample; **both batches are retained**. The table pools all ten runs per revision.

| Median | Phase 5A | Phase 5B |
| --- | ---: | ---: |
| Reload to collection status | 173.85 ms | 174.30 ms |
| Search and forced result layout | 24.75 ms | 18.35 ms |
| Synchronous poster step and layout | 4.20 ms | 4.10 ms |
| Editor opening and layout | 20.65 ms | 20.05 ms |
| First Insights open, including lazy modules/CSS | 70.65 ms | 64.00 ms |
| First Discover selection, including lazy modules/CSS | 95.00 ms | 91.65 ms |
| Mounted collection records | 72 | 72 |
| Discovery requests for this sparse-metadata fixture | 1 | 1 |

These are actual local browser observations, not production latency estimates. The smaller timings on some rows do not establish causal improvements: their code paths were largely unchanged and the environment varies. The first startup batch medians were 166.7/189.5 ms; the second were 176.3/132.3 ms. Overall startup is comparable.

Discover uses intercepted, immediately available catalog responses in this benchmark. The existing Discover suite separately checks zero catalog traffic before opening, bounded personalized requests, cached details, slow/stale cancellation and failed responses. Existing image-loading and motion fallback tests still pass. Artwork transfers, private cloud latency and corporate network stalls are not represented by these timings.

[All measured runs](performance.json) · [Reproducible benchmark](../../tests/perfection_perf.py)

## Verification

**57 Node tests and all 13 browser suites passed**: the twelve existing suites plus the targeted perfection-pass suite. Each used isolated data. No production account data was read or modified.

| Area | Verification |
| --- | --- |
| First visit and accounts | Existing account and Account Center suites: guest mode, empty/populated first connection, verified registration under fixture flags, recovery, CAPTCHA adapter, returning sessions, settings, profile and account switching. |
| Title entry and editing | Existing picker and journal suites plus new direct-edit checks: catalog/manual entries, both media types, half-point ratings, original IDs/dates/metadata preserved, duplicate errors, planned null ratings and watched transitions. |
| Collection and discovery | Screening/gallery/compact layouts, filters, reset, original-language search, large collections, watchlist, explicit favorites and Tonight's Pick. New tests cover closed/active date disclosures and exact watchlist action labels. |
| Personal journal | Notes and dates, plain-text rendering, cancelled edits leaving original bytes unchanged, clean edit presentation and focus restoration. |
| Discover and Insights | Recommendation exclusions, truthful selection states, watchlist saves, partial/full failures, cancellation, account-specific updates, Cinema DNA, chart navigation, Wrapped controls and generated share cards. |
| Synchronization and recovery | Existing cloud and vault suites: independent edits, conflicts, lost acknowledgements, offline changes, owner isolation, cross-tab updates, backup downloads, import/restore/recovery and storage failures. |
| Pending writes | A second fixture tab deliberately holds the real Web Lock. Stored bytes stay unchanged while Save waits; progress and disabled controls are visible, Escape cannot dismiss the pending write, and releasing the lock produces one saved record. Validation failure restores editing and focus. |
| Motion and access | Existing interruption/fallback suites plus native-dialog focus checks, keyboard actions, reduced motion, and axe-core WCAG A/AA scans of the refined filters and journal, mobile Discover/Insights and the existing account/catalog flows. |
| Responsive layout | New checks at 320, 360, 390, 430 and 768 pixels, plus 844 × 390 landscape and 390 × 385 reduced height. Filter controls remain reachable, the page/window do not overflow horizontally, and the refined touch fields measure at least 44 pixels with 16-pixel type. Existing short-picker tests retain keyboard-sized viewport coverage. |
| Offline upgrade | The actual `a7d1c15` shell stays active while the new worker waits. After full-shell activation, fixture sessions, pending entries and preferences are byte-preserved. Offline reopening, filtering, queued rating edits, Insights and Discover's honest offline state pass. |

### Reproduction

Use the repository's existing Node, Python Playwright, Chromium, Pillow and Docker test environment. The cloud suites create disposable PostgreSQL, Supabase Auth, PostgREST and Mailpit containers. Set `AXE_JS` to an installed axe-core bundle to enable its assertions. No new package is required by the application.

```sh
node --test tests/*.test.mjs
git worktree add --detach /tmp/aftercredits-5a a7d1c15
```

Serve the current checkout and the baseline on two free local ports. For example, run these in separate terminals:

```sh
python3 -m http.server 8525 --bind 127.0.0.1
python3 -m http.server 8526 --bind 127.0.0.1 --directory /tmp/aftercredits-5a
```

```sh
python3 tests/perfection.browser.py http://127.0.0.1:8526/ docs/phase-5b/captures/before --baseline
python3 tests/perfection.browser.py http://127.0.0.1:8525/ docs/phase-5b/captures/after
python3 tests/perfection_perf.py http://127.0.0.1:8526/ http://127.0.0.1:8525/
python3 tests/discovery-upgrade.browser.py /tmp/aftercredits-5a
```

The existing self-contained suites are `accounts.browser.py`, `center.browser.py`, `cloud.browser.py`, `picker.browser.py`, `journal.browser.py`, `insights.browser.py` and `discover.browser.py`. Pass the current preview URL to `vault.browser.py`, `discovery.browser.py`, `motion.browser.py` and `finish.browser.py`. The discovery tests now open the new native disclosure before using advanced fields; their assertions are preserved.

## Release and limitations

This is a frontend-only Pages release. The service-worker identifier is **`5b-polish.1`**. All modified application files were already in the shell manifest; no new runtime asset needs adding. The existing atomic installation and wait-for-old-clients behavior are unchanged. Close older tabs and reopen online to activate the complete new shell. No reset, logout or collection migration is required.

Production configuration, Worker code/bindings, API contracts, Supabase SQL/RLS, LocalStorage keys, journal records, backup formats and sync queues are untouched. The existing private beta's deployed Phase 5A Worker continues to serve this release.

Live TMDB, production Supabase, SMTP and CAPTCHA services were not exercised. Browser verification is Chromium-based; physical iOS/Android keyboards, Safari/Firefox, manual screen-reader speech output, device GPU/battery behavior and real-network performance remain unverified. Automated contrast/accessibility scans do not substitute for assistive-technology user testing. Local benchmark values should not be compared directly with older reports from different fixture/network conditions.
