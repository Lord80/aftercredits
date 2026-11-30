# Phase 4C — Cinema DNA & Personal Wrapped

Insights brings a local, private reading of the archive into one window. Cinema DNA pairs an editorial taste identity with a frequency-versus-rating map. Viewing opens the underlying facts. Wrapped turns the same selection into an interruptible, full-screen recap and an explicitly downloaded aggregate share card.

The screening room, gallery, compact view, Account Center, journal, watchlist, favorites, backups and cloud protocol remain in place. This release needs no SQL, Worker, authentication or production configuration change. The repository’s activated Phase 4B flag remains enabled.

## Experience

- **Insights** in the existing header opens Cinema DNA. On narrow phones the header retains the standalone Splice symbol and accessible icon controls.
- **Viewing period** offers all time plus years and months with actual viewing dates. **Collection** selects movies, series or both. The same selection applies across all three Insights sections.
- The taste map separates how often a genre appears from how highly it is rated. Its labeled buttons highlight the corresponding point and open the collection. Viewing also provides interactive rating, decade and language bars.
- Discovery links apply the selection to both Movies and TV Series and open a section with matching records. Existing browsing layouts are retained. A new **Date watched** range and removable chips keep period-based links transparent and editable. These use the existing account-scoped, local discovery preferences.
- Wrapped adapts its chapters to available facts. Previous, Next, chapter controls, arrow keys and horizontal swipes work without timed waits. Replay and exit remain available. Reduced motion uses the established static alternatives.
- **Download share card** appears on the final frame. It creates a 1080 × 1350 PNG locally using the Splice identity and self-hosted typography. No sharing service or upload runs.

The material uses the existing scenic artwork, ink colors and glass language. Large editorial type, ruled compositions and saved poster prints provide hierarchy. Mobile gets a full-screen reading surface with fixed section controls and a separately scrolling story. The new header control exposed crowding at 320 px, which the compact symbol treatment resolves. The existing short catalog picker also received a small spacing correction so the active journal destination controls fit while the virtual keyboard reduces viewport height.

## Calculation rules

`js/insights/engine.js` is pure and independently testable. It validates the supplied snapshot through the existing validator, does not mutate entries and writes no storage. Invalid snapshots fail explicitly, and section navigation cannot resurrect a previously valid report after rejection.

| Measure | Definition |
| --- | --- |
| Watched | Every valid record except `cinemaJournal.status === 'planned'`. Legacy rated records remain watched. |
| Average and rating distribution | Exact saved personal ratings, with 19 bins from 1 through 10 in half-point increments. Planned/null ratings never enter the denominator. Empty averages are null and display an em dash. |
| Viewing period | Inclusive calendar days from `cinemaJournal.watchedOn` only. No fallback to date added or release date. Annual and monthly boundaries include leap days. |
| Date coverage | Recorded viewing dates divided by all watched titles in the selected media scope, independent of the selected period. Undated titles remain in all-time statistics. |
| Genres | A title counts once per distinct genre ID. Multi-genre titles count in each genre, so genre totals can exceed watched totals. Missing genre labels use their saved numeric ID. |
| Frequency | Genre title count divided by all watched titles in the selection, including titles with unknown genre metadata. The map’s horizontal scale is always 0–100%. |
| Genre rating | Mean personal rating among titles carrying that genre. The vertical scale is always 1–10. A highest-rated genre needs at least three titles. |
| Release eras | Decades of known release or first-air dates. These describe the titles, not viewing history. |
| Original languages | Saved language codes, case normalized. Blank, undetermined (`und`), multiple-language (`mul`) and nonlinguistic (`zxx`) codes do not establish language diversity. Missing coverage is reported. |
| Favorites | Explicit favorites among watched titles in the selection, independent of personal rating. |
| Activity | Recorded viewing dates, grouped by month. The view shows the latest twelve nonempty recorded months when necessary and labels that limit. |
| Watchlist | Current planned records within the media scope. This section is explicitly independent of the viewing period. |

There is no persisted status-transition history, so the application cannot derive a historical watchlist completion rate. It also cannot infer repeated viewings, runtime, episodes completed or activity for undated titles. Those metrics are deliberately absent.

### Explainable Cinema DNA

A collection below ten watched titles remains an **Opening chapter**. An empty collection is **The unwritten reel**. At ten titles, rules run in this order.

1. **World wanderer** requires four distinct specific original languages and at least 80% language coverage.
2. **Time traveler** requires four release decades spanning at least forty years and at least 80% release-date coverage.
3. **Genre devotee** requires at least 80% genre coverage and a leading genre present in at least 60% of titles with known genres. A suitably short saved genre name personalizes the identity.
4. **Personal curator** describes the individual collection when the other rules do not apply.

The interface explains the rule and supporting counts. Sample labels are **First impressions** below ten, **Taking shape** from ten to twenty-nine and **Established sample** from thirty. These describe sample size, not a statistical confidence interval or a psychological diagnosis. Rating descriptions require ten titles and reference only the observed mean.

Count ties use a fixed code-point comparison of group keys. Highest-rated genres sort by mean, then count, then key. Highlights sort by personal rating, then display title, then stable ID. Favorites use title and ID. Conflicting saved names for one genre ID select the lexically first label. Input order does not change the report.

The map shows up to six most-watched genres. Points use exact coordinates and equal marker sizes. Coincident points can overlap, while every displayed genre retains its own accessible labeled control and exact count/mean. The separate Viewing section exposes the complete genre counts.

## Architecture and privacy

| File | Responsibility |
| --- | --- |
| `js/insights/engine.js` | Period boundaries, metrics, deterministic identity, adaptive story chapters and share whitelist |
| `js/insights/panel.js` | Lazy native dialog, accessible SVG/HTML views, local selection state, discovery links, story navigation and update handling |
| `js/insights/share.js` | Canvas composition and explicit PNG download |
| `css/insights.css` | Lazy editorial glass composition, responsive layouts and motion/transparency fallbacks |
| `js/app.js` | Single entry point, active snapshot callback and existing discovery integration |
| `js/discovery*.js` | Date-watched constraints using the existing index, controls and scoped preferences |

Opening Insights dynamically imports its UI and engine and attaches its stylesheet. The share renderer loads only on download. The service worker precaches these application files for offline use but does not eagerly execute them. No dependencies or analytics database were added.

The open view listens to the existing `archive-updated` event. Local edits, other-tab mutations, imports, recovery and synchronized changes rederive the report. An input signature excludes unrelated notes and descriptions, so irrelevant updates do not redraw it. Closed Insights does no ongoing analysis. Month formatting reuses one formatter to avoid expensive per-entry initialization.

All user-supplied labels use `textContent` or Canvas text. Poster paths use the existing allowlisted artwork helper and its missing-image presentation. Analytics makes no Supabase, TMDB or AI request. Existing saved poster paths can load images through the established image helper when online.

No new collection, session or account preference storage is introduced. The period and chapter selection are ephemeral. Account transitions retain the existing scope assertions and reload boundaries. The current archive is obtained through the collection abstraction on every update. Scope checks also run after asynchronous card generation before its download.

Share-card input is an explicit whitelist of period, media, watched counts, average, identity, sample label, favorite count, language count and date coverage. It excludes title names, local/TMDB IDs, artwork, notes, emails and credentials. The generated PNG contains aggregate facts only. A download being generated does not claim that the user retained or published it.

## Upgrade safety

`offline.js` advances the complete application-shell identifier to `4c-insights.1` and includes all four new UI/engine/style assets. Its existing wait-for-clients behavior remains intact. Open older tabs keep their complete compatible shell until they close. A failed installation leaves the previous shell available.

No storage envelope, journal format, backup format, sync queue, protocol, RPC or SQL changes are required. Existing sessions, pending mutations and discovery preferences remain in their current keys. The only preference additions are optional local date-watched query bounds. New deployment operators still follow the [Phase 4B rollout guide](../phase-4b/) for migration 002. Already activated deployments require only the frontend release.

## Verification

All tests used isolated browser contexts and fixture origins. Cloud tests used disposable PostgreSQL 17, PostgREST, Supabase Auth and Mailpit containers. Production accounts, records, settings and endpoints were not used.

- **44 Node tests passed**, including seven new analytics tests. These cover exact calculations, planned/null exclusions, manual records, Unicode, duplicated genre IDs, input-order determinism, profile thresholds, unknown language codes, leap/month/year boundaries, missing dates, adaptive chapters, share privacy and 1,000-title collections.
- **All ten existing browser suites passed** — accounts, Account Center, cloud, discovery, service-worker upgrade, Data Vault, catalog picker, motion, visual edge cases and cinema journal.
- **The new Insights browser suite passed.** It covers empty, three-title, 100-title and 1,000-title archives, original-byte preservation, bounded initial Insights DOM, exact SVG coordinates, genre/decade/language/rating navigation, period constraints, adaptive Wrapped, replay, keyboard exit and focus restoration, swipe events, rapid chapter interruption and PNG download dimensions.
- Another tab imported a fixture record and restored a recovery snapshot while Insights remained open. Counts updated in both directions without closing the window.
- Two disposable signed-in devices verified a synchronized favorite/rating/viewing-date record appearing in the open view. An offline reload opened the cached Insights module, and an offline rating edit updated its average. Guest mode and a different signed-in account then showed their own empty archives.
- The upgrade test loaded the actual activated Phase 4B revision `d27f5d1`, installed the new waiting worker and reopened offline. Session, pending archive and preference bytes survived. Offline editing and the newly cached Insights window worked after activation.
- Responsive overflow checks covered 320, 360, 390, 430 and 768 CSS pixels. Desktop captures use 1440 × 960 and phone captures use 390 × 844. axe-core WCAG A/AA checks passed on the empty and populated Insights views, including mobile Cinema DNA. Reduced-motion behavior and native dialog keyboard focus were exercised.

### Reproduction

Use Node 22.7+, Python Playwright, Chromium, Pillow and Docker. Set `AXE_JS` to a local axe-core bundle to run its accessibility assertions. The tests create and clean up disposable infrastructure. They do not accept production credentials.

```sh
node --test tests/*.test.mjs
python3 tests/insights.browser.py docs/phase-4c/captures
python3 tests/accounts.browser.py
python3 tests/center.browser.py
python3 tests/cloud.browser.py
python3 tests/discovery.browser.py
python3 tests/vault.browser.py
python3 tests/picker.browser.py
python3 tests/journal.browser.py
git worktree add --detach /tmp/aftercredits-4b d27f5d1
python3 tests/discovery-upgrade.browser.py /tmp/aftercredits-4b
```

Serve the current tree locally for `tests/motion.browser.py` and `tests/finish.browser.py`, passing that preview URL as their first argument. Performance commands and raw measurements are in [performance.json](performance.json).

## Actual captures

These are captures of the running implementation using fictional fixture titles and project-owned fixture artwork. They are not evidence of live TMDB responses. The PNG share download was converted to WebP for the documentation.

| Desktop | Mobile / export |
| --- | --- |
| [Cinema DNA](captures/cinema-dna-desktop.webp) | [Cinema DNA, 390 px](captures/cinema-dna-mobile.webp) |
| [Viewing insights](captures/viewing-desktop.webp) | [Wrapped, 390 px](captures/wrapped-mobile.webp) |
| [Wrapped](captures/wrapped-desktop.webp) | [Generated aggregate share card](captures/aggregate-share-card.webp) |

![Cinema DNA desktop](captures/cinema-dna-desktop.webp)

![Wrapped desktop](captures/wrapped-desktop.webp)

## Performance

Final comparable measurements are recorded in [performance.json](performance.json). The existing 1,000-title discovery benchmark alternates five runs each against activated Phase 4B and this release. A separate five-context benchmark measures first Insights opening and pure derivation for 1,000 watched fixtures. Runtime module loading is asserted to be absent before opening Insights.

| Median measurement | Activated Phase 4B | Phase 4C |
| --- | --- | --- |
| Reload to first result count | 62.4 ms | 65.1 ms |
| Search through forced layout | 7.8 ms | 7.3 ms |
| Mounted screening records | 72 | 72 |
| Results DOM elements | 1,801 | 1,801 |

For 1,000 fully dated watched records with genre metadata, the new Insights first-open median was **79.2 ms**, including lazy modules, stylesheet and forced layout. A separate validated derivation measured **24.3 ms** median. The initial Cinema DNA view contained **102 elements**. These new-feature measurements have no Phase 4B equivalent.

The four added module/style files total 47,564 source bytes, or 15,159 bytes when individually gzip-compressed for a reproducible size comparison. The gzip figure is a local calculation, not an observed production transfer size.

These are actual headless Chromium measurements on localhost, with no CPU/network throttling and reduced motion. They are not estimates of production devices or external network latency. Small differences between revisions are within run-to-run variation. Existing browsing render bounds remain unchanged.

## Limitations

Production TMDB and production Supabase were not exercised. Search/metadata regression coverage uses controlled catalog fixtures, while synchronization and access-isolation tests use the disposable services described above. Physical touch hardware, Safari, Firefox and a manual screen-reader walkthrough remain unverified. Automated swipe events and mobile viewport emulation do not establish physical-device performance.

Cached metrics and share generation work offline. Previously uncached poster images can remain unavailable and use the existing fallback. Recorded dates express the single optional viewing date already stored for a title. They cannot reconstruct historical rewatches or former watchlist states. Wrapped intentionally adapts to those limits and continually displays date coverage.
