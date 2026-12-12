# Phase 6B.2A · Everyday usability

## Changes

- Empty Library and Watchlist descriptions use dark text on light glass. A first-use guest note explains browser-only storage and the risk of clearing site data. Account retains backup guidance.
- **Save & Add Another** keeps the media type, viewing status and entry method for new titles. After a successful local write it clears the selection, rating, date and notes, announces “Saved” and focuses the next input. Both submit buttons lock during writes. Failures keep the draft. Ordinary Save retains its existing guest tab-only fallback.
- Reopening Add during the transition to Watchlist could leave search unfocused and enable Save prematurely. The previous form now finishes cleanup before navigation.
- The picker and unified search distinguish same-title, same-year catalog matches with existing language, date, original title or overview data. Identical facts fall back to TMDB IDs. Only repeated media-type/ID pairs collapse. No extra requests are needed.
- Insights, Wrapped and adjacent count labels now use singular wording for one item.

## Verification

- `node --test tests/*.test.mjs` passed all 86 tests in one run.
- `python tests/everyday.browser.py` covers isolated Chromium at 1366×768 and 390×844. Checked both empty sections, catalog and manual saves, half-point reset, duplicate handling, a held write lock, a simulated quota failure, immediate reopen, ambiguous results and singular counts. Corrected a 3px mobile overflow and rechecked result visibility, including control fit at 360×400.
- Minimum sampled contrast behind the empty movie description was 6.76:1 on desktop and 6.68:1 on mobile. Measurements apply to those rendered backgrounds. Catalog responses were fixtures. Live services and physical devices were outside this check.

## Deployment

After review, publish the static site together through the existing GitHub Pages workflow. Shell `6b.2a-everyday.1` includes `js/counts.js`. Visit online, close old tabs and reopen to activate the update. Keep site data intact. No Worker, database or configuration changes are required.
