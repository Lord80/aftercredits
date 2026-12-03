"""Phase 6A.1 pages, lifecycle, history, focus and isolated before/after captures."""

import json
import os
from pathlib import Path
import runpy
import shutil
import sys
from playwright.sync_api import expect, sync_playwright

HERE = Path(__file__).parent
f = runpy.run_path(str(HERE / "cloud.browser.py"))
j = runpy.run_path(str(HERE / "journal.browser.py"))
d = runpy.run_path(str(HERE / "discover.browser.py"))
URL = sys.argv[1]
CAPTURES = Path(sys.argv[2]) if len(sys.argv) > 2 else None
BASELINE = "--baseline" in sys.argv
KEY = "aftercredits.collection.v2"


def rows(count=16):
    records = []
    for i in range(count):
        e = j["movie"](i, "tv" if i % 5 == 0 else "movie")
        e["rating"] = 7 + (i % 7) / 2
        e["cinemaJournal"] = dict(
            version=1, status="watched", favorite=i % 4 == 0, watchedOn=f"2024-{i % 12 + 1:02}-15"
        )
        if i % 4 == 3:
            e.update(rating=None, cinemaJournal=dict(version=1, status="planned"))
        records.append(e)
    return records


def capture(p, name):
    p.evaluate("document.fonts.ready")
    p.evaluate(
        'async()=>{await Promise.all([...document.images].filter(i=>i.checkVisibility() && i.getBoundingClientRect().top<innerHeight && i.getBoundingClientRect().bottom>0).map(i=>{i.loading="eager";return Promise.race([i.decode().catch(()=>{}),new Promise(r=>setTimeout(r,5000))])}))}'
    )
    f["capture"](p, CAPTURES, name)


def page_route(p, path):
    p.evaluate("(path)=>location.hash=path", "/" + path)
    expect(p.locator("body")).to_have_attribute("data-page", path.split("/")[0])
    heading = (
        "#account-heading"
        if path.startswith("account/")
        else {
            "library": "#library-heading",
            "watchlist": "#library-heading",
            "discover": "#discover-heading",
            "insights": "#insights-heading",
            "account": "#account-page-title",
        }[path.split("/")[0]]
    )
    expect(p.locator(heading)).to_be_focused()
    expect(p.locator("h1:visible")).to_have_count(1)


def audit(browser, width):
    ctx = browser.new_context(
        viewport=dict(width=width, height=960 if width > 900 else 844),
        reduced_motion="reduce",
        has_touch=width < 900,
    )
    ctx.route("https://**/*", lambda r: r.abort())
    j["routes"](ctx)
    network = d["routes"](ctx)
    p = ctx.new_page()
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.goto(URL)
    expect(p.locator(".empty")).to_be_visible()
    if not BASELINE:
        assert not p.evaluate(
            r"performance.getEntriesByType('resource').some(r=>/\/(insights|discover)\//.test(r.name))"
        )
        expect(p.locator("body")).to_have_attribute("data-browse", "gallery")
    raw = json.dumps(dict(version=3, entries=rows()), ensure_ascii=False)
    p.evaluate("([k,v])=>localStorage.setItem(k,v)", [KEY, raw])
    p.reload()
    suffix = "desktop" if width > 900 else "mobile"
    for route in ["library", "watchlist", "discover", "insights", "account"]:
        if BASELINE:
            if route == "watchlist":
                p.locator("[data-shelf=planned]").click()
            elif route in ["discover", "insights", "account"]:
                p.locator("#" + route + "-open").click()
        else:
            page_route(p, route)
        if route == "discover":
            expect(p.locator(".discover-feature")).to_be_visible()
        if route == "insights":
            expect(p.locator(".taste-map")).to_be_visible()
        if route == "account":
            expect(p.locator("#account-body")).to_be_visible()
        p.evaluate("scrollTo(0,0)")
        capture(p, route + "-" + suffix)
        assert not p.evaluate("document.documentElement.scrollWidth>innerWidth"), (route, width)
        if not BASELINE:
            expect(p.locator("h1:visible")).to_be_focused()
            assert p.locator("dialog:modal").count() == 0
            if os.getenv("AXE_JS"):
                if not p.evaluate("!!window.axe"):
                    p.add_script_tag(path=os.environ["AXE_JS"])
                issues = p.evaluate(
                    "async()=>(await axe.run(document,{runOnly:['wcag2a','wcag2aa','wcag21aa']})).violations.map(v=>[v.id,v.nodes.map(n=>n.target)])"
                )
                assert not issues, (route, width, issues)
        elif route in ["discover", "insights", "account"]:
            p.keyboard.press("Escape")
    assert p.evaluate("k=>localStorage.getItem(k)", KEY) == raw
    if BASELINE:
        ctx.close()
        return
    page_route(p, "account/overview")
    expect(p.locator("#center-name")).to_have_text("Guest journal")
    capture(p, "account-overview-" + suffix)
    # Route address survives refresh and browser navigation, while state has one owner.
    for route in [
        "library/favorites",
        "watchlist",
        "discover/explore",
        "insights/viewing",
        "account/data",
    ]:
        page_route(p, route)
        p.reload()
        expect(p.locator("body")).to_have_attribute("data-page", route.split("/")[0])
        expect(p.locator("h1:visible")).to_have_count(1)
    expect(p.locator("#vault-json")).to_be_visible()
    p.locator("[data-center=preferences]").click()
    expect(p).to_have_url(URL + "#/account/preferences")
    p.go_back()
    expect(p.locator("#vault-json")).to_be_visible()
    p.go_forward()
    expect(p.get_by_role("combobox", name="Collection layout", exact=True)).to_be_visible()
    page_route(p, "library")
    p.evaluate("scrollTo(0,500)")
    y = p.evaluate("scrollY")
    # Click the visible sticky control without Playwright's automatic scroll-into-view.
    box = p.locator("#insights-open").bounding_box()
    p.mouse.click(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    expect(p.locator("#insights-heading")).to_be_focused()
    p.go_back()
    expect(p.locator("#library-heading")).to_be_focused()
    p.wait_for_function("(y)=>Math.abs(scrollY-y)<2", arg=y)
    page_route(p, "insights/viewing")
    p.locator("[data-insight-tab=wrapped]").click()
    expect(p.locator("#wrapped-dialog")).to_be_visible()
    p.keyboard.press("ArrowRight")
    p.keyboard.press("Escape")
    expect(p.locator("#wrapped-dialog")).to_be_hidden()
    expect(p.locator("[data-insight-tab=wrapped]")).to_be_focused()
    expect(p.locator("[data-insight-tab=viewing]")).to_have_attribute("aria-pressed", "true")
    page_route(p, "discover")
    expect(p.locator(".discover-feature")).to_be_visible()
    p.locator(".discover-feature [data-preview]").click()
    expect(p.locator("#discover-preview")).to_be_visible()
    p.keyboard.press("Escape")
    expect(p.locator("#discover-preview")).to_be_hidden()
    expect(p.locator(".discover-feature [data-preview]")).to_be_focused()
    p.locator("#collection-search").click()
    expect(p.locator("#global-query")).to_be_focused()
    expect(p.locator("body")).to_have_attribute("data-page", "discover")
    p.keyboard.press("Escape")
    expect(p.locator("#collection-search")).to_be_focused()
    p.locator("#global-add").click()
    expect(p.locator("#editor")).to_be_visible()
    p.keyboard.press("Escape")
    expect(p.locator("#global-add")).to_be_focused()
    p.evaluate("location.hash='/unknown'")
    expect(p).to_have_url(URL + "#/library")
    # A skip link focuses the existing page, not a route alias.
    page_route(p, "account/security")
    p.locator(".skip").focus()
    p.keyboard.press("Enter")
    expect(p.locator("#main-content")).to_be_focused()
    expect(p).to_have_url(URL + "#/account/security")
    for _ in range(5):
        p.evaluate(
            "location.hash='/discover';queueMicrotask(()=>location.hash='/insights');setTimeout(()=>location.hash='/watchlist',0)"
        )
        expect(p.locator("body")).to_have_attribute("data-page", "watchlist")
    p.wait_for_timeout(300)
    expect(p.locator(".route-view:visible")).to_have_count(1)
    # All pages fit narrow phones, tablets and landscape without changing collection bytes.
    for size in [(320, 568), (360, 640), (430, 844), (768, 1024), (844, 390)]:
        p.set_viewport_size(dict(width=size[0], height=size[1]))
        for path in ["library", "watchlist", "discover", "insights", "account/preferences"]:
            page_route(p, path)
            assert not p.evaluate("document.documentElement.scrollWidth>innerWidth"), (size, path)
    assert not errors, errors
    assert p.evaluate("k=>localStorage.getItem(k)", KEY) == raw
    if width > 900:
        p.evaluate(
            "e=>localStorage.setItem('aftercredits.collection.v2',JSON.stringify({version:3,entries:e}))",
            rows(1000),
        )
        p.goto(URL + "#/library")
        p.reload()
        expect(p.locator(".library-card")).to_have_count(24)
        p.locator("#browse-page").select_option(index=2)
        first = p.locator("[data-film]").first.get_attribute("data-film")
        p.locator("#insights-open").click()
        expect(p.locator(".taste-map")).to_be_visible()
        p.locator("#library-open").click()
        expect(p.locator("#browse-page")).to_have_value("2")
        assert p.locator("[data-film]").first.get_attribute("data-film") == first
        # A late first-load response cannot resurrect a page left behind.
        held = []
        p.route("**/css/discover.css", lambda route: held.append(route))
        p.reload()
        p.locator("#discover-open").click()
        expect(p.locator("#page-loading")).to_be_visible()
        p.locator("#watchlist-open").click()
        for route in held:
            route.continue_()
        p.wait_for_timeout(150)
        expect(p.locator("body")).to_have_attribute("data-page", "watchlist")
        expect(p.locator(".route-view:visible")).to_have_count(1)
        assert not errors, errors
    # The common actions cannot interrupt an authentication transaction.
    pending = []

    def token(route):
        if route.request.method == "OPTIONS":
            route.fulfill(
                status=204,
                headers={
                    "Access-Control-Allow-Origin": "*",
                    "Access-Control-Allow-Headers": "*",
                    "Access-Control-Allow-Methods": "POST,OPTIONS",
                },
            )
        else:
            pending.append(route)

    ctx.route("https://*.supabase.co/auth/v1/token**", token)
    page_route(p, "account")
    p.get_by_label("Email", exact=True).fill("route-guard@example.invalid")
    p.get_by_label("Password", exact=True).fill("fixture-password")
    p.get_by_role("button", name="Sign in", exact=True).click()
    expect(p.locator("#account-body")).to_have_attribute("aria-busy", "true")
    for control in ["#global-add", "#collection-search", "#library-open"]:
        p.locator(control).click()
        expect(p.locator("#editor")).to_be_hidden()
        expect(p).to_have_url(URL + "#/account")
    for _ in range(30):
        if pending:
            break
        p.wait_for_timeout(100)
    assert pending
    for request in pending:
        request.fulfill(
            status=400,
            json={"error": "invalid_grant", "error_description": "Fixture rejection"},
            headers={"Access-Control-Allow-Origin": "*"},
        )
    expect(p.locator("#account-body")).not_to_have_attribute("aria-busy", "true")
    assert not errors, errors
    ctx.close()


with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path=shutil.which("chromium"))
    for width in [1440, 390]:
        audit(b, width)
    b.close()
print(
    "Passed page navigation, direct URLs, refresh, history, focus, interruption, no writes, and desktop/mobile capture review."
    if not BASELINE
    else "Captured unmodified Phase 6A before views with the same isolated fixtures."
)
