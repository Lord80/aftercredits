"""Matched gallery and screening timings on Phase 6A and routed pages. No live APIs."""

import json
from pathlib import Path
import runpy
import shutil
import statistics
import sys
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent
fixtures = runpy.run_path(str(ROOT / "discover.browser.py"))
data = [
    dict(
        id=str(i),
        title=("Morning" if i % 10 == 0 else "Evening") + f" print {i:04}",
        mediaType="movie",
        rating=1 + (i % 19) / 2,
        added="2025-01-01",
        metadata=None,
        tmdbId=None,
    )
    for i in range(1000)
]
observe = """new MutationObserver((_,o)=>{if(document.querySelector('#result-status')?.textContent){window.readyTime=performance.now();o.disconnect()}}).observe(document,{subtree:true,childList:true})"""
timed = """({click,wait})=>new Promise(resolve=>{const start=performance.now();const o=new MutationObserver(()=>{const el=document.querySelector(wait);if(el?.checkVisibility()){el.getBoundingClientRect();o.disconnect();resolve(performance.now()-start)}});o.observe(document.body,{subtree:true,childList:true,attributes:true});document.querySelector(click).click()})"""
urls = sys.argv[1:]
assert urls, "Supply one or two local revision URLs."
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    runs = {url: [] for url in urls}
    for iteration in range(5):
        for url in urls if iteration % 2 == 0 else reversed(urls):
            ctx = browser.new_context(
                viewport=dict(width=1152, height=760), reduced_motion="reduce"
            )
            ctx.route("https://**/*", lambda r: r.abort())
            net = fixtures["routes"](ctx)
            ctx.add_init_script(observe)
            ctx.add_init_script(
                "localStorage.setItem('aftercredits.discovery.v1',JSON.stringify({version:1,layout:'gallery'}))"
            )
            page = ctx.new_page()
            page.goto(url)
            page.wait_for_function("window.readyTime")
            page.evaluate(
                "e=>localStorage.setItem('aftercredits.collection.v2',JSON.stringify({version:2,entries:e}))",
                data,
            )
            page.reload()
            page.wait_for_function(
                "document.querySelector('#result-status')?.textContent.startsWith('1000 ')"
            )
            metrics = dict(
                ready_ms=page.evaluate("readyTime"),
                mounted=page.locator("#results [data-film]").count(),
            )
            metrics["editor_ms"] = page.evaluate(
                timed, dict(click=".dock-add", wait="#editor[open]")
            )
            page.keyboard.press("Escape")
            page.wait_for_function("!document.querySelector('#editor').open")
            page.locator("[data-layout=screening]").click()
            metrics["poster_step_ms"] = page.evaluate(
                """()=>{const start=performance.now();document.querySelector('.shuttle [data-step="1"]').click();document.querySelector('#headline').getBoundingClientRect();return performance.now()-start}"""
            )
            page.locator("[data-layout=gallery]").click()
            metrics["search_ms"] = page.evaluate(
                """()=>new Promise(resolve=>{const start=performance.now(),status=document.querySelector('#result-status');const o=new MutationObserver(()=>{if(status.textContent.startsWith('100 ')){document.querySelector('#results').getBoundingClientRect();o.disconnect();resolve(performance.now()-start)}});o.observe(status,{childList:true,subtree:true});const input=document.querySelector('#query');input.value='Morning';input.dispatchEvent(new Event('input'))})"""
            )
            metrics["insights_ms"] = page.evaluate(
                timed, dict(click="#insights-open", wait="#insights-dialog .taste-map")
            )
            if page.locator("#library-open").count():
                page.locator("#library-open").click()
                page.wait_for_function("document.querySelector('#insights-dialog').hidden")
            else:
                page.keyboard.press("Escape")
                page.wait_for_function("!document.querySelector('#insights-dialog').open")
            metrics["discover_ms"] = page.evaluate(
                timed, dict(click="#discover-open", wait=".discover-feature")
            )
            metrics["discovery_requests"] = len([r for r in net["requests"] if r[0] == "/discover"])
            runs[url].append({k: round(v, 2) for k, v in metrics.items()})
            ctx.close()
    print(
        json.dumps(
            dict(
                chromium=browser.version,
                method="Five alternating fresh-context runs per revision on localhost, 1152x760, reduced motion, no CPU/network throttling, identical 1000-title manual archive, explicit Gallery preference on both revisions. Poster stepping switches to Screening Room on both. Editor and lazy dialog measurements include forced layout. Poster step includes synchronous forced layout; search includes result rendering. Catalog is intercepted with identical fixtures. No production network timing is measured.",
                runs=runs,
                medians={
                    u: {k: statistics.median(row[k] for row in values) for k in values[0]}
                    for u, values in runs.items()
                },
            ),
            indent=2,
        )
    )
    browser.close()
