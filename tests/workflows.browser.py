"""Phase 6A.2A: local-first search, shared logging, corrections and honest status.
Only isolated browser storage and intercepted catalog responses; no production calls.
"""

import json
import os
from pathlib import Path
import runpy
import shutil
import sys
from urllib.parse import urlsplit, parse_qs
from playwright.sync_api import sync_playwright, expect

HERE = Path(__file__).parent
f = runpy.run_path(str(HERE / "cloud.browser.py"))
j = runpy.run_path(str(HERE / "journal.browser.py"))
d = runpy.run_path(str(HERE / "discover.browser.py"))
URL = sys.argv[1]
CAPTURES = Path(sys.argv[2]) if len(sys.argv) > 2 else None
KEY = "aftercredits.collection.v2"


def entries(p):
    return p.evaluate("k=>JSON.parse(localStorage.getItem(k))?.entries || []", KEY)


def choose(p, value):
    p.locator("#rating").fill(str(value))


def close(p):
    p.keyboard.press("Escape")
    try:
        expect(p.locator("dialog:modal")).to_have_count(0)
    except Exception:
        print(
            "Close failure",
            p.url,
            p.evaluate(
                '({active:document.activeElement?.id,dialogs:[...document.querySelectorAll("dialog[open]")].map(e=>e.id),query:document.querySelector("#global-query")?.value})'
            ),
            flush=True,
        )
        raise


def capture(p, name):
    p.evaluate("document.fonts.ready")
    f["capture"](p, CAPTURES, name)


def axe(p, selector):
    if os.getenv("AXE_JS"):
        if not p.evaluate("!!window.axe"):
            p.add_script_tag(path=os.environ["AXE_JS"])
        violations = p.evaluate(
            "async s=>(await axe.run(s,{runOnly:['wcag2a','wcag2aa','wcag21aa']})).violations.map(v=>[v.id,v.nodes.map(n=>n.target)])",
            selector,
        )
        assert not violations, violations


def fresh(browser, width=1280):
    ctx = browser.new_context(
        viewport=dict(width=width, height=900 if width > 900 else 844),
        reduced_motion="reduce",
        has_touch=width < 900,
    )
    ctx.route("https://**/*", lambda r: r.abort())
    d["routes"](ctx)
    calls = []

    def catalog(route):
        parsed = urlsplit(route.request.url)
        q = parse_qs(parsed.query)
        calls.append((parsed.path, q))
        if parsed.path == "/discover":
            return route.fallback()
        if q.get("q") == ["failure"]:
            return route.fulfill(
                status=503,
                json={"error": "Fixture outage"},
                headers={"Access-Control-Allow-Origin": "*"},
            )
        record = j["movie"](0, q["type"][0])
        item = {k: record[k] for k in ["tmdbId", "mediaType", "metadata"]}
        if q.get("q") == ["remake"]:
            item["tmdbId"] = 999
        if parsed.path == "/details":
            item["tmdbId"] = int(q["id"][0])
        route.fulfill(
            json={"results": [item]} if parsed.path == "/search" else {"item": item},
            headers={"Access-Control-Allow-Origin": "*"},
        )

    ctx.route("https://*.workers.dev/**", catalog)
    p = ctx.new_page()
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.goto(URL)
    expect(p.locator(".empty")).to_be_visible()
    return ctx, p, calls, errors


def search(p, text):
    p.locator("#collection-search").click()
    expect(p.locator("#global-query")).to_be_focused()
    p.locator("#global-query").fill(text)


def journey(browser, width):
    ctx, p, calls, errors = fresh(browser, width)
    assert not calls
    # Unknown ratings are visible and cannot accidentally pass validation.
    p.locator("#global-add").click()
    p.locator("#catalog-query").fill("tram")
    p.locator("#matches button").click()
    expect(p.locator("#score")).to_have_text("—")
    p.locator("#save").click()
    expect(p.locator("#form-error")).to_contain_text("Choose your personal rating")
    assert entries(p) == []
    p.locator("#increase").click()
    expect(p.locator("#form-error")).to_have_text("")
    expect(p.locator("#score")).to_have_text("5.5")
    choose(p, 8.5)
    p.locator("#log-journal summary").click()
    p.locator("#notes-input").fill("雪 🎬 <script>private thought</script>")
    p.locator("#viewed-input").fill("2024-02-29")
    capture(p, "logging-" + str(width))
    axe(p, "#editor")
    p.locator("#save").click()
    expect(p.locator("#editor")).to_be_hidden()
    first = entries(p)[0]
    assert first["rating"] == 8.5 and first["cinemaJournal"]["watchedOn"] == "2024-02-29"
    # Re-selecting an owned catalog identity edits, it cannot create a duplicate.
    p.locator("#global-add").click()
    p.locator("#catalog-query").fill("tram")
    p.locator("#matches button").click()
    expect(p.locator("#logging-existing")).to_be_visible()
    expect(p.locator("#score")).to_have_text("8.5")
    p.locator("#save").click()
    expect(p.locator("#editor")).to_be_hidden()
    assert len(entries(p)) == 1
    # Cross-media catalog search preserves exact IDs and surfaces saved status.
    search(p, "tram")
    expect(p.locator("#search-local .search-result")).to_have_count(1)
    expect(p.locator("#search-catalog .search-result")).to_have_count(2)
    expect(p.locator("#search-catalog .search-result").first).to_contain_text("Watched · 8.5/10")
    p.locator("#search-catalog .search-result").last.get_by_role(
        "button", name="Watch later", exact=True
    ).click()
    expect(p.locator("#search-catalog .search-result").last).to_contain_text("Mark as watched")
    assert len(entries(p)) == 2 and entries(p)[0]["rating"] is None
    capture(p, "search-" + str(width))
    axe(p, "#global-search")
    close(p)
    expect(p.locator("#collection-search")).to_be_focused()
    # Saved original-language titles remain searchable offline; no catalog requests.
    ctx.set_offline(True)
    count = len(calls)
    search(p, "終電")
    expect(p.locator("#search-local .search-result")).to_have_count(2)
    expect(p.locator("#global-search")).to_contain_text("Offline")
    assert len(calls) == count
    p.locator("#search-local .search-result").filter(has_text="Watchlist").get_by_role(
        "button", name="Mark as watched"
    ).click()
    expect(p.locator("#score")).to_have_text("—")
    choose(p, 7.5)
    p.locator("#save").click()
    expect(p.locator("#editor")).to_be_hidden()
    series = next(e for e in entries(p) if e["mediaType"] == "tv")
    assert series["rating"] == 7.5 and "watchedOn" not in series["cinemaJournal"]
    ctx.set_offline(False)
    # Watched -> planned requires informed consent, preserves date added and notes.
    search(p, "終電")
    p.locator("#search-local .search-result").filter(has_text="Movie").get_by_role(
        "button", name="View title"
    ).click()
    p.locator("#detail-heart").click()
    expect(p.locator("#detail-heart")).to_have_attribute("aria-pressed", "true")
    p.locator("#detail-edit").click()
    p.get_by_label("Watch later", exact=True).check()
    expect(p.locator("#status-clear-copy")).to_contain_text("favorite")
    expect(p.locator("#status-clear-copy")).to_contain_text("viewing date")
    before = json.dumps(entries(p))
    p.locator("#save").click()
    expect(p.locator("#form-error")).to_contain_text("Confirm")
    assert json.dumps(entries(p)) == before
    capture(p, "correction-" + str(width))
    axe(p, "#editor")
    p.locator("#status-consent").check()
    p.locator("#save").click()
    expect(p.locator("#editor")).to_be_hidden()
    moved = next(e for e in entries(p) if e["id"] == first["id"])
    assert (
        moved["rating"] is None
        and not moved["cinemaJournal"]["favorite"]
        and "watchedOn" not in moved["cinemaJournal"]
    )
    assert moved["cinemaJournal"]["notes"] == first["cinemaJournal"]["notes"]
    for k in ["id", "tmdbId", "mediaType", "added", "metadata"]:
        assert moved[k] == first[k]
    # Tonight uses the same deliberate logger and returns to its page.
    p.locator("#watchlist-open").click()
    p.locator("#tonight-open").click()
    p.locator("#pick-watched").click()
    expect(p.locator("#score")).to_have_text("—")
    choose(p, 10)
    p.locator("#save").click()
    expect(p.locator("#editor")).to_be_hidden()
    expect(p.locator("body")).to_have_attribute("data-page", "watchlist")
    expect(p.locator(".empty")).to_be_visible()
    # Logging from Discover stays on Discover; recommendations still exclude owned titles.
    p.locator("#discover-open").click()
    expect(p.locator(".discover-feature")).to_be_visible()
    p.locator(".discover-feature .discover-watched").click()
    expect(p.locator("#score")).to_have_text("—")
    expect(p.locator("#save")).to_be_enabled()
    choose(p, 9.5)
    p.locator("#save").click()
    expect(p.locator("#editor")).to_be_hidden()
    expect(p.locator("body")).to_have_attribute("data-page", "discover")
    assert len(entries(p)) == 3
    # Open common search from every page without changing the page or its history entry.
    for route in ["library", "watchlist", "discover", "insights", "account/preferences"]:
        p.evaluate('(r)=>location.hash="/"+r', route)
        expect(p.locator("body")).to_have_attribute("data-page", route.split("/")[0])
        before = p.url
        search(p, "終電")
        expect(p.locator("#search-local .search-result")).to_have_count(3)
        close(p)
        assert p.url == before
        expect(p.locator("#collection-search")).to_be_focused()
    # Quiet guest guidance retains its own dismissal bookkeeping.
    p.evaluate(
        "localStorage.setItem('aftercredits.vault.status.v1',JSON.stringify({changes:5,dismissedAt:0,exportedAt:null}))"
    )
    p.reload()
    p.locator("#vault-open").click()
    expect(p.locator("#vault-reminder")).to_contain_text("guest archive")
    expect(p.locator("#vault-open")).not_to_have_attribute("data-due", "")
    assert p.locator("#vault-open").evaluate("e=>getComputedStyle(e,'::after').content") in [
        "none",
        "normal",
    ]
    p.locator("#vault-dismiss").click()
    expect(p.locator("#vault-reminder")).to_be_hidden()
    p.reload()
    assert len(entries(p)) == 3
    assert not errors, errors
    ctx.close()


def races_and_layouts(browser):
    ctx, p, calls, errors = fresh(browser, 390)
    # Rapid typing causes one movie+series request, repeated term uses public cache.
    search(p, "tr")
    p.locator("#global-query").fill("tra")
    p.locator("#global-query").fill("tram")
    expect(p.locator("#search-catalog .search-result")).to_have_count(2)
    assert len([r for r in calls if r[0] == "/search"]) == 2
    p.locator("#global-query").fill("")
    p.locator("#global-query").fill("tram")
    expect(p.locator("#search-catalog .search-result")).to_have_count(2)
    assert len(calls) == 2
    # Remakes use their catalog ID; same display titles do not conflate identities.
    p.locator("#global-query").fill("remake")
    expect(p.locator('#search-catalog [data-search-identity="movie:999"]')).to_be_visible()
    p.locator("#global-query").fill("failure")
    expect(p.locator("#global-search")).to_contain_text("Catalog search is unavailable")
    expect(p.get_by_role("button", name="Retry", exact=True)).to_be_visible()
    close(p)
    # Stale responses never reopen or populate a dismissed panel.
    p.evaluate(
        "window.originalFetch=fetch;window.fetch=async(...args)=>{if(String(args[0]).includes('/search?')){window.slowStarted=true;await new Promise(r=>setTimeout(r,600))}return originalFetch(...args)}"
    )
    search(p, "slow")
    p.wait_for_function("window.slowStarted")
    close(p)
    search(p, "x")
    p.wait_for_timeout(800)
    expect(p.locator("#search-catalog .search-result")).to_have_count(0)
    close(p)
    p.evaluate("window.fetch=window.originalFetch")
    for width, height in [(320, 568), (360, 640), (390, 385), (430, 844), (768, 1024), (844, 390)]:
        p.set_viewport_size(dict(width=width, height=height))
        p.locator("#global-add").click()
        p.locator("#manual-mode").click()
        p.locator("#title").fill("A title with a long personal name · 朝の雨")
        p.locator("#log-journal summary").click()
        p.locator("#notes-input").fill("A thought to keep.")
        p.locator("#notes-input").focus()
        expect(p.locator("#save")).to_be_in_viewport(ratio=1)
        assert not p.evaluate("document.documentElement.scrollWidth>innerWidth")
        axe(p, "#editor")
        close(p)
        search(p, "tram")
        expect(p.locator("#search-catalog .search-result")).to_have_count(2)
        assert p.locator("#global-search").evaluate("e=>e.scrollWidth<=e.clientWidth")
        axe(p, "#global-search")
        close(p)
    # Concurrent title edits cannot be overwritten by an older logging form.
    record = j["movie"](0)
    p.evaluate(
        'e=>localStorage.setItem("aftercredits.collection.v2",JSON.stringify({version:2,entries:[e]}))',
        record,
    )
    p.reload()
    p.locator("#results [data-action=edit]").first.click()
    other = ctx.new_page()
    other.goto(URL)
    f["change"](other, dict(id=record["id"], rating=4.5))
    p.locator("#title").fill("An outdated edit")
    p.locator("#save").click()
    expect(p.locator("#form-error")).to_contain_text("changed while")
    assert entries(p)[0]["rating"] == 4.5
    close(p)
    search(p, "tram")
    expect(p.locator("#search-local .search-result")).to_have_count(1)
    f["change"](other, dict(id=record["id"], rating=None, journal=dict(status="planned")))
    expect(p.locator("#search-local").get_by_role("button", name="Mark as watched")).to_be_visible()
    f["change"](other, dict(id=record["id"], rating=9.5, journal=dict(status="watched")))
    expect(p.locator("#search-local").get_by_role("button", name="Mark as watched")).to_have_count(
        0
    )
    expect(p.locator("#search-local")).to_contain_text("9.5/10")
    p.locator("#global-query").fill("remake")
    remake = p.locator('#search-catalog [data-search-identity="movie:999"]')
    remake.get_by_role("button", name="Watched", exact=True).click()
    expect(p.locator("#score")).to_have_text("—")
    choose(p, 6.5)
    expect(p.locator("#save")).to_be_enabled()
    p.locator("#save").click()
    expect(p.locator("#editor")).to_be_hidden()
    assert any(e["tmdbId"] == 999 and e["rating"] == 6.5 for e in entries(p))
    assert not errors, errors
    ctx.close()


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    for width in [1280, 390]:
        journey(browser, width)
        print("Passed logging/search/corrections", width, flush=True)
    races_and_layouts(browser)
    print("Passed debounce/cache/failures/interruption/stale edits/mobile/axe", flush=True)
    browser.close()
