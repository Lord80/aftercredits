"""Phase 6A boundary checks. Isolated profiles and intercepted catalog only.

Pass a local URL, optional capture directory and --baseline to reproduce the 5B defect.
"""

from page_navigation import dismiss

import json
import os
from pathlib import Path
import runpy
import shutil
import sys
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parent
f = runpy.run_path(str(ROOT / "cloud.browser.py"))
URL = sys.argv[1]
CAPTURES = Path(sys.argv[2]) if len(sys.argv) > 2 else None
BASELINE = "--baseline" in sys.argv
KEY = "aftercredits.collection.v2"
GOOD = dict(
    tmdbId=77,
    mediaType="movie",
    metadata=dict(title="Catalog boundary fixture", releaseDate="2024-02-29", genres=[]),
)
BAD = dict(GOOD, metadata=dict(GOOD["metadata"], releaseDate="2024-13-01"))


def run(browser, width):
    ctx = browser.new_context(
        viewport=dict(width=width, height=844 if width < 500 else 960),
        reduced_motion="reduce",
        has_touch=width < 500,
    )
    ctx.route("https://**/*", lambda r: r.abort())
    state = dict(search=BAD, details=BAD)
    ctx.route(
        "https://*.workers.dev/**",
        lambda r: r.fulfill(
            json={"results": [state["search"]]}
            if "/search?" in r.request.url
            else {"item": state["details"]},
            headers={"Access-Control-Allow-Origin": "*"},
        ),
    )
    p = ctx.new_page()
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.add_init_script(
        "if(!localStorage.getItem('aftercredits.discovery.v1')) localStorage.setItem('aftercredits.discovery.v1',JSON.stringify({version:1,layout:'screening'}))"
    )
    p.goto(URL)
    expect(p.locator(".empty")).to_be_visible()
    before = p.evaluate("k=>localStorage.getItem(k)", KEY)
    p.locator(".dock-add").click()
    p.locator("#catalog-query").fill("fixture")
    label = "mobile" if width < 500 else "desktop"
    if BASELINE:
        p.locator("#matches button").click()
        expect(p.locator("#save")).to_be_enabled()
        p.locator("#rating").fill("8.5")
        p.locator("#save").click()
        expect(p.locator("#editor")).to_be_hidden()
        p.locator("#vault-open").click()
        p.locator("#vault-json").click()
        expect(p.locator("#vault-message")).to_contain_text("Invalid release date")
        f["capture"](p, CAPTURES, "before-backup-failure-" + label)
        ctx.close()
        return
    expect(p.locator("#retry")).to_be_visible()
    expect(p.locator("#catalog-status")).to_contain_text("Search is unavailable")
    expect(p.locator("#matches button")).to_have_count(0)
    expect(p.locator("#save")).to_be_disabled()
    assert p.evaluate("k=>localStorage.getItem(k)", KEY) == before
    f["capture"](p, CAPTURES, "after-rejected-response-" + label)
    state["search"] = GOOD
    p.locator("#retry").click()
    p.locator("#matches button").click()
    expect(p.locator("#catalog-status")).to_contain_text("Full details are unavailable")
    expect(p.locator("#save")).to_be_enabled()
    p.locator("#rating").fill("8.5")
    p.locator("#save").click()
    expect(p.locator("#editor")).to_be_hidden()
    records = p.evaluate("k=>JSON.parse(localStorage.getItem(k)).entries", KEY)
    assert len(records) == 1 and records[0]["metadata"] == GOOD["metadata"]
    p.locator("#vault-open").click()
    with p.expect_download() as exported:
        p.locator("#vault-json").click()
    backup = json.loads(Path(exported.value.path()).read_text())
    assert backup["collection"]["entries"] == records
    expect(p.locator("#vault-message")).to_contain_text("export generated")
    f["capture"](p, CAPTURES, "after-backup-" + label)
    dismiss(p)
    # A title that looks like markup must remain text through search, saving and projection.
    literal = '<img src=x onerror="window.injected=true">'
    safe = dict(GOOD, tmdbId=78, metadata=dict(GOOD["metadata"], title=literal))
    state.update(search=safe, details=safe)
    p.locator(".dock-add").click()
    p.locator("#catalog-query").fill("literal")
    expect(p.locator("#matches button")).to_contain_text(literal)
    assert p.locator('#matches img[src="x"]').count() == 0
    p.locator("#matches button").click()
    p.locator("#rating").fill("8.5")
    p.locator("#save").click()
    expect(p.locator("#editor")).to_be_hidden()
    p.locator("#latest").click()
    expect(p.locator("#detail-dialog")).to_contain_text(literal)
    assert not p.evaluate("!!window.injected")
    assert not p.evaluate("document.documentElement.scrollWidth > innerWidth")
    if os.getenv("AXE_JS"):
        p.add_script_tag(path=os.environ["AXE_JS"])
        issues = p.evaluate(
            "async()=>(await axe.run('#detail-dialog',{runOnly:['wcag2a','wcag2aa','wcag21aa']})).violations.map(v=>v.id)"
        )
        assert not issues, issues
    dismiss(p)
    p.reload()
    assert len(p.evaluate("k=>JSON.parse(localStorage.getItem(k)).entries", KEY)) == 2
    assert not errors, errors
    ctx.close()


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    for width in [1440, 390]:
        run(browser, width)
    browser.close()
print(
    "PASS: baseline backup failure reproduced."
    if BASELINE
    else "PASS: invalid catalog rejection, valid-summary fallback, exact backup, inert markup, reload, desktop/mobile and accessibility."
)
