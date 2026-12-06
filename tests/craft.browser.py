"""One isolated desktop/mobile walkthrough for Phase 6A.3's presentation changes.
Catalog/artwork are intercepted. No production accounts or services are contacted.
"""

import json
import os
from pathlib import Path
import runpy
import shutil
from urllib.parse import parse_qs, urlsplit
from playwright.sync_api import sync_playwright, expect

HERE = Path(__file__).resolve().parent
f = runpy.run_path(str(HERE / "cloud.browser.py"))
j = runpy.run_path(str(HERE / "journal.browser.py"))
d = runpy.run_path(str(HERE / "discover.browser.py"))
OUT = HERE.parent / "docs/phase-6a-3/captures"
KEY = f["GUEST"]


def archive(count=24):
    rows = []
    for i in range(count):
        e = j["movie"](i, "tv" if i % 3 == 2 else "movie")
        e.update(
            rating=7 + (i % 7) / 2,
            cinemaJournal=dict(
                version=1,
                status="watched",
                favorite=i % 4 == 0,
                watchedOn=f"2024-{i % 12 + 1:02}-15",
                notes="A quiet story that stayed with me.\nI loved the final scene.",
            ),
        )
        if i % 4 == 1:
            e.update(
                rating=None,
                cinemaJournal=dict(
                    version=2 if e["mediaType"] == "tv" else 1,
                    status="watching" if e["mediaType"] == "tv" else "planned",
                ),
            )
        if i % 4 == 3:
            e.update(rating=None, cinemaJournal=dict(version=1, status="planned"))
        if i == 4:
            e["title"] = (
                "The extraordinary adventures of a very ordinary projectionist on the last morning of spring"
            )
        if i == 8:
            e["metadata"]["posterPath"] = None
        e["metadata"]["runtime"] = 95 + i
        rows.append(e)
    return rows


def route(p, name):
    p.evaluate('(r)=>location.hash="/"+r', name)
    expect(p.locator("body")).to_have_attribute("data-page", name.split("/")[0])
    expect(p.locator("h1:visible")).to_have_count(1)
    expect(
        p.locator("#account-heading" if name.startswith("account/") else "h1:visible")
    ).to_be_focused()


def close(p):
    p.keyboard.press("Escape")
    expect(p.locator("dialog:modal")).to_have_count(0)


def fit(p):
    assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")


def capture(p, name):
    expect(p.locator("#toast")).not_to_have_class("visible")
    p.evaluate("document.fonts.ready")
    p.evaluate(
        "async()=>Promise.all([...document.images].filter(i=>i.getBoundingClientRect().top<innerHeight&&i.getBoundingClientRect().bottom>0).map(i=>i.decode().catch(()=>{})))"
    )
    f["capture"](p, OUT, name)
    fit(p)


def accessibility(p):
    p.evaluate(
        "async()=>Promise.all(document.getAnimations().filter(a=>a.effect?.getTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{})))"
    )
    script = os.getenv("AXE_JS")
    if not script:
        return
    if not p.evaluate("!!window.axe"):
        p.add_script_tag(path=script)
    issues = p.evaluate(
        "async()=> (await axe.run(document,{runOnly:['wcag2a','wcag2aa','wcag21aa']})).violations.map(v=>[v.id,v.nodes.map(n=>[n.target,n.failureSummary])])"
    )
    assert not issues, issues


def journey(browser, url, mobile):
    name = "mobile" if mobile else "desktop"
    ctx = browser.new_context(
        viewport=dict(width=390 if mobile else 1440, height=844 if mobile else 960),
        reduced_motion="reduce" if mobile else "no-preference",
        has_touch=mobile,
    )
    ctx.route("https://**/*", lambda r: r.abort())
    state = d["routes"](ctx)

    def search(r):
        q = parse_qs(urlsplit(r.request.url).query)
        r.fulfill(json={"results": [d["candidate"](180, q["type"][0])]})

    ctx.route("https://*.workers.dev/search?*", search)
    p = ctx.new_page()
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.set_default_timeout(9000)
    p.goto(url)
    expect(p.locator(".empty")).to_be_visible()
    fit(p)
    assert not state["requests"]
    rows = archive()
    raw = json.dumps(dict(version=4, entries=rows), ensure_ascii=False)
    p.evaluate("([k,v])=>localStorage.setItem(k,v)", [KEY, raw])
    p.reload()
    expect(p.locator(".library-card")).to_have_count(8)
    if mobile:
        assert p.locator(".library-card").first.bounding_box()["y"] < 430
    for control in p.locator(".primary-navigation a").all():
        assert control.bounding_box()["height"] >= 44
    capture(p, "library-" + name)
    accessibility(p)
    # Poster details and each layout use the same stable entries; actions stay keyboard accessible.
    poster = p.locator(".library-open").first
    poster.focus()
    p.keyboard.press("Enter")
    expect(p.locator("#detail-title")).not_to_be_empty()
    close(p)
    expect(poster).to_be_focused()
    for layout in ["compact", "screening", "gallery"]:
        p.locator("[data-layout=" + layout + "]").click()
        expect(p.locator("body")).to_have_attribute("data-browse", layout)
        fit(p)
    p.locator("#filter-open").click()
    expect(p.locator("#discovery-filters")).to_be_visible()
    close(p)
    expect(p.locator("#filter-open")).to_be_focused()
    p.locator("#query").fill("no-such-title")
    expect(p.locator(".no-match")).to_be_visible()
    p.locator("#query").fill("")
    expect(p.locator(".library-card")).to_have_count(8)
    # Favorite action moved from the artwork into the caption action row, without changing semantics.
    heart = p.locator(".library-foot .card-heart").first
    prior = heart.get_attribute("aria-pressed")
    heart.click()
    expect(p.locator(".library-foot .card-heart").first).to_have_attribute(
        "aria-pressed", str(prior != "true").lower()
    )
    p.locator(".library-foot .card-heart").first.click()
    route(p, "watchlist")
    # A favorite write finishing after navigation must not show an error or steal heading focus.
    expect(p.locator("#toast")).to_have_text(
        "Added to Hall of Fame." if prior == "true" else "Removed from Hall of Fame."
    )
    expect(p.locator("h1:visible")).to_be_focused()
    p.locator("[data-section=tv]").click()
    expect(p.locator("#watchlist-states")).to_be_visible()
    expect(p.locator("[data-viewing=watching] .viewing-marker").first).to_have_text("Watching")
    fit(p)
    if mobile:
        capture(p, "watchlist-mobile")
    p.locator("[data-watch-state=watching]").click()
    assert p.locator(".library-card").count() == 2
    p.locator("[data-watch-state=all]").click()
    p.locator("#tonight-open").click()
    expect(p.locator("#tonight")).to_be_visible()
    close(p)
    expect(p.locator("#tonight-open")).to_be_focused()
    route(p, "discover")
    expect(p.locator(".discover-feature")).to_be_visible()
    fit(p)
    if not mobile:
        capture(p, "discover-desktop")
    accessibility(p)
    link = p.locator(".discover-feature [data-preview]")
    link.focus()
    p.keyboard.press("Enter")
    expect(p.locator("#discover-preview")).to_be_visible()
    close(p)
    expect(p.locator(".discover-feature [data-preview]")).to_be_focused()
    p.locator(".discover-feature [data-reject-pick]").click()
    expect(p.locator(".discover-feedback")).to_contain_text("Hidden")
    p.locator(".discover-feedback").get_by_role("button", name="Undo", exact=True).click()
    expect(p.locator(".discover-feedback")).to_contain_text("restored")
    # Shared catalog logger still requires deliberate rating and keeps the calling page.
    p.locator(".discover-feature .discover-watched").click()
    expect(p.locator("#editor")).to_be_visible()
    expect(p.locator("#score")).to_have_text("—")
    p.locator("#rating").focus()
    p.keyboard.press("ArrowRight")
    expect(p.locator("#score")).to_have_text("5.5")
    p.locator("#log-journal summary").click()
    p.locator("#notes-input").fill("Fixture journal from Discover.")
    p.locator("#save").click()
    expect(p.locator("#editor")).to_be_hidden()
    expect(p.locator("body")).to_have_attribute("data-page", "discover")
    # Global search remains local-first from this page and restores its initiating control.
    p.locator("#collection-search").click()
    expect(p.locator("#global-query")).to_be_focused()
    p.locator("#global-query").fill("終電")
    expect(p.locator("#search-local .search-result").first).to_be_visible()
    close(p)
    expect(p.locator("#collection-search")).to_be_focused()
    route(p, "insights")
    expect(p.locator(".taste-map")).to_be_visible()
    fit(p)
    accessibility(p)
    if mobile:
        capture(p, "insights-mobile")
    p.locator("[data-insight-tab=viewing]").click()
    expect(p.locator(".rating-histogram")).to_be_visible()
    fit(p)
    p.locator("[data-insight-tab=wrapped]").click()
    expect(p.locator("#wrapped-dialog")).to_be_visible()
    p.keyboard.press("ArrowRight")
    close(p)
    expect(p.locator("[data-insight-tab=wrapped]")).to_be_focused()
    route(p, "account")
    expect(p.locator("#account-body")).to_be_visible()
    fit(p)
    accessibility(p)
    p.locator("#center-nav [data-center=preferences]").click()
    expect(p.get_by_role("combobox", name="Collection layout", exact=True)).to_be_visible()
    if not mobile:
        capture(p, "account-desktop")
    route(p, "account/data")
    expect(p.locator("#vault-json")).to_be_visible()
    with p.expect_download() as dl:
        p.locator("#vault-json").click()
    backup = json.loads(Path(dl.value.path()).read_text())
    assert "entries" in json.dumps(backup)
    # Narrow screen + short viewport: one scrollable logger, reachable Cancel/Save and exact half-points.
    route(p, "library")
    ctx.set_offline(True)
    if mobile:
        p.set_viewport_size(dict(width=360, height=430))
    p.locator("#global-add").click()
    p.locator("#manual-mode").click()
    p.locator("#title").fill("A fixture saved offline")
    expect(p.locator("#score")).to_have_text("—")
    p.locator("#rating").focus()
    p.keyboard.press("ArrowRight")
    expect(p.locator("#score")).to_have_text("5.5")
    assert (
        p.locator("#save").bounding_box()["y"] + p.locator("#save").bounding_box()["height"]
        <= p.viewport_size["height"]
    )
    p.locator("#log-journal summary").click()
    p.locator("#notes-input").fill("Offline notes, unchanged by presentation.")
    fit(p)
    accessibility(p)
    if mobile:
        p.set_viewport_size(dict(width=390, height=844))
        p.locator("#log-journal summary").click()
        capture(p, "logger-mobile")
    p.locator("#save").click()
    expect(p.locator("#editor")).to_be_hidden()
    offline = next(e for e in f["entries"](p) if e["title"] == "A fixture saved offline")
    assert offline["rating"] == 5.5 and offline["cinemaJournal"]["notes"].startswith(
        "Offline notes"
    )
    # Guest editing is offline; automatic shell installation is account-only.
    ctx.set_offline(False)
    p.reload()
    expect(p.locator(".library-card").first).to_be_visible()
    assert any(e["id"] == offline["id"] for e in f["entries"](p))
    # A bounded large archive, long titles, missing artwork and narrow navigation still fit.
    if mobile:
        p.set_viewport_size(dict(width=430, height=844))
        p.evaluate(
            "([k,e])=>localStorage.setItem(k,JSON.stringify({version:4,entries:e}))",
            [KEY, archive(300)],
        )
        p.reload()
        expect(p.locator(".library-card")).to_have_count(24)
        expect(p.locator("#browse-pages")).to_be_visible()
        fit(p)
        p.set_viewport_size(dict(width=360, height=740))
        route(p, "account/security")
        fit(p)
        nav = p.locator("#center-nav")
        assert nav.evaluate("(n)=>n.scrollWidth<=n.clientWidth")
    assert not errors, errors
    ctx.close()


if __name__ == "__main__":
    with (
        f["site"](
            journal=True, lifecycle=True, catalog="https://catalog.fixture.workers.dev"
        ) as url,
        sync_playwright() as pw,
    ):
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
        journey(browser, url, False)
        journey(browser, url, True)
        browser.close()
    print(
        "PASS five-page desktop/mobile walkthrough: layouts, status, shared logger, search, details, filters, feedback, Insights/Wrapped, account/backup, offline save and responsive bounds"
    )
