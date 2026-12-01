"""Phase 5B flow regressions and comparable captures on isolated local archives."""

import json
import os
from pathlib import Path
import runpy
import shutil
import sys
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parent
f = runpy.run_path(str(ROOT / "cloud.browser.py"))
j = runpy.run_path(str(ROOT / "journal.browser.py"))
d = runpy.run_path(str(ROOT / "discover.browser.py"))
URL = sys.argv[1]
CAPTURES = Path(sys.argv[2]) if len(sys.argv) > 2 else None
BASELINE = "--baseline" in sys.argv
KEY = "aftercredits.collection.v2"


def capture(page, name):
    page.evaluate("document.fonts.ready")
    page.evaluate(
        "async()=>{await Promise.all([...document.images].filter(i=>i.checkVisibility()).map(i=>i.decode().catch(()=>{})))}"
    )
    f["capture"](page, CAPTURES, name)


def axe(page, selector):
    if os.getenv("AXE_JS"):
        if not page.evaluate("!!window.axe"):
            page.add_script_tag(path=os.environ["AXE_JS"])
        problems = page.evaluate(
            "async s=>(await axe.run(s,{runOnly:['wcag2a','wcag2aa','wcag21aa']})).violations.map(v=>[v.id,v.nodes.map(n=>n.target)])",
            selector,
        )
        assert not problems, problems


def fresh(browser, mobile=False):
    ctx = browser.new_context(
        viewport=dict(width=390 if mobile else 1440, height=844 if mobile else 960),
        has_touch=mobile,
        is_mobile=mobile,
        reduced_motion="reduce",
    )
    ctx.route("https://**/*", lambda r: r.abort())
    j["routes"](ctx)
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(URL)
    expect(page.locator(".empty")).to_be_visible()
    records = [j["movie"](i) for i in range(5)]
    records[0]["cinemaJournal"] = dict(
        version=1,
        status="watched",
        favorite=True,
        notes="A quiet final scene.\n雪 <em>is plain text</em>.",
        watchedOn="2024-05-18",
    )
    raw = json.dumps(dict(version=3, entries=records), ensure_ascii=False)
    page.evaluate("([k,v])=>localStorage.setItem(k,v)", [KEY, raw])
    page.reload()
    expect(page.locator("#total")).to_have_text("05")
    return ctx, page, records, raw, errors


def journeys(browser, mobile):
    ctx, page, records, raw, errors = fresh(browser, mobile)
    label = "mobile" if mobile else "desktop"
    page.locator("[data-layout=gallery]").click()
    page.locator("[data-film=movie-0] .open-card").click()
    capture(page, "detail-" + label)
    page.locator("#edit-journal").click()
    if not BASELINE:
        expect(page.locator("#leaf-notes")).to_be_hidden()
        expect(page.locator("#viewed-date")).to_be_hidden()
        expect(page.locator("#detail-edit")).to_be_hidden()
        expect(page.locator("#journal-save")).to_be_in_viewport(ratio=1)
        expect(page.locator("#notes-input")).to_be_in_viewport(ratio=1)
        if mobile:
            save = page.locator("#journal-save").bounding_box()
            assert save["y"] + save["height"] <= page.viewport_size["height"] - 16
    capture(page, "journal-" + label)
    axe(page, "#detail-dialog")
    page.locator("#notes-input").fill("Cancelled changes")
    page.locator("#journal-cancel").click()
    expect(page.locator("#edit-journal")).to_be_focused()
    expect(page.locator("#leaf-notes")).to_have_text(records[0]["cinemaJournal"]["notes"])
    assert page.evaluate("k=>localStorage.getItem(k)", KEY) == raw
    if BASELINE:
        page.keyboard.press("Escape")
    else:
        expect(page.locator("#detail-edit")).to_be_visible()
        page.locator("#detail-edit").click()
        expect(page.locator("#detail-dialog")).to_be_hidden()
        expect(page.locator("#editor")).to_be_visible()
        assert page.locator("dialog:modal").count() == 1
        expect(page.locator("#title")).to_be_focused()
        page.locator("#increase").click()
        page.locator("#save").click()
        expect(page.locator("#editor")).to_be_hidden()
        expect(page.locator("[data-film=movie-0] .open-card")).to_be_focused()
        saved = page.evaluate("k=>JSON.parse(localStorage.getItem(k)).entries", KEY)
        actual = next(e for e in saved if e["id"] == "movie-0")
        assert actual == dict(records[0], rating=9), actual
    page.locator("#filter-open").click()
    if not BASELINE:
        expect(page.locator("#filter-more")).not_to_have_attribute("open", "")
        expect(page.locator("[name=addedFrom]")).to_be_hidden()
    capture(page, "filters-" + label)
    axe(page, "#discovery-filters")
    if not BASELINE:
        page.locator("#filter-more summary").click()
    page.locator("[name=source]").select_option("catalog")
    page.locator("[name=addedFrom]").fill("2024-01-01")
    page.locator("#discovery-form [type=submit]").click()
    expect(page.locator("#filter-open")).to_be_focused()
    page.locator("#filter-open").click()
    if not BASELINE:
        expect(page.locator("#filter-more")).to_have_attribute("open", "")
    expect(page.locator("[name=source]")).to_have_value("catalog")
    page.locator("#reset-draft").click()
    page.locator("#discovery-form [type=submit]").click()
    expect(page.locator("#active-filters")).to_be_hidden()
    page.locator("[data-shelf=planned]").click()
    page.locator(".dock-add").click()
    expect(page.get_by_label("Watch later", exact=True)).to_be_checked()
    page.locator("#catalog-query").fill("tram")
    expect(page.locator("#matches button")).to_have_count(1)
    if not BASELINE:
        expect(page.locator("#catalog-status")).to_have_text("Choose the matching title.")
        expect(page.locator("#save")).to_have_text("Save to watchlist")
    capture(page, "picker-" + label)
    page.locator("#editor .close-button").click()
    page.locator(".dock-add").click()
    page.locator("#manual-mode").click()
    page.locator("#title").fill("A future screening")
    page.locator("#save").click()
    expect(page.locator("#editor")).to_be_hidden()
    if not BASELINE:
        expect(page.locator("#toast")).to_have_text("Saved to your watchlist.")
    saved = page.evaluate("k=>JSON.parse(localStorage.getItem(k)).entries", KEY)
    assert (
        len(saved) == 6
        and saved[0]["rating"] is None
        and saved[0]["cinemaJournal"]["status"] == "planned"
    )
    page.locator(".open-card").first.click()
    if not BASELINE:
        expect(page.locator("#detail-edit")).to_have_text("Edit title")
    page.keyboard.press("Escape")
    # A failed validation leaves both the form and the original archive usable.
    page.locator(".dock-add").click()
    page.locator("#manual-mode").click()
    page.locator("#title").fill("A future screening")
    page.locator("#save").click()
    expect(page.locator("#form-error")).to_contain_text("already")
    if not BASELINE:
        expect(page.locator("#movie-form")).not_to_have_attribute("aria-busy", "true")
        expect(page.locator("#save")).to_be_enabled()
        expect(page.locator("#title")).to_be_focused()
    assert page.evaluate("k=>JSON.parse(localStorage.getItem(k)).entries", KEY) == saved
    page.keyboard.press("Escape")
    if not BASELINE:
        page.locator(".open-card").first.click()
        page.locator("#mark-watched").click()
        expect(page.locator("#detail-edit")).to_be_hidden()
        page.locator("#journal-rating").select_option("7.5")
        page.locator("#journal-save").click()
        expect(page.locator("#detail-edit")).to_have_text("Edit title & rating")
        expect(page.locator("#detail-edit")).to_be_visible()
        actual = page.evaluate("k=>JSON.parse(localStorage.getItem(k)).entries", KEY)[0]
        assert actual["id"] == saved[0]["id"] and actual["added"] == saved[0]["added"]
        assert actual["rating"] == 7.5 and not actual["cinemaJournal"].get("watchedOn")
        page.keyboard.press("Escape")
        expect(page.locator(".empty")).to_be_visible()
        page.locator("[data-shelf=watched]").click()
    if mobile and not BASELINE:
        for width, height in [
            (320, 568),
            (360, 640),
            (390, 385),
            (430, 844),
            (768, 1024),
            (844, 390),
        ]:
            page.set_viewport_size(dict(width=width, height=height))
            page.locator("#filter-open").click()
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
            assert page.locator("#discovery-filters").evaluate("e=>e.scrollWidth<=e.clientWidth")
            for selector in ["[name=yearFrom]", "#filter-decade"]:
                assert page.locator(selector).evaluate("e=>getComputedStyle(e).fontSize") == "16px"
                assert page.locator(selector).bounding_box()["height"] >= 44
            page.locator("#filter-more summary").click()
            page.locator("[name=source]").select_option("manual")
            page.locator("#discovery-form [type=submit]").click()
            page.locator("#active-filters .clear-filters").click()
        page.set_viewport_size(dict(width=390, height=844))
        page.locator("#insights-open").click()
        for sel in ["#insight-period", "#insight-media"]:
            assert page.locator(sel).bounding_box()["height"] >= 44
            assert page.locator(sel).evaluate("e=>getComputedStyle(e).fontSize") == "16px"
        axe(page, "#insights-dialog")
        page.keyboard.press("Escape")
        d["routes"](ctx)
        page.locator("#discover-open").click()
        expect(page.locator(".discover-feature")).to_be_visible()
        assert page.locator("#discover-type").bounding_box()["height"] >= 44
        assert page.locator("#discover-type").evaluate("e=>getComputedStyle(e).fontSize") == "16px"
        axe(page, "#discover-dialog")
        page.keyboard.press("Escape")
    assert not errors, errors
    ctx.close()


def waiting_save(browser):
    ctx, page, records, raw, errors = fresh(browser)
    owner = ctx.new_page()
    owner.goto(URL)
    owner.evaluate(
        "k=>{navigator.locks.request(k,async()=>{window.held=true;await new Promise(r=>window.release=r)})}",
        KEY,
    )
    owner.wait_for_function("window.held")
    page.locator(".dock-add").click()
    page.locator("#manual-mode").click()
    page.locator("#title").fill("The waiting print")
    page.locator("#save").click()
    page.wait_for_function(
        "navigator.locks.query().then(q=>q.pending.some(l=>l.name==='aftercredits.collection.v2'))"
    )
    assert page.evaluate("k=>localStorage.getItem(k)", KEY) == raw
    if not BASELINE:
        expect(page.locator("#save")).to_have_text("Saving…")
        expect(page.locator("#save")).to_be_disabled()
        expect(page.locator("#movie-form")).to_have_attribute("aria-busy", "true")
        assert page.locator(".editor-body").evaluate("e=>e.inert")
        page.keyboard.press("Escape")
        expect(page.locator("#editor")).to_be_visible()
    capture(page, "saving-desktop")
    owner.evaluate("window.release()")
    expect(page.locator("#editor")).to_be_hidden()
    expect(page.locator(".dock-add")).to_be_focused()
    page.reload()
    expect(page.locator("#total")).to_have_text("06")
    assert not errors, errors
    ctx.close()


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    journeys(browser, False)
    journeys(browser, True)
    waiting_save(browser)
    browser.close()
print(
    "Passed isolated detail/edit, journal cancellation, filter disclosure, watchlist copy, delayed-save protection, touch sizing and focus checks."
    if not BASELINE
    else "Captured the unmodified Phase 5A baseline and reproduced its flow findings."
)
