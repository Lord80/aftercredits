# Phase 4B · The Personal Cinema Journal

The cinema journal adds Watchlist, Hall of Fame, private notes, viewing dates and Tonight’s Pick to the existing screening room. All three discovery layouts, Account Center and Data & backup use the same collection.

**The release ships with journal writes disabled.** Follow the staged rollout below to enable them. The migration was exercised on disposable PostgreSQL instances. Applying production SQL remains an explicit manual deployment step.

## Using the journal

- **Watchlist** opens from the shelf switch above the screening room. Choose **Watch later** in the existing catalog picker or manual form. These titles have no rating. Movies and TV Series retain their own navigation, filters and local search.
- **Mark as watched** opens a short journal form in title details. Choose a half-point rating and optionally a viewing date and note. Saving moves the same record into Watched.
- **Hall of Fame** contains explicitly favorited watched titles. Hearts appear on posters and in details. The compact view uses the detail heart. Rating and favorite status are independent.
- **My journal** appears inside the existing projection. Notes use plain text and preserve paragraphs. Viewing dates carry their own label. An omitted date stays unknown.
- **Tonight’s Pick** chooses from saved planned titles across both media types. Optional type and genre selectors narrow the pool. Pick another avoids the immediately preceding title when alternatives exist. The ticket reveal uses the existing interruptible motion utilities and respects reduced motion. Empty and single-title states have appropriate actions.

Adding an already saved catalog or normalized manual identity offers **View saved title**. Counts and average ratings include watched titles only. Each shelf retains independent movie and series discovery queries in the existing account-scoped preference value. The default opening shelf remains Watched.

The new controls use the approved fonts, materials, scenery and projection. The shelf switch leaves the established dock recognizable. Tonight’s Pick uses the visual treatment of a cinema ticket, and personal writing sits within the reading glass.

## Browser captures

These are actual Chromium captures at 1440 × 960 and 390 × 844 CSS pixels. Fictional catalog fixtures use AFTERCREDITS’ own original artwork to exercise image rendering without contacting production services. The fixtures live exclusively in the browser test. In ordinary use the picker uses the configured TMDB proxy and official poster paths.

![Watchlist in the screening room](captures/next-screening-desktop.webp)

![Hall of Fame in Gallery](captures/hall-of-fame-desktop.webp)

| Tonight’s Pick | Personal journal |
| --- | --- |
| ![Tonight’s Pick on mobile](captures/tonight-mobile.webp) | ![Personal notes in mobile title details](captures/journal-mobile.webp) |

## Record and storage compatibility

The existing entry receives one optional, versioned object.

```json
{
  "id": "existing-stable-identity",
  "mediaType": "movie",
  "tmdbId": null,
  "title": "A manual title",
  "rating": null,
  "added": "2026-11-01T10:00:00Z",
  "metadata": null,
  "cinemaJournal": {
    "version": 1,
    "status": "planned",
    "notes": "A thought to revisit."
  }
}
```

| Field | Validation and behavior |
| --- | --- |
| Missing `cinemaJournal` | Existing rated record means watched. Its stored representation is retained. |
| `version` | Exactly 1 within the journal object. |
| `status` | `planned` or `watched`. Planned requires an explicit JSON null rating. Watched requires 1–10 in half-point steps. |
| `favorite` | Optional boolean, default false. A planned record cannot have true. |
| `notes` | Optional plain text, up to 12,000 UTF-16 code units. NUL and unpaired surrogates are rejected for PostgreSQL compatibility. |
| `watchedOn` | Optional valid calendar date in YYYY-MM-DD form, allowed only on watched titles. |
| Other entry fields | Stable ID, original added timestamp, metadata and supported optional fields survive updates and backups. |

Journal-only edits preserve the exact personal display title. A mark-watched action mutates the existing entry under the collection lock. It retains its identity, metadata and added timestamp. A stale open form fails with an understandable message so that a newer edit is protected.

The guest key remains `aftercredits.collection.v2`. Its envelope begins at version 2 and advances to version 3 on the first journal write. Version 3 remains after deleting the final title. The account cache uses its existing owner-scoped key and advances from envelope version 1 to 2 after successful protocol negotiation. Sessions, queued operations, receipts and recovery history retain their keys.

Old clients reject the upgraded envelope. An old guest tab protects the stored bytes and may keep temporary changes in memory with its existing notice. An old account client protects an unreadable cache. The database also rejects original RPC reads and writes with HTTP 426 after that owner enrolls in protocol 2, including stale deletions. Devices with pending old operations can replay them through the upgraded protocol using the same operation ID.

## Backup, recovery and conflicts

| Export contents | Backup envelope | Collection envelope |
| --- | --- | --- |
| Legacy watched records only | `backupVersion: 1` | `version: 2` |
| Any record with journal fields | `backupVersion: 2` | `version: 3` |

Both backup versions, earlier raw collection versions and original compatible legacy arrays remain readable. The existing full-file validation, duplicate resolution, replacement consent, downloaded recovery file and bounded local checkpoints apply to journal records. Importing journal data requires the enabled, upgraded archive.

CSV adds Watch status, Favorite, Date watched and Private notes. Unrated titles have an empty Personal rating cell. Unicode, multiline text and spreadsheet formula neutralization apply to notes as well as titles.

The existing three-way reconciliation merges independent fields. When two devices first introduce a journal object to a legacy title, its comparison ancestor is the semantic watched state. A note on one device can therefore merge with a favorite on another. A planned title’s offline note can also merge with another device’s watched status, rating and date. Conflicting values and edit-versus-delete cases retain the established explicit choice. The comparison UI identifies changes to notes, viewing dates, favorites and watch status and exposes the full saved records.

Notes are private to the owner’s archive under existing RLS. They are rendered through textContent and travel in JSON backups, CSV exports and local recovery copies. Storage and downloaded files contain readable text. Anyone with access to the browser profile or exported files can read it. Browser data deletion removes local copies. Artwork paths travel with backups, while actual image files depend on their usual network/cache availability.

## Exact manual Supabase rollout

Use the Supabase project that already hosts migration 001. Rehearse the sequence with disposable accounts on a staging project first. The frontend and database switches are both necessary for new account journal writes.

1. Generate a JSON backup through Data & backup and retain it outside the browser. Confirm normal save status on connected devices. Pending edits on offline devices can remain queued.
2. Deploy this frontend with `enableCinemaJournal = false` in `js/journal-config.js`. Verify the ordinary watched archive and account flow. The service worker release is `4b-journal.1`. Its manifest includes the journal modules and CSS. The worker waits for previous clients to close before activating.
3. In the Supabase dashboard, open **SQL Editor → New query**. Paste the complete contents of [002_cinema_journal.sql](../../supabase/migrations/002_cinema_journal.sql) and run it as the migration owner. Migration 001 must already have been applied. Run only the new migration for this upgrade. Reapplying 001 afterward would replace the guarded RPC wrappers.
4. Check installation with the following read-only query. A first installation reports false and all three function names.

```sql
select enabled,
       to_regprocedure('public.ac_journal_protocol()') as handshake,
       to_regprocedure('public.ac_pull_v2(bigint,bigint)') as read_rpc,
       to_regprocedure('public.ac_apply_v2(bigint,uuid,jsonb)') as write_rpc
from aftercredits_private.journal_rollout
where singleton;
```

5. Once the compatible frontend is deployed, open enrollment with this operator-only query.

```sql
update aftercredits_private.journal_rollout
set enabled = true
where singleton;
```

6. Set `export const enableCinemaJournal = true;` in `js/journal-config.js`, commit it through the normal review flow and deploy Pages. The worker cache identity includes this flag, so the enabled release gets a distinct complete shell.
7. Close existing AFTERCREDITS tabs and reopen online on each device to receive the new shell. A signed-in device negotiates protocol 2 under its usual synchronization lock. The successful negotiation durably upgrades the local cache before journal controls appear. A frontend opened prematurely probes a closed enrollment switch at most once every five minutes. Reopening after the rollout checks immediately.
8. Verify with a disposable staging account that a planned movie and series sync, that mark watched retains identity, and that an offline note returns after reconnect. Confirm a generated backup includes the new fields. Production credentials, registration settings, Worker configuration and auth policies require no changes.

Migration 002 runs in a transaction and is repeatable. It preserves the existing core transactional implementations in the private schema, adds guarded public wrappers, updates validation, and introduces a private rollout switch plus an owner protocol floor. Original revisions, idempotency receipts, tombstones and ownership remain effective. Existing data is not rewritten. An existing optional payload field named `cinemaJournal` aborts first installation for manual compatibility review instead of reinterpreting it.

After first negotiation, upgraded devices can edit journal fields offline. The initial enrollment requires a connection. Guest journal writes become available when the frontend flag is enabled and Web Locks are supported. The guest envelope upgrade protects it from older clients.

### Pausing a rollout

Set the frontend flag to false in a new Pages release and set `journal_rollout.enabled` to false. This stops new owner enrollment and new journal controls. Already upgraded owners retain protocol 2 and can synchronize durable pending work. The compatible frontend can read existing journal records even with its UI flag off.

Retain migration 002, upgraded envelope versions and protocol floors. Roll back presentation only within a compatible frontend. Downgrading data versions or deleting queue/cache values can discard pending work. Export and review any compatibility issue before changing stored records.

## Verification

The automated runs used isolated browser profiles, fictional catalog responses and disposable PostgreSQL 17, PostgREST, Supabase Auth and Mailpit containers. Production records were outside the test environment.

- All 37 Node tests passed, including four journal tests covering validation, old/new backup round trips, CSV, null-aware sorting, independent first journal edits and true conflicts.
- All nine preexisting Chromium suites passed. They cover picker/search fixtures, CRUD, ratings, discovery, accounts, Account Center, Data Vault, motion, visual edge cases and service-worker upgrades.
- The new journal browser suite passed guest, showcase and real two-device cloud scenarios. It exercises duplicate recovery, required half-point selection, stable identity, exact notes, optional dates, watched statistics, favorites, JSON/CSV download, replacement and recovery.
- The showcase exercises 1,000 mixed records with all three layouts, original-language search and a combined year constraint. Rendered counts remain bounded at 72 screening prints, 24 gallery cards and 60 compact rows per page.
- Mobile overflow checks ran at 320, 390 and 768 CSS pixels. axe-core WCAG A/AA checks passed for Tonight’s Pick and the journal leaf. Tests cover keyboard focus, single/empty picks, non-repetition, reduced motion and rapid interruption of the animated picker.
- Two disposable browser devices verified every journal field during offline note editing and a simultaneous mark-watched, rating, favorite and viewing-date edit. A planned series also synchronized with a genuine null rating.
- A lost acknowledgement on the original RPC replayed successfully through the upgraded RPC without a second revision. Reapplying 002 to the populated enrolled archive preserved rows, operation receipts, protocol floors and rollout state.
- SQL tests cover invalid planned ratings and dates, note limits, disabled enrollment, old-client read/delete rejection, idempotency, cross-account read isolation and anonymous RPC denial. The existing RLS and mutation security tests also passed.
- The upgrade suite checks a Phase 4A.2 service worker waiting for its open client, complete-shell activation, byte-identical session/pending archive/preferences, offline reopening and another queued rating edit. It additionally loads the actual older frontend to verify protection of version 3 guest bytes and version 2 account caches.

Run the new checks from the repository root with Node 22.7+, Python Playwright, Chromium, Pillow and Docker available.

```sh
node --test tests/*.test.mjs
python3 tests/journal.browser.py docs/phase-4b/captures
git worktree add --detach /tmp/aftercredits-4a2 40392bf
python3 tests/discovery-upgrade.browser.py /tmp/aftercredits-4a2
```

Set AXE_JS to a local axe-core JavaScript bundle to include the accessibility assertions. The new test server enables journal UI only within its isolated fixture. Run the nine regression suites using the commands in the [Phase 4A.2 guide](../phase-4a-2/).

## Local performance check

The existing discovery benchmark ran five alternating measurements per revision against localhost, using Chromium 156, 1152 × 760, reduced motion and the same 1,000 watched records. Phase 4A.2 used commit 40392bf. Phase 4B used the default staged configuration with its rollout flag disabled.

| Median measurement | Phase 4A.2 | Phase 4B staged |
| --- | --- | --- |
| Reload to first result count | 58.4 ms | 51.1 ms |
| Search to results and forced layout | 6.9 ms | 7.5 ms |
| Mounted screening records | 72 | 72 |
| Result DOM elements | 1,585 | 1,585 |

These are browser measurements in the cloud test environment. Run-to-run variation exceeds the small timing differences. The benchmark excludes remote artwork and measures the existing archive path. The enabled journal’s 1,000-record behavior is covered by the separate browser suite. [Raw runs and method](performance.json)

## Limitations

Live production Supabase, SMTP and TMDB were not exercised. Mobile captures are Chromium viewport emulation. Safari, Firefox, physical device testing and assistive-technology sessions remain unverified. Official artwork still depends on network/cache availability. Tonight’s Pick works from saved metadata and uses initials when artwork is unavailable.

The release is prepared for manual staged activation. New journal writes remain disabled in the committed production frontend configuration until that activation is completed.
