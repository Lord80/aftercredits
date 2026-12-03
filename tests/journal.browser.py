"""Run Phase 4B against disposable private archives and locally served catalog/art fixtures."""

import csv
from io import StringIO
import json
import os
from pathlib import Path
import runpy
import shutil
import sys
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright

HERE = Path(__file__).resolve().parent
fixture = runpy.run_path(str(HERE / "cloud.browser.py"))
ROOT = HERE.parent
CAPTURES = Path(sys.argv[1]) if len(sys.argv) > 1 else None
GUEST = fixture["GUEST"]
PRIVATE_NOTE = "The quiet after the last train.\n雪 <em>stayed with me</em>."
NAMES = [
    "The Last Tram",
    "Letters from the Lake",
    "Between Two Skies",
    "Rain on the Platform",
    "The Projection Booth",
]
ART = ["morning-rail", "lakeside-morning", "twilight", "morning-tickets", "projection"]


def movie(i, media="movie"):
    n = i % len(NAMES)
    title = NAMES[n] + (f" · {i}" if i >= len(NAMES) else "")
    return fixture["record"](
        f"{media}-{i}",
        title,
        media,
        tmdbId=i + 10,
        metadata=dict(
            title=title,
            originalLanguage="ja",
            originalTitle="終電" if i == 0 else title,
            posterPath="/" + ART[n] + ".webp",
            backdropPath="/" + ART[n] + ".webp",
            releaseDate=f"{2020 + n}-04-18",
            genres=[
                {"id": 18 if n % 2 == 0 else 12, "name": "Drama" if n % 2 == 0 else "Adventure"}
            ],
            overview="A last tram crosses the river as the city wakes."
            if n == 0
            else "A story about the things a familiar place holds.",
        ),
    )


def routes(ctx):
    def catalog(route):
        url = urlsplit(route.request.url)
        fields = parse_qs(url.query)
        record = movie(0, fields["type"][0])
        item = {key: record[key] for key in ("mediaType", "tmdbId", "metadata")}
        route.fulfill(
            json={"results": [item]} if url.path == "/search" else {"item": item},
            headers={"Access-Control-Allow-Origin": "*"},
        )

    def image(route):
        name = Path(urlsplit(route.request.url).path).name
        assert name in {n + ".webp" for n in ART}
        route.fulfill(path=ROOT / "assets/images" / name, content_type="image/webp")

    ctx.route("https://*.workers.dev/**", catalog)
    ctx.route("https://image.tmdb.org/**", image)


def shelf(page, name):
    if name == "planned":
        page.locator("#watchlist-open").click()
        expect(page.locator("#watchlist-open")).to_have_attribute("aria-current", "page")
    else:
        page.locator("#library-open").click()
        button = page.locator(f".shelf-tabs [data-shelf={name}]")
        button.click()
        expect(button).to_have_attribute("aria-pressed", "true")


def capture(page, name):
    page.evaluate("document.fonts.ready")
    page.evaluate(
        """async()=>{await Promise.all([...document.images].filter(i=>i.loading!=='lazy').map(i=>i.decode().catch(()=>{}))) }"""
    )
    fixture["capture"](page, CAPTURES, name)


def axe(page, selector):
    if os.getenv("AXE_JS"):
        page.add_script_tag(path=os.environ["AXE_JS"])
        violations = page.evaluate(
            """async s=>(await axe.run(s,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa']}})).violations.map(v=>[v.id,v.nodes.map(n=>n.target)])""",
            selector,
        )
        assert not violations, violations


def add_later(page, catalog, media="movie"):
    page.locator(".header-inner [data-add]").click()
    page.locator(f'#editor input[value="{media}"]').check()
    page.get_by_label("Watch later", exact=True).check()
    expect(page.locator(".rating-bay")).to_be_hidden()
    if catalog:
        page.locator("#catalog-query").fill("last")
        page.locator("#matches button").click()
    else:
        page.locator("#manual-mode").click()
        page.locator("#title").fill("Morning Paper")
    page.locator("#save").click()


def download(page, id):
    with page.expect_download() as result:
        page.locator(id).click()
    return Path(result.value.path()).read_bytes()


def backup_recovery(page):
    original = fixture["entries"](page)
    page.locator("#vault-open").click()
    backup = json.loads(download(page, "#vault-json"))
    assert backup["backupVersion"] == 2 and backup["collection"] == {
        "version": 3,
        "entries": original,
    }
    page.locator("#vault-advanced summary").first.click()
    sheet = list(csv.DictReader(StringIO(download(page, "#vault-csv").decode("utf-8-sig"))))
    assert any(
        r["Private notes"] == PRIVATE_NOTE
        and r["Date watched"] == "2024-05-18"
        and r["Favorite"] == "Yes"
        for r in sheet
    )
    assert any(r["Watch status"] == "planned" and r["Personal rating"] == "" for r in sheet)

    def upload(data):
        page.locator("#vault-file").set_input_files(
            dict(name="archive.json", mimeType="application/json", buffer=json.dumps(data).encode())
        )

    upload(backup)
    expect(page.locator("#vault-apply")).to_be_disabled()
    page.locator("#vault-cancel").click()
    upload({"version": 2, "entries": []})
    page.locator("#vault-replace summary").click()
    page.locator("[name=vault-mode][value=restore]").check()
    assert json.loads(download(page, "#vault-copy"))["collection"] == backup["collection"]
    page.locator("#vault-consent").check()
    page.locator("#vault-apply").click()
    expect(page.locator("#vault-preview")).to_be_hidden()
    assert json.loads(fixture["read"](page, GUEST)) == {"version": 3, "entries": []}
    if not page.locator("#vault-advanced").evaluate("e=>e.open"):
        page.locator("#vault-advanced summary").first.click()
    page.locator("#vault-history button").first.click()
    download(page, "#vault-copy")
    page.locator("#vault-consent").check()
    page.locator("#vault-apply").click()
    expect(page.locator("#vault-preview")).to_be_hidden()
    assert fixture["entries"](page) == original
    page.keyboard.press("Escape")


def guest(browser, url, services):
    ctx, page, _, errors = fixture["device"](browser, url, services)
    routes(ctx)
    shelf(page, "planned")
    page.locator("#tonight-open").click()
    expect(page.locator("#pick-again")).to_be_hidden()
    expect(page.locator("#pick-detail")).to_be_hidden()
    page.keyboard.press("Escape")
    expect(page.locator("#tonight-open")).to_be_focused()
    add_later(page, True)
    expect(page.locator("#editor")).to_be_hidden()
    (rec,) = fixture["entries"](page)
    assert (
        rec["rating"] is None
        and rec["tmdbId"] == 10
        and rec["cinemaJournal"] == {"version": 1, "status": "planned"}
    )
    expect(page.locator("#total")).to_have_text("00")
    expect(page.locator("#average")).to_have_text("—")
    add_later(page, True)
    expect(page.locator("#logging-existing")).to_be_visible()
    page.keyboard.press("Escape")
    page.locator("#results .open-card").first.click()
    expect(page.locator("#detail-title")).to_have_text(rec["title"])
    page.locator("#mark-watched").click()
    expect(page.locator("#rating")).to_be_focused()
    page.locator("#save").click()
    assert fixture["entries"](page) == [rec]
    page.locator("#rating").fill("8.5")
    page.locator("#log-journal summary").click()
    page.locator("#viewed-input").fill("2024-05-18")
    page.locator("#notes-input").fill(PRIVATE_NOTE)
    page.locator("#save").click()
    expect(page.locator("#leaf-notes")).to_have_text(PRIVATE_NOTE)
    assert page.locator("#leaf-notes em").count() == 0
    page.locator("#detail-heart").click()
    expect(page.locator("#detail-heart")).to_have_attribute("aria-pressed", "true")
    page.keyboard.press("Escape")
    expect(page.locator("#total")).to_have_text("01")
    expect(page.locator("#average")).to_have_text("8.5")
    add_later(page, False, "tv")
    expect(page.locator("#editor")).to_be_hidden()
    final = fixture["entries"](page)
    before = next(e for e in final if e["id"] == rec["id"])
    assert before["cinemaJournal"] == dict(
        version=1, status="watched", favorite=True, watchedOn="2024-05-18", notes=PRIVATE_NOTE
    )
    assert all(before[k] == rec[k] for k in ("id", "added", "tmdbId", "metadata"))
    backup_recovery(page)
    page.reload()
    shelf(page, "favorites")
    page.locator("[data-layout=gallery]").click()
    expect(page.locator("#results [data-film]")).to_have_count(1)
    page.locator("[data-action=favorite]").click()
    expect(page.locator("#results [data-film]")).to_have_count(0)
    assert fixture["entries"](page)[1]["id"] == rec["id"]
    assert not errors, errors
    ctx.close()


def showcase(browser, url, services):
    ctx, page, _, errors = fixture["device"](browser, url, services)
    routes(ctx)
    sample = []
    for i in range(1000):
        entry = movie(i, "tv" if i % 10 == 9 else "movie")
        if i % 3 == 0:
            entry.update(rating=None, cinemaJournal=dict(version=1, status="planned"))
        elif i % 5 == 0:
            entry.update(
                cinemaJournal=dict(
                    version=1,
                    status="watched",
                    favorite=True,
                    notes="The stillness of the closing scene lingered.",
                    watchedOn="2024-02-29",
                )
            )
        sample.append(entry)
    page.evaluate(
        "(x)=>localStorage.setItem('aftercredits.collection.v2',JSON.stringify({version:3,entries:x}))",
        sample,
    )
    page.reload()
    shelf(page, "planned")
    page.locator("#filter-open").click()
    expect(page.locator("#discovery-rating")).to_be_hidden()
    page.locator("[name=yearFrom]").fill("2020")
    page.locator("#discovery-form [type=submit]").click()
    page.locator("#query").fill("終電")
    for layout in ("gallery", "compact", "screening"):
        page.locator(f"[data-layout={layout}]").click()
        expect(page.locator("#results [data-film]")).to_have_count(1)
    page.locator("#query").fill("")
    for layout, limit in (("gallery", 24), ("compact", 60), ("screening", 72)):
        page.locator(f"[data-layout={layout}]").click()
        expect(page.locator("#results [data-film]")).to_have_count(limit)
    # Short, intentionally composed archive for captures, in the same isolated profile.
    short = []
    for i in range(5):
        item = movie(i)
        if i < 3:
            item.update(rating=None, cinemaJournal=dict(version=1, status="planned"))
        else:
            item.update(
                cinemaJournal=dict(
                    version=1,
                    status="watched",
                    favorite=True,
                    notes="I keep thinking about the silence between the announcements. It made this familiar place feel new again.",
                    watchedOn="2024-05-18",
                )
            )
        short.append(item)
    short.append(dict(movie(0, "tv"), rating=None, cinemaJournal=dict(version=1, status="planned")))
    page.evaluate(
        "(x)=>localStorage.setItem('aftercredits.collection.v2',JSON.stringify({version:3,entries:x}))",
        short,
    )
    page.reload()
    shelf(page, "planned")
    page.evaluate("window.scrollTo(0,0)")
    capture(page, "next-screening-desktop")
    shelf(page, "favorites")
    page.locator("[data-layout=gallery]").click()
    page.evaluate("window.scrollTo(0,0)")
    capture(page, "hall-of-fame-desktop")
    page.set_viewport_size(dict(width=390, height=844))
    shelf(page, "planned")
    for width in (320, 390, 768):
        page.set_viewport_size(dict(width=width, height=844))
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    page.set_viewport_size(dict(width=390, height=844))
    page.locator("#tonight-open").click()
    page.locator("#pick-type").select_option("movie")
    page.locator("#pick-genre").select_option("18")
    prior = page.locator("#pick-title").inner_text()
    page.locator("#pick-again").click()
    assert page.locator("#pick-title").inner_text() != prior
    page.locator("#pick-type").select_option("tv")
    expect(page.locator("#pick-again")).to_be_hidden()
    expect(page.locator("#pick-title")).to_have_text(NAMES[0])
    axe(page, "#tonight")
    capture(page, "tonight-mobile")
    page.locator("#pick-detail").click()
    expect(page.locator("#detail-title")).to_have_text(NAMES[0])
    page.keyboard.press("Escape")
    expect(page.locator("#tonight-open")).to_be_focused()
    shelf(page, "favorites")
    page.locator("#results [data-action=details]").first.click()
    page.locator("#leaf-notes").scroll_into_view_if_needed()
    axe(page, "#journal-leaf")
    capture(page, "journal-mobile")
    page.keyboard.press("Escape")
    page.emulate_media(reduced_motion="no-preference")
    shelf(page, "planned")
    page.locator("#tonight-open").click()
    page.locator("#pick-type").select_option("movie")
    page.locator("#pick-genre").select_option("")
    for _ in range(6):
        page.locator("#pick-again").dispatch_event("click")
    page.keyboard.press("Escape")
    expect(page.locator("#tonight")).to_be_hidden()
    expect(page.locator("#tonight-open")).to_be_focused()
    assert not page.evaluate(
        "document.querySelector('#tonight').getAnimations({subtree:true}).length"
    )
    assert not errors, errors
    ctx.close()


def cloud(browser, url, services):
    a, pa, net, ea = fixture["device"](browser, url, services)
    b, pb, _, eb = fixture["device"](browser, url, services, True)
    routes(a)
    routes(b)
    email, pw, uid = services["users"][0]
    key = f"aftercredits.cloud.v1.{fixture['HOST']}.{uid}.archive"
    fixture["login"](pa, email, pw)
    fixture["signed_in"](pa, uid)
    pa.wait_for_function("k=>!!JSON.parse(localStorage[k]).lastSync", arg=key)
    expect(pa.locator("#journal-shelves")).to_be_hidden()
    # Drop an acknowledgement on v1, upgrade, then replay the original receipt through v2.
    net["drop"] = True
    fixture["change"](pa, dict(title="Legacy before rollout", mediaType="movie", rating=6.5))
    pa.wait_for_function("k=>!!JSON.parse(localStorage[k]).flight", arg=key)
    pa.wait_for_timeout(600)
    assert net["lost"]
    flight = json.loads(fixture["read"](pa, key))["flight"]
    services["sql"]("update aftercredits_private.journal_rollout set enabled=true where singleton")
    net["block"] = False
    pa.reload()

    def upgraded(p):
        p.wait_for_function("k=>JSON.parse(localStorage[k]||'null')?.version===2", arg=key)

    def settle(p):
        p.wait_for_function(
            "k=>{const c=JSON.parse(localStorage[k]);return c.lastSync&&!c.pending.length&&!c.flight&&!c.incoming}",
            arg=key,
            timeout=18000,
        )

    def pull(p):
        before = json.loads(fixture["read"](p, key))["lastSync"]
        p.evaluate("dispatchEvent(new Event('online'))")
        p.wait_for_function(
            "([k,t])=>JSON.parse(localStorage[k]).lastSync!==t", arg=[key, before], timeout=18000
        )
        settle(p)

    upgraded(pa)
    settle(pa)
    assert services["sql"]("select max(revision) from aftercredits_private.heads") == "1"
    assert (
        services["sql"](
            "select count(*) from aftercredits_private.operations where op_id='"
            + flight["id"]
            + "'"
        )
        == "1"
    )
    fixture["login"](pb, email, pw)
    fixture["signed_in"](pb, uid)
    upgraded(pb)
    settle(pb)
    add_later(pa, True)
    expect(pa.locator("#editor")).to_be_hidden()
    settle(pa)
    pull(pb)
    saved = next(e for e in fixture["entries"](pb) if e["rating"] is None)
    pa.evaluate("navigator.serviceWorker.ready")
    pa.reload()
    pa.wait_for_function("!!navigator.serviceWorker.controller")
    a.set_offline(True)
    pa.reload(wait_until="domcontentloaded")
    shelf(pa, "planned")
    pa.locator("#results .open-card").first.click()
    pa.locator("#edit-journal").click()
    pa.locator("#notes-input").fill(PRIVATE_NOTE)
    pa.locator("#save").click()
    expect(pa.locator("#leaf-notes")).to_have_text(PRIVATE_NOTE)
    assert json.loads(fixture["read"](pa, key))["pending"]
    shelf(pb, "planned")
    pb.locator("#results .open-card").first.click()
    pb.locator("#mark-watched").click()
    pb.locator("#rating").fill("9.5")
    pb.locator("#log-journal summary").click()
    pb.locator("#viewed-input").fill("2024-05-18")
    pb.locator("#save").click()
    pb.locator("#detail-heart").click()
    expect(pb.locator("#detail-heart")).to_have_attribute("aria-pressed", "true")
    settle(pb)
    a.set_offline(False)
    settle(pa)
    pull(pb)
    for p in (pa, pb):
        entries = fixture["entries"](p)
        row = next(e for e in entries if e["id"] == saved["id"])
        assert (
            len(entries) == 2
            and row["rating"] == 9.5
            and row["added"] == saved["added"]
            and row["metadata"] == saved["metadata"]
        )
        assert row["cinemaJournal"] == dict(
            version=1, status="watched", favorite=True, notes=PRIVATE_NOTE, watchedOn="2024-05-18"
        )
    # The series uses the same identity, null-rating and synchronization path.
    pa.keyboard.press("Escape")
    add_later(pa, False, "tv")
    expect(pa.locator("#editor")).to_be_hidden()
    settle(pa)
    pull(pb)
    series = next(e for e in fixture["entries"](pb) if e["mediaType"] == "tv")
    assert series["rating"] is None and series["cinemaJournal"]["status"] == "planned"
    # Repeat 002 on a populated, enrolled archive including its original receipt.
    state = "select (select to_jsonb(array_agg(x)) from aftercredits_private.entries x), (select to_jsonb(array_agg(y)) from aftercredits_private.operations y), (select to_jsonb(array_agg(z)) from aftercredits_private.heads z)"
    baseline = services["sql"](state)
    services["sql"]((ROOT / "supabase/migrations/002_cinema_journal.sql").read_text())
    assert (
        services["sql"](state) == baseline
        and services["sql"]("select enabled from aftercredits_private.journal_rollout") == "t"
    )
    assert not ea + eb, ea + eb
    a.close()
    b.close()


if __name__ == "__main__":
    with (
        fixture["stack"]() as services,
        fixture["site"](journal=True) as url,
        sync_playwright() as pw,
    ):
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
        for test in (guest, showcase, cloud):
            test(browser, url, services)
            print("Passed", test.__name__, flush=True)
        browser.close()
