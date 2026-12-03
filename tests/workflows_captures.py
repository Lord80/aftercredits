"""Actual matched screenshots against an unchanged checkout; public artwork fixtures."""

from pathlib import Path
import runpy, shutil, sys
from playwright.sync_api import sync_playwright, expect

j = runpy.run_path(str(Path(__file__).with_name("journal.browser.py")))
f = runpy.run_path(str(Path(__file__).with_name("cloud.browser.py")))
urls = sys.argv[1:3]
dest = Path(sys.argv[3])
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path=shutil.which("chromium"))
    for url, revision in zip(urls, ["before", "after"]):
        for width in [1280, 390]:
            c = b.new_context(
                viewport=dict(width=width, height=900 if width > 900 else 844),
                reduced_motion="reduce",
            )
            c.route("https://**/*", lambda r: r.abort())
            j["routes"](c)
            p = c.new_page()
            p.goto(url)
            p.locator("#global-add").click()
            p.locator("#catalog-query").fill("tram")
            p.locator("#matches button").click()
            expect(p.locator("#save")).to_be_enabled()
            p.evaluate("document.fonts.ready")
            p.evaluate(
                "async()=>{await Promise.all([...document.images].filter(i=>i.checkVisibility()).map(i=>i.decode().catch(()=>{})))}"
            )
            f["capture"](p, dest / revision, "new-title-" + str(width))
            p.keyboard.press("Escape")
            record = j["movie"](0)
            record["cinemaJournal"] = dict(
                version=1, status="watched", notes="The quiet after the last train."
            )
            p.evaluate(
                'e=>localStorage.setItem("aftercredits.collection.v2",JSON.stringify({version:3,entries:[e]}))',
                record,
            )
            p.reload()
            p.locator("#results .open-card").first.click()
            p.locator("#edit-journal").click()
            p.evaluate("document.fonts.ready")
            f["capture"](p, dest / revision, "journal-" + str(width))
            p.keyboard.press("Escape")
            if p.locator("dialog:modal").count():
                p.keyboard.press("Escape")
            p.locator("#collection-search").click()
            p.locator("#query" if revision == "before" else "#global-query").fill("tram")
            if revision == "after":
                expect(p.locator("#search-catalog .search-result")).to_have_count(2)
            f["capture"](p, dest / revision, "common-search-" + str(width))
            c.close()
    b.close()
