"""Insights, Wrapped and cloud changes in isolated Chromium and Supabase fixtures."""

import json
import os
from pathlib import Path
import runpy
import shutil
import sys
from playwright.sync_api import expect, sync_playwright

HERE = Path(__file__).resolve().parent
fixture = runpy.run_path(str(HERE / "cloud.browser.py"))
journal = runpy.run_path(str(HERE / "journal.browser.py"))
CAPTURES = Path(sys.argv[1]) if len(sys.argv) > 1 else None


def seed(i):
    e = journal["movie"](i, "tv" if i % 4 == 0 else "movie")
    e["metadata"]["originalLanguage"] = ["ja", "en", "fr", "ko"][i % 4]
    e["rating"] = 6 + (i % 9) / 2
    e["cinemaJournal"] = dict(
        version=1,
        status="watched",
        favorite=i % 6 == 0,
        notes="PRIVATE NOTE",
        watchedOn=f"2024-{i % 12 + 1:02}-15",
    )
    if i % 7 == 0:
        e["cinemaJournal"].pop("watchedOn")
    if i % 5 == 0:
        e.update(rating=None, cinemaJournal=dict(version=1, status="planned"))
    return e


def capture(page, name):
    expect(page.locator("#insights-dialog")).to_be_visible()
    page.evaluate(
        """async()=>{await document.fonts.ready;await Promise.all([...document.querySelectorAll('#insights-dialog img')].map(i=>{i.loading='eager';return i.decode().catch(()=>{})}))}"""
    )
    fixture["capture"](page, CAPTURES, name)


def axe(page):
    if os.getenv("AXE_JS"):
        page.add_script_tag(path=os.environ["AXE_JS"])
        errors = page.evaluate(
            """async()=>(await axe.run('#insights-dialog',{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa']}})).violations.map(v=>[v.id,v.nodes.map(n=>n.target)])"""
        )
        assert not errors, errors


def ui(browser, url, services):
    ctx, page, _, errors = fixture["device"](browser, url, services)
    journal["routes"](ctx)
    assert not page.evaluate(
        "performance.getEntriesByType('resource').some(r=>r.name.includes('/insights/'))"
    )
    page.locator("#insights-open").click()
    expect(page.locator(".atlas-heading h2").first).to_have_text("The unwritten reel")
    axe(page)
    page.locator("[data-insight-tab=wrapped]").click()
    expect(page.locator(".chapter-counter")).to_have_text("Chapter 1 of 2")
    page.keyboard.press("ArrowRight")
    with page.expect_download() as pending:
        page.get_by_role("button", name="Download share card", exact=True).click()
    from PIL import Image

    image = Image.open(pending.value.path())
    assert image.format == "PNG" and image.size == (1080, 1350)
    page.keyboard.press("Escape")
    expect(page.locator("#insights-open")).to_be_focused()
    for count in (3, 100, 1000):
        rows = [seed(i) for i in range(count)]
        raw = json.dumps(dict(version=3, entries=rows))
        page.evaluate("v=>localStorage.setItem('aftercredits.collection.v2',v)", raw)
        page.reload()
        page.locator("#insights-open").click()
        expected = sum(e["rating"] is not None for e in rows)
        expect(page.locator(".sample-label").first).to_contain_text(
            str(expected) + " watched titles"
        )
        assert page.locator("#insights-dialog *").count() < 300
        assert fixture["read"](page, fixture["GUEST"]) == raw
        page.keyboard.press("Escape")
    page.evaluate(
        "v=>localStorage.setItem('aftercredits.collection.v2',JSON.stringify({version:3,entries:v}))",
        [seed(i) for i in range(36)],
    )
    page.reload()
    page.locator("#insights-open").click()
    # Verify SVG coordinates against exact facts, independent of the engine output.
    watched = [seed(i) for i in range(36) if seed(i)["rating"] is not None]
    drama = [e for e in watched if e["metadata"]["genres"][0]["id"] == 18]
    point = page.locator('.taste-dot[data-genre="18"]')
    assert abs(float(point.get_attribute("cx")) - (55 + len(drama) / len(watched) * 370)) < 0.001
    average = sum(e["rating"] for e in drama) / len(drama)
    assert abs(float(point.get_attribute("cy")) - (316 - (average - 1) / 9 * 290)) < 0.001
    capture(page, "cinema-dna-desktop")
    page.locator("[data-insight-tab=viewing]").click()
    capture(page, "viewing-desktop")
    axe(page)
    page.locator("#insight-period").select_option("2024-02")
    # Click an exact rating bar. The period remains a watched-date filter.
    page.locator(".rating-column:not(:disabled)").first.click()
    expect(page.locator("#insights-dialog")).to_be_hidden()
    expect(page.locator("#active-filters")).to_contain_text("Watched 2024-02-01")
    assert page.locator("#results [data-film]").count() > 0
    page.locator("#insights-open").click()
    page.locator("#insight-period").select_option("all")
    page.locator("[data-insight-tab=dna]").click()
    page.locator(".map-key").filter(has_text="Drama").click()
    expect(page.locator("#active-filters")).to_contain_text("Drama")
    page.locator("#insights-open").click()
    page.locator("[data-insight-tab=viewing]").click()
    # Decade and language bar navigation through the shared query engine.
    page.locator(".insight-section").filter(
        has=page.get_by_role("heading", name="Across release eras")
    ).locator(".atlas-bar").first.click()
    expect(page.locator("#active-filters")).to_contain_text("Release year")
    page.locator("#insights-open").click()
    page.locator(".insight-section").filter(
        has=page.get_by_role("heading", name="Original languages")
    ).locator(".atlas-bar").first.click()
    expect(page.locator("#active-filters")).not_to_contain_text("Release year")
    page.locator("#insights-open").click()
    page.locator("[data-insight-tab=wrapped]").click()
    for _ in range(5):
        page.keyboard.press("ArrowRight")
    capture(page, "wrapped-desktop")
    while page.get_by_role("button", name="Download share card", exact=True).count() == 0:
        page.keyboard.press("ArrowRight")
    with page.expect_download() as pending:
        page.get_by_role("button", name="Download share card", exact=True).click()
    image = Image.open(pending.value.path())
    if CAPTURES:
        image.convert("RGB").save(CAPTURES / "aggregate-share-card.webp", quality=85)
    page.get_by_role("button", name="Replay", exact=True).click()
    expect(page.locator(".chapter-counter")).to_have_text("Chapter 1 of 8")
    page.emulate_media(reduced_motion="no-preference")
    for _ in range(10):
        page.keyboard.press("ArrowRight")
    page.keyboard.press("Escape")
    expect(page.locator("#insights-dialog")).to_be_hidden()
    expect(page.locator("#insights-open")).to_be_focused()
    page.emulate_media(reduced_motion="reduce")
    for width in (320, 360, 390, 430, 768):
        page.set_viewport_size(dict(width=width, height=844))
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"), width
        page.locator("#insights-open").click()
        page.locator("[data-insight-tab=dna]").click()
        assert page.locator(".insights-body").evaluate("e=>e.scrollWidth<=e.clientWidth"), width
        if width == 390:
            capture(page, "cinema-dna-mobile")
            axe(page)
            page.locator("[data-insight-tab=wrapped]").click()
            page.keyboard.press("ArrowRight")
            capture(page, "wrapped-mobile")
        page.keyboard.press("Escape")
    # Another tab imports and restores while Insights stays open.
    page.locator("#insights-open").click()
    page.locator("[data-insight-tab=dna]").click()
    peer = ctx.new_page()
    peer.goto(url)
    peer.locator("#vault-open").click()
    extra = fixture["record"]("imported", "Import fixture")
    peer.locator("#vault-file").set_input_files(
        dict(
            name="import.json",
            mimeType="application/json",
            buffer=json.dumps({"version": 2, "entries": [extra]}).encode(),
        )
    )
    peer.locator("#vault-apply").click()
    expect(page.locator(".sample-label").first).to_contain_text("29 watched titles")
    peer.locator("#vault-advanced summary").first.click()
    peer.locator("#vault-history button").first.click()
    with peer.expect_download():
        peer.locator("#vault-copy").click()
    peer.locator("#vault-consent").check()
    peer.locator("#vault-apply").click()
    expect(page.locator(".sample-label").first).to_contain_text("28 watched titles")
    peer.close()
    page.locator("[data-insight-tab=wrapped]").click()
    page.locator(".insights-body").dispatch_event(
        "touchstart", {"touches": [{"identifier": 1, "clientX": 300, "clientY": 300}]}
    )
    page.locator(".insights-body").dispatch_event(
        "touchend", {"changedTouches": [{"identifier": 1, "clientX": 100, "clientY": 305}]}
    )
    expect(page.locator(".chapter-counter")).to_have_text("Chapter 2 of 8")
    page.keyboard.press("Escape")
    # A rejected snapshot cannot reveal an earlier valid report through another section.
    page.evaluate(
        """async rows=>{
      const ui=await import('./js/insights/panel.js');
      await ui.openInsights(document.querySelector('#insights-open'),()=>rows,()=>{});
      rows[0].metadata.releaseDate='invalid';
      ui.updateInsights();
    }""",
        [seed(1)],
    )
    expect(page.locator(".insight-status")).to_have_text("Insights unavailable for this snapshot.")
    page.locator("[data-insight-tab=wrapped]").click()
    assert page.locator(".wrapped-stage").count() == 0
    expect(page.locator(".insights-body")).to_contain_text("Some saved records need review.")
    assert not errors, errors
    ctx.close()


def cloud(browser, url, s):
    s["sql"]("update aftercredits_private.journal_rollout set enabled=true where singleton")
    a, pa, net, ea = fixture["device"](browser, url, s)
    b, pb, _, eb = fixture["device"](browser, url, s)
    email, password, uid = s["users"][0]
    for p in (pa, pb):
        fixture["login"](p, email, password)
        fixture["signed_in"](p, uid)
        fixture["synced"](p)
        p.keyboard.press("Escape")
    pa.locator("#insights-open").click()
    expect(pa.locator(".atlas-heading h2").first).to_have_text("The unwritten reel")
    fixture["change"](
        pb,
        dict(
            title="Private cloud film",
            mediaType="movie",
            rating=9.5,
            journal=dict(status="watched", watchedOn="2024-02-29", favorite=True),
        ),
    )
    fixture["synced"](pb)
    pa.evaluate("dispatchEvent(new Event('online'))")
    expect(pa.locator(".sample-label").first).to_contain_text("1 watched titles", timeout=16000)
    pa.keyboard.press("Escape")
    pa.wait_for_function("!!navigator.serviceWorker.controller")
    a.set_offline(True)
    pa.reload(wait_until="domcontentloaded")
    pa.locator("#insights-open").click()
    expect(pa.locator(".sample-label").first).to_contain_text("1 watched titles")
    pa.keyboard.press("Escape")
    entries = fixture["entries"](pa)
    fixture["change"](pa, dict(id=entries[0]["id"], rating=8.5))
    pa.locator("#insights-open").click()
    expect(pa.locator(".atlas-metric strong").last).to_have_text("8.5")
    pa.keyboard.press("Escape")
    a.set_offline(False)
    fixture["signout"](pa)
    pa.keyboard.press("Escape")
    pa.locator("#insights-open").click()
    expect(pa.locator(".atlas-heading h2").first).to_have_text("The unwritten reel")
    pa.keyboard.press("Escape")
    other, pw2, _ = s["users"][1]
    fixture["login"](pa, other, pw2)
    fixture["signed_in"](pa)
    pa.locator("#insights-open").click()
    expect(pa.locator(".atlas-heading h2").first).to_have_text("The unwritten reel")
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
            "Passed Insights, charts, Wrapped, share cards, responsive layout and accessibility.",
            flush=True,
        )
        cloud(browser, url, services)
        print("Passed synchronized updates, offline reopening and account isolation.", flush=True)
        browser.close()
