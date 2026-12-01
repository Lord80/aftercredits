"""Discover using isolated catalog/artwork and disposable Supabase services only."""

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
journal = runpy.run_path(str(HERE / "journal.browser.py"))
CAPTURES = Path(sys.argv[1]) if len(sys.argv) > 1 else None
NAMES = [
    "Where the Rain Ends",
    "Letters from the Lake",
    "Between Two Skies",
    "A Small Blue World",
    "The Last Tram",
    "The Projection Booth",
    "Clouds over the Courtyard",
    "A Season of Windows",
    "After the Morning Train",
    "The Quiet Hours",
    "Light across the Water",
    "Postcards from Tomorrow",
]


def candidate(i, media="movie"):
    e = journal["movie"](i, media)
    e["tmdbId"] = 501 + i
    e["metadata"].update(
        title=NAMES[i % 12] + (f" · {i}" if i >= 12 else ""),
        originalTitle="",
        releaseDate=f"{1980 + i % 4 * 10}-04-18",
        originalLanguage=["ja", "en", "fr"][i % 3],
        genres=[
            dict(
                id=[18, 16, 12 if media == "movie" else 10759, 35][i % 4],
                name=["Drama", "Animation", "Adventure", "Comedy"][i % 4],
            )
        ],
    )
    e["metadata"]["overview"] = (
        "A morning rain brings two strangers to a quiet station. As the last clouds drift over the city, a forgotten letter begins a journey of its own."
    )
    return {k: e[k] for k in ("tmdbId", "mediaType", "metadata")} | {
        "quality": dict(average=7.5 + i % 5 / 10, votes=600 + i * 20)
    }


def routes(ctx):
    state = dict(
        requests=[], fail=False, detail_fail=False, fail_genre=False, hold_movie=False, held=[]
    )

    def catalog(route):
        url = urlsplit(route.request.url)
        q = parse_qs(url.query)
        state["requests"].append((url.path, q))
        headers = {"Access-Control-Allow-Origin": "*"}
        if state["hold_movie"] and url.path == "/discover" and q.get("type") == ["movie"]:
            state["held"].append(route)
            return
        if (
            state["fail"]
            or (state["detail_fail"] and url.path == "/details")
            or (state["fail_genre"] and q.get("genre"))
        ):
            return route.fulfill(status=503, json={"error": "Fixture outage"}, headers=headers)
        media = q.get("type", ["movie"])[0]
        if url.path == "/details":
            item = candidate(int(q["id"][0]) - 501, media)
            return route.fulfill(json={"item": item}, headers=headers)
        assert url.path == "/discover", url.path
        assert set(q) <= set(["type", "page", "genre", "language", "period"]), q
        pool = [candidate(i, media) for i in range(300)]
        if q.get("genre"):
            pool = [
                e for e in pool if str(e["metadata"]["genres"][0]["id"]) in q["genre"][0].split(",")
            ]
        if q.get("language"):
            pool = [e for e in pool if e["metadata"]["originalLanguage"] == q["language"][0]]
        if q.get("period"):
            pool = [e for e in pool if e["metadata"]["releaseDate"].startswith(q["period"][0][:3])]
        page = int(q.get("page", ["1"])[0])
        pages = max(1, min(5, (len(pool) + 19) // 20))
        route.fulfill(
            json=dict(results=pool[(page - 1) * 20 : page * 20], page=page, pages=pages),
            headers=headers,
        )

    def art(route):
        name = Path(urlsplit(route.request.url).path).name
        if name not in {n + ".webp" for n in journal["ART"]}:
            return route.abort()
        route.fulfill(path=HERE.parent / "assets/images" / name, content_type="image/webp")

    ctx.route("https://*.workers.dev/**", catalog)
    ctx.route("https://image.tmdb.org/**", art)
    return state


def seed():
    rows = []
    for i in range(6):
        e = journal["movie"](i)
        e["metadata"].update(
            genres=[dict(id=18, name="Drama")], originalLanguage="ja", releaseDate="1995-04-01"
        )
        e.update(
            rating=8.5,
            cinemaJournal=dict(
                version=1, status="watched", favorite=i < 2, notes="PRIVATE fixture note"
            ),
        )
        if i == 0:
            e["tmdbId"] = 501
        rows.append(e)
    return rows


def ready(page):
    expect(page.locator(".discover-feature")).to_be_visible()
    expect(page.locator(".discover-status")).to_have_text("Selection ready.")


def capture(page, name):
    page.evaluate(
        """async()=>{await document.fonts.ready;await Promise.all([...document.querySelectorAll('#discover-dialog img')].map(i=>{i.loading='eager';return i.decode().catch(()=>{})}))}"""
    )
    fixture["capture"](page, CAPTURES, name)


def axe(page):
    if os.getenv("AXE_JS"):
        page.add_script_tag(path=os.environ["AXE_JS"])
        errors = page.evaluate(
            """async()=>(await axe.run('#discover-dialog',{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa']}})).violations.map(v=>[v.id,v.nodes.map(n=>n.target)])"""
        )
        assert not errors, errors


def ui(browser, url, services):
    ctx, page, _, errors = fixture["device"](browser, url, services)
    net = routes(ctx)
    page.evaluate(
        'v=>localStorage.setItem("aftercredits.collection.v2",JSON.stringify({version:3,entries:v}))',
        seed(),
    )
    page.reload()
    assert not net["requests"]
    assert not page.evaluate(
        "performance.getEntriesByType('resource').some(r=>r.name.includes('/discover/'))"
    )
    page.locator("#discover-open").click()
    ready(page)
    assert page.locator("[data-catalog]").count() == 6
    assert page.locator('[data-catalog="movie:501"]').count() == 0
    assert all("PRIVATE" not in json.dumps(r) for r in net["requests"])
    capture(page, "for-you-desktop")
    axe(page)
    chosen = page.locator(".discover-feature").get_attribute("data-catalog")
    page.locator(".discover-feature [data-save]").click()
    expect(page.locator(".discover-status")).to_contain_text("Added to your watchlist")
    saved = [e for e in fixture["entries"](page) if e["tmdbId"] == int(chosen.split(":")[1])][0]
    assert saved["rating"] is None and saved["cinemaJournal"]["status"] == "planned"
    assert "quality" not in saved and "quality" not in saved["metadata"]
    expect(page.locator("#total")).to_have_text("06")
    page.locator(".discover-feature .text-button").click()
    expect(page.locator(".discover-projection")).to_be_visible()
    expect(page.locator("#discover-title-personal")).to_be_hidden()
    expect(page.locator(".discover-status")).to_have_text("Title details ready.")
    capture(page, "title-desktop")
    axe(page)
    request_count = len(net["requests"])
    page.keyboard.press("Escape")
    page.locator(".discover-feature .text-button").click()
    expect(page.locator(".discover-status")).to_have_text("Title details ready.")
    assert len(net["requests"]) == request_count
    page.locator("[data-discover-tab=explore]").click()
    ready(page)
    expect(page.locator("#discover-genre")).to_be_visible()
    page.locator(".discover-feature .text-button").click()
    expect(page.locator(".discover-projection")).to_be_visible()
    page.keyboard.press("Escape")
    expect(page.locator(".discover-feature")).to_be_visible()
    page.locator("[data-discover-tab=explore]").click()
    ready(page)
    page.locator("#discover-genre").select_option("35")
    ready(page)
    page.locator("#discover-language").select_option("fr")
    ready(page)
    page.locator("#discover-period").select_option("2010")
    ready(page)
    assert net["requests"][-1][1] == dict(
        type=["movie"], genre=["35"], language=["fr"], period=["2010"], page=["1"]
    )
    capture(page, "explore-desktop")
    old = page.locator("[data-catalog]").first.get_attribute("data-catalog")
    page.locator("#discover-dialog").get_by_role("button", name="More titles", exact=True).click()
    ready(page)
    assert old != page.locator("[data-catalog]").first.get_attribute("data-catalog")
    page.locator("#discover-type").select_option("tv")
    ready(page)
    page.locator(".discover-feature [data-save]").click()
    expect(page.locator(".discover-status")).to_contain_text("Added to your watchlist")
    assert any(e["mediaType"] == "tv" and e["rating"] is None for e in fixture["entries"](page))
    page.keyboard.press("Escape")
    page.reload()
    assert len(fixture["entries"](page)) == 8
    for width in (320, 360, 390, 430, 768):
        page.set_viewport_size(dict(width=width, height=844))
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"), width
        page.locator("#discover-open").click()
        ready(page)
        assert page.locator(".discover-body").evaluate("e=>e.scrollWidth<=e.clientWidth"), width
        if width == 390:
            capture(page, "for-you-mobile")
            axe(page)
            page.locator(".discover-feature .text-button").click()
            expect(page.locator(".discover-status")).to_have_text("Title details ready.")
            capture(page, "title-mobile")
            page.keyboard.press("Escape")
        page.keyboard.press("Escape")
        expect(page.locator("#discover-open")).to_be_focused()
    # A partial catalog is usable and explicitly labeled.
    page.reload()
    net["fail_genre"] = True
    page.locator("#discover-open").click()
    expect(page.locator(".discover-feature")).to_be_visible()
    expect(page.locator(".discover-status")).to_contain_text("partial")
    page.keyboard.press("Escape")
    net["fail_genre"] = False
    page.reload()
    # A slower previous media selection cannot replace a newer selection.
    net["hold_movie"] = True
    page.locator("#discover-open").click()
    expect(page.locator(".discover-empty")).to_contain_text("Finding")
    page.locator("#discover-type").select_option("tv")
    ready(page)
    from playwright.sync_api import Error as PlaywrightError

    for held in net["held"]:
        try:
            held.fulfill(
                json=dict(results=[candidate(100)], page=1, pages=1),
                headers={"Access-Control-Allow-Origin": "*"},
            )
        except PlaywrightError:
            pass  # The expected cancelled request may already be gone.
    assert all(
        key.startswith("tv:")
        for key in page.locator("[data-catalog]").evaluate_all(
            "nodes=>nodes.map(n=>n.dataset.catalog)"
        )
    )
    page.keyboard.press("Escape")
    net["hold_movie"] = False
    page.reload()
    # A cached candidate can be saved offline; opening a fresh catalog is honest about connectivity.
    page.locator("#discover-open").click()
    ready(page)
    ctx.set_offline(True)
    expect(page.locator(".discover-status")).to_contain_text("Offline")
    page.locator(".discover-feature [data-save]").click()
    expect(page.locator(".discover-status")).to_contain_text("Added to your watchlist")
    page.keyboard.press("Escape")
    page.locator("#discover-open").click()
    expect(page.locator(".discover-empty")).to_contain_text("offline")
    page.keyboard.press("Escape")
    expect(page.locator("#results")).to_be_visible()
    ctx.set_offline(False)
    page.reload()
    # Failed discovery and detail requests cannot affect stored collection bytes.
    before = fixture["read"](page, fixture["GUEST"])
    net["fail"] = True
    page.locator("#discover-open").click()
    expect(page.locator(".discover-empty")).to_contain_text("unavailable")
    assert fixture["read"](page, fixture["GUEST"]) == before
    net["fail"] = False
    page.get_by_role("button", name="Try again", exact=True).click()
    ready(page)
    net["detail_fail"] = True
    page.locator(".discover-feature .text-button").click()
    expect(page.locator(".discover-status")).to_contain_text("Full details are unavailable")
    requests_before_save = len(net["requests"])
    page.locator(".discover-projection [data-save]").click()
    expect(page.locator(".discover-status")).to_contain_text("catalog summary was saved")
    assert len(net["requests"]) == requests_before_save
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    # Empty archives get a clearly nonpersonal selection. Malformed hits stay unsaved.
    page.evaluate(
        'localStorage.setItem("aftercredits.collection.v2",JSON.stringify({version:3,entries:[]}))'
    )
    page.reload()
    page.locator("#discover-open").click()
    ready(page)
    expect(page.locator(".discover-intro .discover-eyebrow")).to_contain_text("NOT PERSONALIZED")
    page.emulate_media(reduced_motion="no-preference")
    for _ in range(4):
        page.locator("[data-discover-tab=explore]").click()
        page.locator("[data-discover-tab=you]").click()
    page.keyboard.press("Escape")
    expect(page.locator("#discover-dialog")).to_be_hidden()
    assert not errors, errors
    ctx.close()


def cloud(browser, url, s):
    s["sql"]("update aftercredits_private.journal_rollout set enabled=true where singleton")
    a, pa, network, ea = fixture["device"](browser, url, s)
    routes(a)
    b, pb, _, eb = fixture["device"](browser, url, s)
    routes(b)
    email, password, uid = s["users"][0]
    for p in (pa, pb):
        fixture["login"](p, email, password)
        fixture["signed_in"](p, uid)
        fixture["synced"](p)
        p.keyboard.press("Escape")
    pa.locator("#discover-open").click()
    ready(pa)
    # Readiness can change without any entry changing. Exercise that UI boundary
    # with the disposable empty account cache, restoring its exact bytes afterward.
    network["block_rpc"] = True
    pa.evaluate("""async()=>{
      const {accountKey,owner}=await import('./js/cloud/scope.js');
      const key=accountKey(owner);window.originalTestCache=localStorage.getItem(key);
      const c=JSON.parse(originalTestCache);c.version=1;localStorage.setItem(key,JSON.stringify(c));
      dispatchEvent(new Event('cloud-collection'));
    }""")
    expect(pa.locator(".discover-feature [data-save]")).to_be_disabled()
    pa.evaluate("""async()=>{
      const {accountKey,owner}=await import('./js/cloud/scope.js');
      localStorage.setItem(accountKey(owner),originalTestCache);delete window.originalTestCache;
      dispatchEvent(new Event('cloud-collection'));
    }""")
    expect(pa.locator(".discover-feature [data-save]")).to_be_enabled()
    network["block_rpc"] = False
    key = pa.locator(".discover-feature").get_attribute("data-catalog")
    # Same identity is saved on another device before this selection is refreshed.
    item = candidate(int(key.split(":")[1]) - 501)
    fixture["change"](
        pb,
        dict(
            title=item["metadata"]["title"],
            mediaType="movie",
            match=item,
            rating=None,
            journal={"status": "planned"},
        ),
    )
    fixture["synced"](pb)
    pa.evaluate("dispatchEvent(new Event('online'))")
    expect(pa.locator('[data-catalog="' + key + '"]').first).to_have_count(0, timeout=16000)
    pa.locator("#discover-type").select_option("tv")
    ready(pa)
    pa.locator(".discover-feature [data-save]").click()
    expect(pa.locator(".discover-status")).to_contain_text("Added to your watchlist")
    pa.keyboard.press("Escape")
    fixture["synced"](pa)
    pb.evaluate("dispatchEvent(new Event('online'))")
    pb.wait_for_function(
        "async()=>(await import('./js/collection.js')).snapshot().items.some(e=>e.mediaType==='tv'&&e.rating===null)",
        timeout=16000,
    )
    pa.wait_for_function("!!navigator.serviceWorker.controller")
    a.set_offline(True)
    pa.reload(wait_until="domcontentloaded")
    pa.locator("#discover-open").click()
    expect(pa.locator(".discover-empty")).to_contain_text("offline")
    pa.keyboard.press("Escape")
    assert len(fixture["entries"](pa)) == 2
    a.set_offline(False)
    fixture["signout"](pa)
    pa.keyboard.press("Escape")
    pa.locator("#discover-open").click()
    ready(pa)
    expect(pa.locator(".discover-intro .discover-eyebrow")).to_contain_text("NOT PERSONALIZED")
    assert pa.locator('[data-catalog="' + key + '"]').count() == 1
    pa.keyboard.press("Escape")
    other, pw, _ = s["users"][1]
    fixture["login"](pa, other, pw)
    fixture["signed_in"](pa)
    pa.keyboard.press("Escape")
    pa.locator("#discover-open").click()
    ready(pa)
    assert pa.locator('[data-catalog="' + key + '"]').count() == 1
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
        ui(browser, url, services)
        print(
            "Passed Discover ranking UI, controls, watchlist saves, offline/error states, mobile layouts and accessibility.",
            flush=True,
        )
        cloud(browser, url, services)
        print(
            "Passed synchronized exclusions, movie/series watchlist sync and account isolation.",
            flush=True,
        )
        browser.close()
