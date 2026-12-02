# Phase 6A — Production readiness & security

## Executive summary

**Code-level recommendation: conditional go for an invite-only private beta after the operator checklist below is completed. This is not an attestation of the live deployment.** The audit used Phase 5B commit `036474b`, repository configuration and disposable services. Production accounts, database contents, SMTP, dashboard settings and infrastructure were not accessed or changed.

Two reproducible input-validation defects were fixed. Malformed catalog metadata and oversized manual titles could be saved to a guest archive that the backup validator would subsequently refuse to export. Catalog search/details now share the existing strict catalog validator; new records are validated before storage, and changed display titles respect portable text limits. Valid search summaries remain saveable when full details fail. Existing records are neither repaired automatically nor discarded.

The approved interface, artwork, authentication, storage formats, queues, backup versions, RPC contracts, Worker and production configuration are unchanged. No migration or Worker deployment is needed. The frontend shell release is **`6a-readiness.1`**; all modified runtime files were already in its manifest.

**Verification:** 63 Node tests, all 13 existing Chromium browser suites, a new desktop/mobile boundary suite, and a new disposable authorization/restore integration suite passed. Firefox and WebKit could not be installed because the environment denied their download domains. Passing tests is evidence about these cases, not proof that the application is secure.

## Threat model and audit scope

Protected assets are private titles, notes, ratings, dates, owner identity, sessions, pending edits, recovery copies and catalog credentials. The relevant actors are an unauthenticated caller, another authenticated invitee, a malicious backup/catalog response, a compromised dependency or same-origin page, and an operator making a deployment or restore mistake. Network interruptions, lost acknowledgements and full device storage are also integrity threats.

| Boundary | Existing controls inspected and exercised | Important limit |
| --- | --- | --- |
| Browser → Supabase | Supported GoTrue authentication; rotating refresh tokens serialized with Web Locks; request deadlines/cancellation; account-bound page/cache/queue/history/preferences; reload guard on identity change. | An offline cached archive is intentionally accessible on its trusted device. LocalStorage and exported backups are readable, not encrypted. |
| Authenticated caller → database | Verified JWT subject → `auth.uid()`; explicit definer `search_path`; no direct client table writes; owner-select RLS; transactional head lock, immutable receipts, revisions and tombstones; old-client protocol guards. | Editable profile metadata is never an authority. Production grants and exposed schemas still require operator verification. |
| Catalog → collection | Fixed proxy routes/parameter allowlists, image-path restrictions, plain-text rendering, bounded metadata and new-write validation. | API failures remain possible. External services see necessary search/filter parameters and the requester's network information, not private notes or local ranking inputs. |
| File → import/recovery | Whole-file validation, 16 MiB/50,000-entry limits, bounded nested fields, identity checks, explicit conflict choices, recovery checkpoint and destructive-restore consent. | JSON and CSV include private notes. A generated download is not evidence that its file was retained safely. |
| Proxy → TMDB | Server-only secret, fixed upstream origin, redirect rejection, 7 s timeout, 1 MiB body cap, allowlisted endpoints, per-isolate concurrency bound, native rate-limit binding and bounded public discovery caching. | CORS is not authentication; non-browser clients can spoof Origin. The public endpoint's quotas need monitoring. |
| Release → offline clients | Atomic shell precache, exact public asset allowlist, waiting worker, scoped cache cleanup; auth/API responses and personal collections are not precached. | Older open tabs keep their old shell until closed. Browser closure cannot guarantee background synchronization. |

The audit covered frontend trust boundaries and repository-wide rendering/credential searches, SQL migrations, Worker modules/bindings, the public configuration, service worker, dependency assets and Phase 3A–5B documentation. No unsafe HTML/eval rendering sink was found in the application modules; user strings use text nodes/textContent. Catalog artwork resolves through the existing restricted TMDB image path. No new sanitizer, dependency or security service was added.

A pattern scan of 280 relevant tracked/history text objects found no private-key blocks, `sb_secret_` values, GitHub tokens, AWS access IDs or JWT-shaped credentials. This is a limited scan, not an entropy-based secret audit or a credential-rotation guarantee. The Supabase publishable key, project URL, Worker URL and optional CAPTCHA site key are intentionally public. The TMDB token, database/SMTP passwords, privileged keys and CAPTCHA secret must remain outside this repository.

GSAP 3.15.1 and the three licensed fonts are self-hosted. GSAP remains optional; failed GSAP and Web Animations calls are covered by regression tests. Turnstile is the only optional external authentication script and loads only when configured. No live vulnerability-database audit or third-party infrastructure penetration test was performed.

## Prioritized findings and fixes

| ID / severity | Reproducible evidence on `036474b` | Fix and verification |
| --- | --- | --- |
| F01 · **Medium**, archive availability/integrity | Intercept `/search` and `/details` with a matching identity whose `metadata.releaseDate` is `2024-13-01`. Select and save it as a guest. Storage accepts it; Data & backup → Download a backup fails with `Entry 1 · Invalid release date.` Malformed genre structures also passed the old search boundary. | `js/catalog.js` validates every search hit and full detail response using the existing `validatedItem`, checks result shape and the 20-result contract, and copies supported fields only. Invalid hits cannot become selectable; a valid hit in a mixed page remains usable. Invalid full details fall back to the validated search summary. New mutation validation is a second boundary. Node and browser tests prove unchanged bytes on rejection and an exact downloadable backup after fallback. |
| F02 · **Low**, local input reliability | `changeMovie({title: 'x'.repeat(65537), rating: 7.5, mediaType: 'movie'})` succeeds on 5B; `backupText(snapshot().items)` then fails with `Entry 1 · Invalid display title.` This is local availability failure, not code execution. | New/changed titles reject excessive text, NUL and unpaired surrogates. Every newly created record passes `requireEntries` before a write. Tests reject add/edit attempts without changing original bytes; normal Unicode/emoji, half-point ratings and historical-reader compatibility remain intact. |

Neither issue established an authentication bypass or cross-account disclosure. No verified defect required changing database authorization or the Worker. Fixes deliberately do not scan/rewrite historical stored metadata. A pre-existing malformed archive can still need manual recovery: preserve its exact owner-scoped bytes privately before intervention, use an isolated copy for diagnosis, and never clear browser data or hand-edit an account sync cache. This release prevents new instances; it does not silently “repair” unknown user history.

### Actual browser evidence

These are screenshots of isolated Chromium fixtures, not production accounts or invented TMDB responses presented as live results. Artwork is intentionally absent for the synthetic catalog title. The layout and glass system remain unchanged.

| Case | Desktop | Mobile |
| --- | --- | --- |
| 5B accepts the bad date, then backup fails | [Before](captures/before-backup-failure-desktop.webp) | [Before](captures/before-backup-failure-mobile.webp) |
| 6A stops the invalid response at the picker | [Rejected response](captures/after-rejected-response-desktop.webp) | [Rejected response](captures/after-rejected-response-mobile.webp) |
| Valid summary survives failed full details and exports correctly | [Backup generated](captures/after-backup-desktop.webp) | [Backup generated](captures/after-backup-mobile.webp) |

## Reliability, compatibility and accessibility results

[Recorded suite results](test-results.json) · [Targeted browser checks](../../tests/readiness.browser.py) · [Authorization and restore checks](../../tests/readiness.integration.py) · [SQL assertions](../../tests/cloud/readiness.sql)

| Area | Actual verification |
| --- | --- |
| Authentication | Disabled registration, administrator-created accounts, opt-in verified signup in disposable configuration, password recovery with actual template/OTP delivery to Mailpit, refresh rotation, revoked/expired sessions, CAPTCHA adapter failures and profile updates. No password persistence is implemented by the application. |
| Account isolation | Two users and independent browser contexts; account switching, returning cached archives, unsent changes, owner-specific history/preferences, guest import consent. Forged JWT subject rejected with HTTP 401; adding an owner RPC argument rejected. Profile `user_metadata` claiming another subject/service role does not confer access. |
| SQL | Both existing migrations applied twice on disposable PostgreSQL 17; anonymous/no-subject denial, no direct core/table access, RLS on entries/heads/operations under temporary read grants, owner-independent IDs and deletions, failed-batch atomicity, exact receipt replay and incompatible-client guards. Grants and fixture writes in the new SQL assertions roll back. |
| Synchronization | Concurrent device edits, independent field merge, explicit rating/deletion conflicts, pagination interrupted before commit, duplicate/lost-ack replay, offline reload/edit/reconnect, bounded foreground checks, session expiry and cross-tab changes. |
| Storage and recovery | Quota failures leave durable account bytes intact; guest temporary-memory mode is reported. Invalid/oversized backups, nested unsafe fields, CSV formula handling, cancelled/stale previews, recovery checkpoints, import/restore round trips, download receipts and cross-tab locks pass. |
| Database recovery | A real `pg_dump -Fc` / `pg_restore` round trip inside a disposable cluster preserves private notes, row data, receipt replay, RLS and anonymous RPC denial. A cursor newer than the restored head is rejected. This proves a **rewind requires reconciliation**, not that a managed Supabase production restore is automatically safe. |
| Existing product | All screening/gallery/compact, catalog/manual CRUD, journal/watchlist/favorites, Tonight's Pick, Discover, Insights/Wrapped and Data Vault suites pass. Discovery remains lazy, bounded and cancellable; offline Discover reports its unavailable catalog honestly. |
| Offline release | 5B's controlled client still receives its original catalog module while 6A waits. Closing it activates the new complete shell. Session, pending archive and discovery preferences remain byte-identical. Offline reopening, editing and lazy experiences pass. |
| Mobile/access | Chromium layouts include 320, 360, 390, 430, 768 pixels, landscape and keyboard-sized reduced-height viewports. Keyboard focus/restore, touch-sized controls, long text, reduced motion, missing artwork and failed animation APIs pass. Axe-core 4.14.1 checks in the existing suites and new projection test report no tested WCAG A/AA violations. |

Firefox 153 / Playwright build 1538 and WebKit 26.5 / build 2336 installation attempts both failed with **403 Domain forbidden** on their browser distribution hosts. No Firefox, WebKit or Safari pass is claimed. Physical mobile keyboards, VoiceOver/TalkBack/NVDA speech output, real-device GPU/battery behavior and live SMTP/CAPTCHA/TMDB/Supabase behavior remain unverified. Viewport emulation and automated accessibility scans do not replace those checks.

### Comparable local performance

Ten alternating fresh-context runs per revision, in two retained batches, used Chromium 156.0.8078.79, identical 1,000-title manual archives, local HTTP, 1152 × 760, reduced motion and no CPU/network throttling. Catalog responses were intercepted. No production latency was measured. [All observations and method](performance.json)

| Median | Phase 5B | Phase 6A |
| --- | ---: | ---: |
| Collection ready after reload | 146.35 ms | 167.80 ms |
| Search and forced layout | 24.75 ms | 23.95 ms |
| Poster step and forced layout | 5.00 ms | 4.50 ms |
| Editor opening and layout | 21.20 ms | 20.55 ms |
| First lazy Insights opening | 59.35 ms | 62.65 ms |
| First lazy Discover selection | 90.60 ms | 91.50 ms |
| Mounted records / catalog discovery requests | 72 / 1 | 72 / 1 |

The observed startup median is 21.45 ms higher; this pass makes **no speedup claim**. Startup varied between batches, while the startup path and rendering architecture are unchanged. No sustained performance bottleneck was established that justified a refactor. No new runtime dependency, extra startup request, backdrop filter or animation was introduced. Retain these observations as a baseline; remote artwork transfer, cloud latency and corporate network stalls are outside this benchmark.

## Manual production checks and beta operations

Nothing in this section was executed against production. Dashboard labels may differ with provider updates. Use project-admin access from a trusted device; never paste privileged credentials into source, issues, logs or screenshots.

### 1. Confirm deployment and ownership settings

1. In GitHub **Settings → Pages**, verify the approved `main` branch/root deployment and **Enforce HTTPS**. Verify the exact site URL `https://lord80.github.io/aftercredits/`. Review collaborator access, require review of code/config changes, and enable MFA on GitHub, Cloudflare and Supabase operator accounts.
2. Audit other sites hosted on `https://lord80.github.io`: different repository paths share a browser origin and therefore LocalStorage. Do not host untrusted scripts on that origin. Use a dedicated trusted origin before sharing if this cannot be guaranteed; a move needs a planned export/reconnection because browser storage is origin-bound.
3. Confirm `js/cloud-config.js` still targets the intended project and contains only its **publishable** key; `js/config.js` still targets the deployed catalog Worker. Keep `allowRegistration = false`, existing journal enablement and current account settings. Do not rotate public configuration as a troubleshooting shortcut.
4. In Supabase **Data API settings**, keep `aftercredits_private` out of exposed schemas. Run [production-checks.sql](production-checks.sql) manually in the SQL editor. Compare RLS, permissions, five public RPCs, definer search paths and journal enablement with its expected results. Any discrepancy is a **no-go** until reviewed; do not blindly rerun migrations as a fix. Do not collect user rows for this check.
5. Keep refresh-token rotation enabled. Preserve the existing multi-device session policy. Set an appropriate password policy and session lifetime in the Auth dashboard; review their effects in staging before changing them. Previously issued access tokens may remain valid until expiry after logout/revocation.

### 2. Invite accounts; verify email and recovery

1. Under Supabase **Authentication → Sign In / Providers**, keep Email enabled, **Allow new users to sign up off**, **Confirm email on**, and anonymous sign-ins off. The frontend flag alone does not close the public signup endpoint.
2. Under **URL Configuration**, verify the Site URL including `/aftercredits/` and the trailing slash. Restrict redirect URLs to actual deployment locations; avoid wildcard production redirects. The current app uses codes entered in its forms.
3. Configure custom SMTP with a verified sending domain, SPF/DKIM and provider-supported TLS. Store SMTP credentials in Supabase only. Install the existing [confirmation](../phase-4a-1/email/confirmation.html) and [recovery](../phase-4a-1/email/recovery.html) templates using `{{ .Token }}`. Do not replace them with an unsupported redirect-only flow.
4. Review Auth request/email rate limits and SMTP quotas together. A small-pilot starting point is 30 auth emails/hour, at least 60 seconds between sends to one address and a 15-minute OTP lifetime, **subject to provider limits**. Preserve recovery capacity. These are proposed operator values, not claims about configured production limits.
5. Test verification, wrong/expired codes, resend and recovery using a disposable staging user and a mailbox outside the operator team. Production `recoveryEmailEnabled` currently advertises support; do not invite users until actual delivery works. If it cannot be configured, publish that existing flag as false through a reviewed release rather than advertising unusable recovery.
6. Under **Users → Add user → Create new user**, create an invited account with a unique strong temporary password. Auto-confirm only after independently verifying the recipient's address. With mail working, let the friend choose their password through **Forgot password?**; avoid sending passwords in ordinary chat. Display names are editable profile metadata, never roles.
7. Optional Turnstile requires a matching frontend public site key and Supabase server-side CAPTCHA secret. Validate it in staging before enabling both. Do not enable public registration as part of this phase.

### 3. Catalog and free-tier usage

The existing deployed Phase 5A Worker is sufficient; **do not redeploy or change it for 6A**. Verify its `TMDB_READ_TOKEN` is a Secret, `ALLOWED_ORIGINS` contains only intended origins (scheme/host/port, no repository path), and `CATALOG_LIMITER` matches [wrangler.toml](../../worker/wrangler.toml): namespace `1001`, 45 requests/60 seconds per IP. Discover fails closed without that binding; legacy search/details have a weaker per-isolate fallback. The native limiter is approximate/location-scoped, not a global budget or authentication mechanism. Shared-IP beta users can share the allowance; rotating attackers can evade per-IP budgets.

Use existing provider dashboards: Cloudflare Worker request/error/CPU/429 counts; Supabase database size, API errors, Auth failures and email limits; SMTP delivery/bounces; TMDB account usage where available. Check daily during the first beta week, then weekly if stable. Record actual plan limits in the operator's private runbook and investigate before they are exhausted. Free-tier quotas, inactivity pausing and retention policies can change; no paid-tier backup or availability promise is assumed here.

Receipts and tombstones grow with historical writes even though active titles and individual requests are bounded. Monitor their sizes with the read-only SQL. The existing 32 MiB/100,000-change RPC bounds are correctness limits, not per-account request budgets. **Do not prune them ad hoc**: doing so can break replay or resurrect offline deletions. Public signup stays closed; a broad public launch needs a separate abuse/retention review. If a future Worker change is needed, use the reviewed [Phase 5A deployment sequence](../phase-5a/README.md#exact-manual-deployment), preserving secret bindings and testing search, details and Discover together.

### 4. Backups and restoration

Use two layers: users' **Data & backup → Download a backup** files outside browser storage, plus an operator database backup. JSON contains private notes and metadata/artwork paths, not the image files, sessions or passwords. CSV is for analysis, not a full restore. Local recovery history cannot survive browser-data deletion. A reasonable beta target is an operator backup at least daily while active and before releases; agree on acceptable data-loss/recovery windows with invitees rather than promising unconfigured RPO/RTO.

For a manual logical database backup on a trusted operator machine:

1. Obtain the actual database connection from Supabase **Connect**. Use the direct connection or supported **session** pooler, not transaction pooling. Install a compatible PostgreSQL client (same major as the server is simplest). Use a private `pg_service.conf` entry named `aftercredits-backup` and a separate mode-0600 password file; configure TLS verification using the project's CA/connection guidance. Do not put the password in a shell command, repository or backup filename.
2. Point `PGSERVICEFILE` and `PGPASSFILE` at those private files. In a private directory run:

   ```sh
   umask 077
   archive="aftercredits-db-$(date -u +%Y%m%dT%H%M%SZ).dump"
   pg_dump --dbname='service=aftercredits-backup' --format=custom --file="$archive"
   pg_restore --list "$archive" > "$archive.manifest"
   sha256sum "$archive" > "$archive.sha256"
   ```

   Check the dump command's exit status **before** proceeding. Verify the manifest includes `auth.users`/identity data, private heads/entries/operations, journal rollout, public RPCs, private helper functions, policies and grants. This full logical snapshot includes sensitive auth material: encrypt/store it using an existing trusted backup facility with access restricted to operators. A checksum alone is neither encryption nor proof of a restorable backup. If managed-schema permissions prevent a full dump, stop and use Supabase's documented backup/export path; do not quietly omit identities or receipt state.
3. A dump does not capture all platform roles, SMTP, JWT signing configuration, API keys or dashboard settings. Keep a private inventory of settings and required secret vault references separately. Verify the plan's actual backup retention and restore options; free-tier downloadable daily backups/PITR are **not assumed**.
4. Rehearse restoration to an **empty disposable compatible cluster/project**, with required platform roles/extensions already provisioned and no app traffic. Verify the checksum, then use `pg_restore --exit-on-error --dbname='service=aftercredits-restore-test' "$archive"`. Do not use `--clean`, point this command at production, or assume a generic local cluster reproduces all Supabase-managed auth roles. For a managed project, follow the provider's current restore procedure and migration compatibility requirements. Run the read-only permission checks and test disposable-account login, notes, sync and receipt replay after restoration. The repository test proves this application round trip in its local service stack, not live managed-service restoration.

Prefer an **owner-authorized JSON import/recovery through the application** for an isolated collection mistake: it keeps the current cloud revision sequence and uses the existing protected mutation path. A whole-database rewind is a disaster-recovery operation:

- Restrict service access in a planned operator-controlled maintenance window; stopping the frontend alone does not stop installed/offline clients.
- Preserve the damaged database and all available user JSON exports/pending device work privately before restoration. Never ask users to clear storage as the first repair step.
- Restore and inspect in isolation first. Restore auth owner UUIDs, archive heads, entries and receipts consistently. Recreating accounts with the same emails but new UUIDs does not restore ownership.
- A restored older head rejects newer cursors; lost operation receipts can also make old queues unsafe to replay automatically. Have an operator-reviewed reconciliation plan for every affected device, preserve its local copies, and re-import chosen records through supported mutations only after matching the intended account/cloud baseline. Unreviewed cache surgery or blanket deletion is unsafe.
- Keep traffic closed until isolated restore, authorization and reconciliation checks pass. If these cannot be established, remain in maintenance and seek provider-assisted recovery. This app does not contain an automated disaster-restore orchestrator.

### 5. Deploy and roll back safely

1. Review the frontend-only diff and test results. Preserve public configuration; no SQL/Worker action is part of this release. Merge through the repository review process and let the existing Pages `main`/root deployment publish it.
2. Test with disposable staging accounts and a saved pending edit before broad distribution. While the prior tab is open, the new worker should wait. Close **all** app tabs, reopen online, and verify `6a-readiness.1` in browser Cache Storage, then offline reopening. Do not unregister workers or clear site data to force an upgrade.
3. An operational rollback must be a **forward release** of known compatible frontend code with a new unique shell identifier. Preserve Phase 4B/migration-002 protocol support, production flags and pending/cache formats. Do not deploy pre-journal code or undo an applied migration. Reverting to vulnerable 5B code reintroduces F01/F02; prefer a minimal correction retaining these guards.
4. Waiting old tabs may continue the prior bug until closed. An emergency cache invalidation requires a separate safety review; deleting browser storage loses unsynchronized work.

### 6. Outages and security incidents

- **Catalog outage:** the saved archive remains usable; retain retries/manual entry. Check Worker errors, limiter and TMDB status. Do not bypass the proxy or paste its secret into the frontend.
- **Supabase/SMTP outage:** distinguish offline/device-saved changes from confirmed cloud saves. Preserve queues and backups, check provider status/quotas and let bounded retries/reconnect handle recovery. Do not repeatedly reset credentials or database state.
- **Suspected exposure:** contain the affected service/account, record timestamps and redacted request IDs, preserve evidence privately and involve the project owner. Stop new invitations. Never attach collections, raw sessions or unredacted logs to a public issue.
- **Leaked privileged secret:** rotate the specific TMDB/SMTP/database/CAPTCHA/privileged API credential in its provider, update the intended secret binding, and validate in staging. A public publishable key is not itself a privileged-secret leak. JWT/signing-key compromise requires provider-guided revocation/rotation; simply changing the publishable key is insufficient.
- **Compromised session or same-origin code:** revoke affected sessions server-side, remove the malicious source/release, account for outstanding access-token lifetime and warn affected users. Offline sign-out cannot prove revocation; revocation cannot remotely erase an already downloaded collection. Preserve unsent work through controlled recovery before device cleanup.
- **Authorization discrepancy:** stop beta expansion and restrict affected API access through an operator-reviewed containment step; investigate grants/RLS/RPCs against source. Do not improvise broad grants or restore unrelated schemas. Notify affected invitees based on established scope and applicable obligations.

## Remaining risks

- **Trusted-browser boundary:** account scoping prevents accidental application-level cross-account access; it is not encryption against someone controlling the same browser profile, a malicious extension or another script on the hosting origin. Sign-out preserves owner queues intentionally. Use separate trusted profiles on shared devices.
- **XSS consequence:** no application XSS sink was identified, but a future XSS or compromised served script could read session material and local archives. The Pages document currently has no Content Security Policy. A tested CSP would be additional defense, not a substitute for safe rendering; a blanket policy added without exercising dynamic styles, images, optional Turnstile and offline modules could break the app. No speculative policy was deployed here.
- **Operator/provider access:** RLS isolates application users, not project administrators. Notes, auth records and full database dumps require private handling. This is not end-to-end encrypted storage.
- **Capacity and recovery:** public proxy quotas, authenticated write-history growth, browser quota/eviction, unsupported historical metadata and database rewind reconciliation remain operational constraints. No automated receipt retention or disaster-recovery system was introduced.
- **Verification limits:** production settings, public mail delivery, live service quotas, supply-chain advisories, managed Supabase restore behavior and non-Chromium/physical-device compatibility were not independently attested. The operator gates below remain necessary.

## Private beta go / no-go

Verified in this task:

- [x] Frontend defects reproduced on 5B and covered by regression tests.
- [x] Existing browser suites, isolated RLS/RPC/Auth tests and database restore rehearsal pass.
- [x] 5B → 6A shell upgrade preserves fixture sessions, preferences and pending edits.
- [x] No new dependency, schema, storage format, live infrastructure change or homepage redesign.

Operator gates before invitations — **not verified against production**:

- [ ] Registration closed on both server and frontend; verified invite-only account procedure.
- [ ] Production permission/exposed-schema checks match source; operator MFA and trusted hosting origin reviewed.
- [ ] Recovery mail actually reaches an external disposable mailbox; rate limits and CAPTCHA configuration (if used) are consistent.
- [ ] Worker secret/bindings, HTTPS configuration and usage budgets reviewed.
- [ ] Independent encrypted database backup and a managed-project restore/reconciliation plan established; user backup guidance shared.
- [ ] Target beta devices tested, including Safari/iOS or Firefox if invitees will use them; keyboard/screen-reader gaps explicitly accepted or resolved.
- [ ] Named operator, outage/incident contact and compatible rollback release identified.

**No-go** for an open/public signup rollout, unresolved ownership/configuration mismatch, unusable password recovery, untrusted same-origin hosting, or an unrehearsed recovery plan. Source and isolated tests support a controlled beta only after these gates are addressed.

## Reproduction

Use the existing Node/Python Playwright/Chromium/Docker environment. Tests create fresh profiles, disposable PostgreSQL 17, GoTrue 2.177.0, PostgREST 12.2.3 and Mailpit 1.21.8. No live credentials are needed. `AXE_JS` points to an existing local axe bundle; it is not an app dependency.

```sh
node --test tests/*.test.mjs
python3 tests/readiness.integration.py
```

Run the seven self-contained browser suites `accounts`, `center`, `cloud`, `picker`, `journal`, `insights`, `discover` as `python3 tests/<name>.browser.py`. Serve the current checkout on a local port, then run `vault`, `discovery`, `motion`, `finish`, `perfection` and `readiness` with its URL. Use isolated profiles only; the scripts own their test data. The readiness and perfection suites accept a capture directory.

```sh
git worktree add --detach /tmp/aftercredits-5b 036474b
python3 tests/discovery-upgrade.browser.py /tmp/aftercredits-5b
python3 tests/readiness.browser.py http://127.0.0.1:8528/ /tmp/before-captures --baseline
python3 tests/readiness.browser.py http://127.0.0.1:8527/ /tmp/after-captures
python3 tests/perfection_perf.py http://127.0.0.1:8528/ http://127.0.0.1:8527/
```

The last three commands assume separate local servers for the baseline/current checkouts. Test catalog traffic is intercepted; no fixture is presented as live metadata. The upgrade test now checks old **module bytes**, rather than an obsolete feature-specific DOM marker, so it also exercises maintenance releases correctly.
