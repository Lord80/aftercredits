"""Browser timing for local derivation and a first Insights open with 1,000 fixtures."""

import json
from pathlib import Path
import runpy
import shutil
import statistics
from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
fixture = runpy.run_path(str(HERE / "cloud.browser.py"))
data = [
    dict(
        id=str(i),
        title=f"Screening {i}",
        mediaType="movie" if i % 2 else "tv",
        tmdbId=None,
        rating=1 + (i % 19) / 2,
        added="2024-01-01",
        metadata=dict(
            genres=[dict(id=18, name="Drama"), dict(id=12, name="Adventure")],
            originalLanguage="ja",
            releaseDate="1999-12-31",
        ),
        cinemaJournal=dict(version=1, status="watched", watchedOn="2024-02-29"),
    )
    for i in range(1000)
]
with fixture["site"](journal=True) as url, sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    records = []
    for _ in range(5):
        ctx = browser.new_context(viewport=dict(width=1440, height=960), reduced_motion="reduce")
        ctx.route("https://**", lambda r: r.abort())
        page = ctx.new_page()
        page.goto(url)
        page.evaluate(
            "v=>localStorage.setItem('aftercredits.collection.v2',JSON.stringify({version:3,entries:v}))",
            data,
        )
        page.reload()
        page.wait_for_function("document.querySelector('#total').textContent==='1000'")
        assert not page.evaluate(
            "performance.getEntriesByType('resource').some(r=>r.name.includes('/insights/'))"
        )
        opening = page.evaluate("""()=>new Promise(resolve=>{
          const start=performance.now();
          const observer=new MutationObserver(()=>{
            if(document.querySelector('#insights-dialog[open] .taste-map')){
              document.querySelector('.taste-map').getBoundingClientRect();
              observer.disconnect();resolve(performance.now()-start);
            }
          });
          observer.observe(document.body,{subtree:true,childList:true,attributes:true});
          document.querySelector('#insights-open').click();
        })""")
        analysis = page.evaluate(
            """async data=>{
          const {analyze}=await import('./js/insights/engine.js');
          const start=performance.now();analyze(data);return performance.now()-start;
        }""",
            data,
        )
        records.append(
            dict(
                first_open_ms=round(opening, 2),
                derive_ms=round(analysis, 2),
                insight_elements=page.locator("#insights-dialog *").count(),
            )
        )
        ctx.close()
    result = dict(
        chromium=browser.version,
        method="Five fresh contexts, localhost, 1440x960, reduced motion, 1000 watched fixtures, no remote requests. First-open includes lazy module/CSS loading and forced layout.",
        runs=records,
        medians={key: statistics.median(r[key] for r in records) for key in records[0]},
    )
    print(json.dumps(result, indent=2))
    browser.close()
