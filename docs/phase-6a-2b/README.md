# Phase 6A.2B — Viewing lifecycle & metadata intelligence

Implemented on the approved five-page product, based on `6bf3819` (Phase 6A.2A). No production services or account data were accessed. **Watching activation is intentionally disabled in `js/lifecycle-config.js` until the manual rollout below.** Existing functionality and configuration remain enabled as before.

## What changes

- **Series lifecycle:** Planned → Currently watching → Watched. Watching lives within Watchlist, with All series / Watching / Planned controls, contextual Start watching actions, and the existing logger for completion. Completing requires a deliberately selected half-point rating; date and notes remain optional. Movies still have only planned/watched states.
- **Corrections:** editing can change status in either direction. Returning a watched title to an unfinished state requires explicit consent to clear rating, favorite and viewing date. Stable ID, creation date, title, catalog identity and notes remain intact.
- **Catalog tools:** Edit → Catalog details offers Refresh metadata, Link to TMDB, or Correct catalog match. Search is constrained to the entry’s media type. Linking/correction requires verified details, an exact-title/year/artwork preview and a confirmation checkbox, followed by Save changes. Refresh previews updated details before saving. Failed requests can be cancelled without abandoning personal edits. No background refresh or automatic match selection occurs.
- **Personal information:** catalog actions never replace a customized display title, rating, notes, status, favorite or creation date. The same protected mutation saves personal and catalog changes atomically. Duplicate identities and stale original snapshots are rejected under the existing collection lock.
- **Useful facts:** available movie runtime and TV season count, episode count and TMDB release status appear in title details. These are catalog information, not viewing progress. Missing, zero, malformed or unsupported facts are omitted. No episode tracking or new recommendation algorithm.

Library totals, averages, favorites, Insights and Wrapped exclude unfinished titles. Global search labels Watching explicitly; Discover continues excluding all owned catalog identities. Tonight’s Pick can select planned or currently-watching titles from the existing watchlist, without inventing progress. Gallery, Compact and Screening Room retain their established layouts and motion.

## Compatibility and data protection

| Boundary | New capability | Existing data |
| --- | --- | --- |
| `cinemaJournal` | Version **2** permits `status: "watching"` only on TV, with `rating: null`, no viewing date and no true favorite | Version 1 and records without a journal retain their original meaning. A record retains journal v2 after completion/correction. |
| Guest envelope | Version **4**, at the unchanged `aftercredits.collection.v2` key | Versions 2/3 remain readable; no bulk conversion or reset. Upgrade occurs on a lifecycle write. |
| Private archive | Cache/protocol **3**, `ac_pull_v3` / `ac_apply_v3` | Same owner-scoped keys, rows, revisions, receipts, tombstones, pending queue, in-flight operation IDs and recovery history. |
| Portable JSON | Backup **3**, collection **4**, when an entry has journal v2 | Backup 1/2 and supported legacy collections remain readable. CSV uses the actual viewing status and leaves unfinished ratings blank. |
| Catalog metadata | Optional `runtime`, `seasonCount`, `episodeCount`, `releaseStatus` | Historical safe optional metadata remains readable. New transport facts are validated; rendering ignores invalid historical optional facts. |

Migration [003](../../supabase/migrations/003_viewing_lifecycle.sql) is additive and repeatable; migrations 001/002 are unchanged. It changes validation and adds guarded v3 RPCs. It does **not** rewrite collection rows or change ownership policies. Enrollment locks the owner’s head row. The legacy handshake cannot downgrade an enrolled owner, and old write wrappers lock before checking the protocol. After enrollment, v1/v2 reads and writes return HTTP 426, including deletions. Pending older-client edits stay on that device until it opens the compatible release.

The frontend negotiates protocol 3 under the existing synchronization lock and preserves the exact in-flight operation. A lost-acknowledgement operation committed through v2 can replay through v3 using its original receipt. Only the public feature flag **and** a compatible private cache permit entering Watching. Guest writes require the feature flag and Web Locks. Existing compatible lifecycle records remain readable when new enrollment is paused.

Metadata corrections use the existing stable-ID mutation and revision checks. Concurrent personal edits with unchanged catalog identity can merge using existing semantics. Identity changes competing with another edit/correction require a whole-record choice, with both catalog IDs/titles shown; unrelated metadata is never combined. Importing a changed catalog identity under the same stable ID remains an ambiguous merge: keep the current record, or use the explicitly confirmed full restoration workflow. Recovery checkpoints and quota protections are unchanged. Recovery history remains local and is not a substitute for an exported backup.

## Exact manual deployment

Perform these steps yourself after reviewing the PR. Nothing below was run against production.

1. **Prepare:** retain the current deployed commit and database backup. Keep migration 002 activated, `enableCinemaJournal = true`, existing Supabase configuration, Worker URL, secrets, RLS and account configuration unchanged. Use a disposable beta account for the acceptance check, and retain exported JSON separately.
2. **Database:** in the existing Supabase project’s SQL Editor, run the complete reviewed `supabase/migrations/003_viewing_lifecycle.sql`. Do not edit or reapply migration 002: its old handshake would undermine the new protocol fence. Migration 003 leaves enrollment closed on first application. Check:

   ```sql
   select enabled from aftercredits_private.lifecycle_rollout where singleton;
   select to_regprocedure('public.ac_lifecycle_protocol()'),
          to_regprocedure('public.ac_pull_v3(bigint,bigint)'),
          to_regprocedure('public.ac_apply_v3(bigint,uuid,jsonb)');
   ```

   The first result should be false on first installation; all three functions must exist. Reapplying 003 preserves the current flag rather than closing an already activated rollout.
3. **Worker:** update the existing `aftercredits-catalog` Worker. The only source change is mapping the four optional TMDB facts; no routes, parameters, secret bindings, redirect protections, limits or caching policy change. In the Cloudflare browser module editor, paste the entire current [worker-bundle.mjs](worker-bundle.mjs) into the existing entry module, then deploy after reviewing it. Retain `TMDB_READ_TOKEN`, `CATALOG_LIMITER` (45/60s) and existing allowed origins. Do not use the historical Phase 5A bundle for this release. Alternatively, from the reviewed repository in Cloud:

   ```sh
   npx --yes wrangler@4.166.0 deploy --keep-vars --config worker/wrangler.toml
   ```

   Existing browser/public catalog responses may be cached for five minutes (Discover edge responses up to fifteen). Old Worker responses remain compatible but lack the new facts. No token is added to the frontend.
4. **Compatible frontend first:** merge/deploy this PR through the existing GitHub Pages `main` / root publishing setup, leaving `enableViewingLifecycle = false`. The service-worker release is `6a.2b-lifecycle.1`; its manifest includes `lifecycle-config.js`, and its cache identity includes the flag. Close older tabs and reopen online to activate a complete compatible shell. Verify normal logging, search, account access and synchronization with the disposable account.
5. **Activate deliberately:** after both server and compatible frontend are available, run:

   ```sql
   update aftercredits_private.lifecycle_rollout set enabled=true where singleton;
   ```

   Then make a reviewed frontend commit changing **only** `enableViewingLifecycle` in `js/lifecycle-config.js` to `true`, and deploy it through Pages. The flag-dependent worker cache is distinct; close older tabs and reopen online. Newly opening accounts enroll during sync; an already-open compatible account may take up to five minutes to recheck the gate. Seeing the flag alone does not authorize private Watching writes before negotiation.
6. **Acceptance:** with disposable records, start a series, complete it with a deliberate rating, confirm it on a second device, correct/link a catalog match, download JSON and reopen offline. Confirm ordinary movie logging still works. Invite existing users to update; never clear caches or localStorage to fix pending work.

**Rollback constraint:** disable the frontend flag and close the enrollment gate to pause new Watching transitions/enrollments. This is not a global write kill switch for already-enrolled accounts. Do not downgrade protocol/cache/envelope versions or roll back to a Phase 6A.2A client after lifecycle data exists. Keep the compatible reader, RPC guards and pending queues; forward-fix, or revert UI changes while retaining this data layer. An older Worker can temporarily omit facts without changing the archive protocol. Do not restore a whole production database merely to undo this feature.

## Essential verification

- Ran `node --test tests/*.test.mjs` once: all **71 existing** tests passed. Of six new tests, one initially expected the wrong error text; corrected that assertion and reran only `tests/lifecycle.test.mjs`: **6/6 passed**, including the generated Worker mapper. No historical browser-suite marathon or performance benchmark was run.
- `python tests/lifecycle.browser.py` passed against disposable PostgreSQL 17, Supabase Auth and PostgREST with two Chromium contexts. Covers closed/open gates, SQL rating/media validation, old-client read/write rejection, monotonic handshake, owner/RLS/anonymous denial, v2 lost-ack replay after upgrade, migration repetition with enrolled data, desktop/mobile logging, metadata preview/failure, status correction, independent offline changes, competing identity conflicts, backup generation and account switching/isolation.
- `python tests/lifecycle-local.browser.py` passed: guest v3→v4 upgrade, empty status-filter recovery, stale catalog edit rejection, actual protected import/restore/recovery round trip, quota refusal without changing original archive bytes, keyboard half-point input and completion in a 390×430 viewport. Targeted failures during development were corrected before these passing runs.
- Wrangler **4.166.0 dry-run** successfully bundled the current Worker and recognized existing bindings. Supplied bundle is that output without the source-map reference. No deployment was performed.

Actual Chromium captures (1440×960 desktop, 390×844 mobile), visually inspected after implementation:

| Desktop | Mobile |
| --- | --- |
| [Watching collection](captures/desktop-watching.webp) | [Watching collection, scrolled to title](captures/mobile-watching.webp) |
| [Confirmed catalog preview](captures/desktop-catalog-preview.webp) | [Completion logger](captures/mobile-completion.webp) |

Captures use isolated fixture titles and the repository’s original scenery as intercepted test artwork, not live TMDB responses. Browser checks used reduced motion. Production TMDB/Cloudflare behavior, production Supabase deployment, physical mobile keyboards, Firefox/WebKit and full end-to-end replacement of the previous deployed service worker were not tested in this phase. Current-shell offline reopening and pending-operation protocol upgrade were tested. No production performance claim is made.
