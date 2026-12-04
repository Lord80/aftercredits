"""One focused lifecycle/catalog walkthrough, isolated SQL guards and two-device upgrade.
Uses disposable Auth/PostgREST/Postgres, intercepted catalog and original local artwork.
"""

import json
from pathlib import Path
import runpy
import shutil
import sys
from urllib.parse import parse_qs, urlsplit
from playwright.sync_api import sync_playwright, expect

HERE = Path(__file__).resolve().parent
f = runpy.run_path(str(HERE / "cloud.browser.py"))
ROOT = HERE.parent
CAPTURES = ROOT / "docs/phase-6a-2b/captures"
CATALOG = "https://catalog.fixture.invalid"


def match(id_=44):
    return dict(
        tmdbId=id_,
        mediaType="tv",
        metadata=dict(
            title="The Morning Line" if id_ == 44 else "Letters from the Lake",
            originalTitle="朝の電車",
            releaseDate="2024-04-18",
            originalLanguage="ja",
            genres=[dict(id=18, name="Drama")],
            posterPath="/morning-rail.webp",
            backdropPath="/morning-rail.webp",
            overview="Each morning, two travelers meet on a train through the waking city.",
            seasonCount=2,
            episodeCount=24,
            releaseStatus="Ended",
        ),
    )


def catalog(ctx):
    control = dict(fail=False, count=24)

    def serve(route):
        u = urlsplit(route.request.url)
        q = parse_qs(u.query)
        if control["fail"]:
            return route.fulfill(status=503, json={})
        id_ = int(q.get("id", [45 if "lake" in q.get("q", [""])[0].lower() else 44])[0])
        item = match(id_)
        item["metadata"]["episodeCount"] = control["count"]
        route.fulfill(
            json=dict(item=item) if u.path == "/details" else dict(results=[item]),
            headers={"access-control-allow-origin": "*"},
        )

    ctx.route(CATALOG + "/**", serve)
    ctx.route(
        "https://image.tmdb.org/**",
        lambda r: r.fulfill(
            path=str(ROOT / "assets/images/morning-rail.webp"), content_type="image/webp"
        ),
    )
    return control


def library(p):
    p.locator("#library-open").click()


def watchlist(p):
    p.locator("#watchlist-open").click()
    p.locator("[data-section=tv]").click()


def detail(p, id_):
    p.locator(f'[data-film="{id_}"] .open-card').click()
    expect(p.locator("#detail-dialog")).to_be_visible()


def capture(p, name):
    p.evaluate("document.fonts.ready")
    f["capture"](p, CAPTURES, name)
    assert p.evaluate("document.documentElement.scrollWidth <= innerWidth")


def saved(p):
    expect(p.locator("#editor")).to_be_hidden()


def sync(p):
    f["force"](p)
    library(p)


def archive(p, key):
    return json.loads(f["read"](p, key))


with (
    f["stack"]() as s,
    f["site"](journal=True, lifecycle=True, catalog=CATALOG) as url,
    sync_playwright() as pw,
):
    migration = (ROOT / "supabase/migrations/003_viewing_lifecycle.sql").read_text()
    s["sql"](migration)
    checks = (HERE / "cloud/lifecycle.sql").read_text()
    for placeholder, user in zip(
        ["aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa", "bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb"], s["users"]
    ):
        checks = checks.replace(placeholder, user[2])
    s["sql"](checks)
    print(
        "PASS SQL lifecycle validation, closed gate, old-client fencing, receipt replay and owner authorization",
        flush=True,
    )
    s["sql"]("update aftercredits_private.journal_rollout set enabled=true where singleton")
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    a, pa, wire, errors = f["device"](browser, url, s)
    b, pb, _, errors_b = f["device"](browser, url, s, mobile=True)
    ca = catalog(a)
    catalog(b)
    for p in [pa, pb]:
        f["login"](p, *s["users"][0][:2])
        f["signed_in"](p, s["users"][0][2])
        sync(p)
    key = f"aftercredits.cloud.v1.{f['HOST']}.{s['users'][0][2]}.archive"
    assert archive(pa, key)["version"] == 2
    pa.locator("#global-add").click()
    pa.locator("#editor input[value=tv]").check()
    expect(pa.locator("#watching-choice")).to_be_hidden()
    pa.locator("#editor [data-dismiss]").first.click()
    # Lose a successful v2 reply, then enroll via the new release. Exact flight survives.
    wire["drop"] = True
    id_ = f["change"](
        pa,
        dict(
            title="My morning ritual",
            mediaType="tv",
            rating=None,
            journal=dict(status="planned", notes="Keep this private thought."),
        ),
    )
    pa.wait_for_function("k=>!!JSON.parse(localStorage[k]).flight", arg=key)
    pa.wait_for_function('()=>document.querySelector("#save-status").dataset.state==="attention"')
    flight = archive(pa, key)["flight"]
    assert wire["lost"]
    s["sql"]("update aftercredits_private.lifecycle_rollout set enabled=true where singleton")
    wire["block"] = False
    pa.reload()
    sync(pa)
    pb.reload()
    sync(pb)
    assert archive(pa, key)["version"] == 3 and not archive(pa, key)["flight"]
    assert f["entries"](pa) == f["entries"](pb) and len(f["entries"](pa)) == 1
    op = flight["id"]
    assert (
        s["sql"](f"select count(*) from aftercredits_private.operations where op_id='{op}'") == "1"
    )
    # Repeat migration after enrollment: preserve the archive, receipts and the open gate.
    before = f["entries"](pa)
    s["sql"](migration)
    sync(pa)
    assert f["entries"](pa) == before
    original = before[0]
    watchlist(pa)
    detail(pa, id_)
    pa.locator("#start-watching").click()
    expect(pa.locator("#detail-personal .field-label")).to_have_text("Currently watching")
    pa.locator("#detail-edit").click()
    pa.locator("#catalog-management summary").click()
    pa.locator("#metadata-link").click()
    pa.locator("#catalog-query").fill("morning")
    pa.locator("#matches button").click()
    expect(pa.locator("#catalog-consent-label")).to_be_visible()
    pa.locator("#save").click()
    expect(pa.locator("#form-error")).to_contain_text("Confirm")
    pa.locator("#catalog-consent").check()
    capture(pa, "desktop-catalog-preview")
    pa.locator("#save").click()
    saved(pa)
    linked = f["entries"](pa)[0]
    for k in ["id", "added", "title"]:
        assert linked[k] == original[k]
    assert (
        linked["rating"] is None
        and linked["tmdbId"] == 44
        and linked["cinemaJournal"]["status"] == "watching"
        and linked["cinemaJournal"]["notes"] == original["cinemaJournal"]["notes"]
    )
    sync(pa)
    sync(pb)
    assert f["entries"](pb) == f["entries"](pa)
    watchlist(pa)
    pa.locator("[data-watch-state=watching]").click()
    capture(pa, "desktop-watching")
    detail(pa, id_)
    expect(pa.locator("#detail-facts")).to_contain_text("24")
    expect(pa.locator("#detail-facts")).to_contain_text("Ended")
    pa.locator("#detail-edit").click()
    pa.locator("#catalog-management summary").click()
    ca["count"] = 25
    pa.locator("#metadata-refresh").click()
    expect(pa.locator("#catalog-before")).to_contain_text("ready")
    pa.locator("#save").click()
    saved(pa)
    assert f["entries"](pa)[0]["metadata"]["episodeCount"] == 25
    # Failed details never replace catalog identity; personal editing remains available.
    detail(pa, id_)
    pa.locator("#detail-edit").click()
    pa.locator("#catalog-management summary").click()
    ca["fail"] = True
    pa.locator("#metadata-refresh").click()
    expect(pa.locator("#catalog-status")).to_contain_text("could not be verified")
    expect(pa.locator("#save")).to_be_disabled()
    pa.locator("#catalog-reset").click()
    expect(pa.locator("#save")).to_be_enabled()
    pa.locator("#editor [data-dismiss]").first.click()
    ca["fail"] = False
    sync(pa)
    sync(pb)
    # Mobile completion shares the deliberate-rating logger, then explicit correction consent.
    watchlist(pb)
    capture(pb, "mobile-watching")
    detail(pb, id_)
    pb.locator("#mark-watched").click()
    expect(pb.locator("#score")).to_have_text("—")
    pb.locator("#save").click()
    expect(pb.locator("#form-error")).to_contain_text("Choose")
    pb.locator("#rating").fill("8.5")
    pb.locator("#log-journal summary").click() if not pb.locator(
        "#notes-input"
    ).is_visible() else None
    pb.locator("#viewed-input").fill("2024-05-01")
    pb.locator("#notes-input").fill("A final scene to keep. 雪")
    capture(pb, "mobile-completion")
    pb.locator("#save").click()
    saved(pb)
    expect(pb.locator("#detail-dialog")).to_be_visible()
    pb.locator("#detail-edit").click()
    pb.get_by_label("Currently watching", exact=True).check()
    expect(pb.locator("#status-warning")).to_be_visible()
    pb.locator("#save").click()
    expect(pb.locator("#form-error")).to_contain_text("Confirm")
    pb.locator("#status-consent").check()
    pb.locator("#save").click()
    saved(pb)
    current = f["entries"](pb)[0]
    assert (
        current["rating"] is None
        and current["cinemaJournal"]["status"] == "watching"
        and "watchedOn" not in current["cinemaJournal"]
        and current["cinemaJournal"]["notes"] == "A final scene to keep. 雪"
    )
    sync(pb)
    sync(pa)
    # In-progress status and metadata remain editable offline; independent notes merge.
    pa.evaluate("navigator.serviceWorker.ready")
    pa.reload()
    pa.wait_for_function("!!navigator.serviceWorker.controller")
    a.set_offline(True)
    pa.reload(wait_until="domcontentloaded")
    f["change"](pa, dict(id=id_, journal=dict(status="planned")))
    f["change"](pb, dict(id=id_, journal=dict(notes="Independent device note")))
    sync(pb)
    a.set_offline(False)
    sync(pa)
    sync(pb)
    assert f["entries"](pa) == f["entries"](pb)
    assert (
        f["entries"](pa)[0]["cinemaJournal"]["status"] == "planned"
        and f["entries"](pa)[0]["cinemaJournal"]["notes"] == "Independent device note"
    )
    # Competing catalog identities are whole-record conflicts, never hybrid metadata.
    a.set_offline(True)
    for p, newid in [(pa, 60), (pb, 61)]:
        current = f["entries"](p)[0]
        f["change"](
            p,
            dict(
                id=id_,
                originalEntry=current,
                catalogUpdate=dict(kind="replace", match=match(newid), confirmed=True),
            ),
        )
    sync(pb)
    a.set_offline(False)
    pa.evaluate("window.dispatchEvent(new Event('online'))")
    pa.wait_for_function("k=>!!JSON.parse(localStorage[k]).incoming", arg=key)
    conflict = pa.evaluate(
        "async()=>{const s=await import('./js/cloud/sync.js');const p=s.conflictPreview();await s.resolveConflicts(p.token,new Map(p.conflicts.map(g=>[g.key,'device'])));return p.conflicts.length}"
    )
    assert conflict == 1
    sync(pa)
    sync(pb)
    assert f["entries"](pa) == f["entries"](pb) and f["entries"](pb)[0]["tmdbId"] == 60
    # Portable backup and protected restore/recovery use the existing Vault.
    pa.locator("#vault-open").click()
    with pa.expect_download() as dl:
        pa.locator("#vault-json").click()
    backup = json.loads(Path(dl.value.path()).read_bytes())
    assert backup["backupVersion"] == 3 and backup["collection"]["entries"] == f["entries"](pa)
    pa.locator("#vault-file").set_input_files(
        dict(name="restore.json", mimeType="application/json", buffer=json.dumps(backup).encode())
    )
    expect(pa.locator("#vault-apply")).to_be_disabled()
    pa.locator("#vault-cancel").click()
    # Cross-account search and cache isolation after the lifecycle upgrade.
    f["signout"](pa)
    f["login"](pa, *s["users"][1][:2])
    f["signed_in"](pa, s["users"][1][2])
    sync(pa)
    assert not f["entries"](pa) and len(f["entries"](pb)) == 1
    pa.locator("#collection-search").click()
    pa.locator("#global-query").fill("morning ritual")
    expect(pa.locator("#search-local .search-result")).to_have_count(0)
    assert not errors + errors_b, errors + errors_b
    a.close()
    b.close()
    browser.close()
print(
    "PASS desktop/mobile logger and catalog preview, refresh failures, Watching completion/correction, offline edits, v2 lost-ack upgrade, cross-device identity conflict, backup and account isolation",
    flush=True,
)
