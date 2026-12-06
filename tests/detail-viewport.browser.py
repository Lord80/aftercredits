"""Focused detail projection sizing checks; isolated archive and intercepted artwork only."""

import json
from pathlib import Path
import runpy
import shutil

from playwright.sync_api import expect, sync_playwright

HERE = Path(__file__).resolve().parent
j = runpy.run_path(str(HERE / "journal.browser.py"))
f = j["fixture"]
rows = [j["movie"](0), j["movie"](1), j["movie"](2, "tv")]
rows[0]["title"] = "Letters from the Lake"
rows[0]["metadata"]["overview"] = (
    "After a storm closes the railway, a young photographer returns to her hometown beside the lake. An old letter leads her through familiar streets and toward a friendship she thought she had lost. Over one summer morning, the people she meets help her decide which memories to keep and which promises to finally let go."
)
rows[1]["title"] = (
    "The Extraordinary Adventures of a Very Ordinary Projectionist on the Last Morning of Spring"
)
rows[1]["metadata"]["overview"] = (
    "A projectionist discovers a collection of letters behind the screen of a small neighborhood cinema. With the theater about to close, she follows their trail across the city, meeting people whose lives were changed by the stories they watched together. As rain gives way to morning light, a final screening becomes a chance to reunite old friends and decide what deserves to be remembered. The journey tests her loyalty to the past and her courage to begin again."
)
rows[2]["title"] = "The City Beyond the Morning Rain"
rows[2]["metadata"].update(
    overview="Across several generations, a family runs a tiny cinema in a changing coastal city. Each season follows a different member of the family as new friendships, difficult choices and unexpected departures reshape the neighborhood. When the theater faces closure, the youngest daughter searches its archive for a way to bring the community together. Her discovery connects stories from the city’s past with the hopes of its present inhabitants. From crowded summer festivals to quiet winter mornings, the series explores how a shared place becomes a home, and how the people who leave remain part of its story.",
    seasonCount=8,
    episodeCount=96,
    releaseStatus="Returning Series",
    genres=[
        {"id": 18, "name": "Drama"},
        {"id": 10765, "name": "Sci-Fi & Fantasy"},
        {"id": 9648, "name": "Mystery"},
        {"id": 10759, "name": "Action & Adventure"},
    ],
)
for e in rows:
    e["rating"] = 8.5
    e["cinemaJournal"] = {"version": 1, "status": "watched", "watchedOn": "2025-10-12"}
    e["metadata"]["originalTitle"] = "朝の光の向こうへ"
    e["metadata"]["title"] = e["title"]


def settle(p):
    p.evaluate("document.fonts.ready")
    p.evaluate(
        "async()=>Promise.all(document.getAnimations().filter(a=>a.effect?.getTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{})))"
    )
    p.evaluate("()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))")


def metrics(p):
    return p.evaluate("""()=>{
      const scroll=document.querySelector('.detail-scroll');
      const poster=document.querySelector('#detail-poster .artwork').getBoundingClientRect();
      return {extra:scroll.scrollHeight-scroll.clientHeight,
        horizontal:scroll.scrollWidth-scroll.clientWidth,
        ratio:poster.width/poster.height,
        fit:document.querySelector('#detail-dialog').dataset.fit || null};
    }""")


with f["site"](journal=True, lifecycle=True) as url, sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    context = browser.new_context(reduced_motion="reduce")
    context.route("https://**/*", lambda r: r.abort())
    j["routes"](context)
    p = context.new_page()
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.goto(url)
    raw = json.dumps(dict(version=4, entries=rows), ensure_ascii=False)
    p.evaluate("([k,v])=>localStorage.setItem(k,v)", [f["GUEST"], raw])
    p.reload()
    report = []
    for width, height in [(1366, 768), (1920, 1080), (390, 844)]:
        p.set_viewport_size(dict(width=width, height=height))
        for i, entry in enumerate(rows):
            p.locator("[data-section=" + entry["mediaType"] + "]").click()
            opener = p.locator('[data-film="' + entry["id"] + '"] .library-open')
            opener.click()
            expect(p.locator("#detail-dialog")).to_be_visible()
            settle(p)
            m = metrics(p)
            assert m["horizontal"] == 0, m
            assert abs(m["ratio"] - 2 / 3) < 0.01, m
            if width > 650:
                assert m["extra"] <= 1, m
            else:
                assert m["fit"] is None, m
            if width == 1920 and i == 0:
                assert m["fit"] is None, "Spacious standard projection must retain original styling"
            expect(p.locator("#detail-title")).to_have_text(entry["title"])
            expect(p.locator("#detail-description")).to_have_text(entry["metadata"]["overview"])
            p.locator(".detail-scroll").evaluate("s=>s.scrollTop=s.scrollHeight")
            expect(p.locator("#edit-journal")).to_be_in_viewport()
            expect(p.locator(".detail-close")).to_be_in_viewport()
            report.append([width, height, i, m["extra"]])
            p.keyboard.press("Escape")
            expect(p.locator("#detail-dialog")).not_to_be_visible()
            expect(opener).to_be_focused()
    # Same open projection must re-fit on resize and restore its original spacious state.
    p.locator("[data-section=movie]").click()
    opener = p.locator('[data-film="' + rows[0]["id"] + '"] .library-open')
    p.set_viewport_size(dict(width=1920, height=1080))
    p.emulate_media(reduced_motion="no-preference")
    opener.click()
    settle(p)
    assert metrics(p)["fit"] is None
    p.set_viewport_size(dict(width=1366, height=768))
    settle(p)
    assert metrics(p)["extra"] <= 1
    assert metrics(p)["fit"] == "compact"
    p.set_viewport_size(dict(width=1920, height=1080))
    settle(p)
    assert metrics(p)["fit"] is None
    # Exceptionally long prose/notes keep scrolling and every action reachable.
    p.evaluate("""()=>{
      document.querySelector('#detail-description').textContent='A very long catalog description. '.repeat(150);
      const notes=document.querySelector('#leaf-notes');notes.hidden=false;
      notes.textContent='A personal recollection. '.repeat(100);
    }""")
    settle(p)
    assert metrics(p)["extra"] > 0
    for width, height in [(1366, 768), (683, 384)]:
        p.set_viewport_size(dict(width=width, height=height))
        settle(p)
        assert metrics(p)["horizontal"] == 0
        p.locator(".detail-scroll").evaluate("s=>s.scrollTop=s.scrollHeight")
        expect(p.locator("#edit-journal")).to_be_in_viewport()
        expect(p.locator(".detail-close")).to_be_in_viewport()
    p.keyboard.press("Escape")
    expect(opener).to_be_focused()
    assert p.evaluate("k=>localStorage.getItem(k)", f["GUEST"]) == raw
    assert not errors, errors
    browser.close()
    print(
        "PASS detail sizing, unchanged spacious/mobile composition, resize, motion, fallback scrolling and focus:",
        report,
    )
