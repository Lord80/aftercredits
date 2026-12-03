"""Local global-search timing; fresh browser contexts, isolated 1000-entry archive."""

import json, statistics, shutil, sys
from playwright.sync_api import sync_playwright

rows = [
    dict(
        id=str(i),
        title=f"Morning print {i:04}",
        mediaType="movie" if i % 2 else "tv",
        tmdbId=None,
        metadata=None,
        added="2025-01-01",
        rating=7.5 if i % 3 else None,
        **({} if i % 3 else {"cinemaJournal": dict(version=1, status="planned")}),
    )
    for i in range(1000)
]
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path=shutil.which("chromium"))
    runs = []
    for i in range(5):
        c = b.new_context(viewport=dict(width=1280, height=900), reduced_motion="reduce")
        c.route("https://**/*", lambda r: r.abort())
        p = c.new_page()
        p.goto(sys.argv[1])
        p.evaluate(
            'e=>localStorage.setItem("aftercredits.collection.v2",JSON.stringify({version:3,entries:e}))',
            rows,
        )
        p.reload()
        p.wait_for_function(
            "document.querySelector('#result-status')?.textContent.startsWith('333')"
        )
        first = p.evaluate(
            "()=>new Promise(resolve=>{const start=performance.now();const obs=new MutationObserver(()=>{const q=document.querySelector('#global-query');if(q===document.activeElement){q.getBoundingClientRect();obs.disconnect();resolve(performance.now()-start)}});obs.observe(document.body,{subtree:true,childList:true,attributes:true});document.querySelector('#collection-search').click()})"
        )
        c.set_offline(True)
        query = p.evaluate(
            "()=>{const start=performance.now(),input=document.querySelector('#global-query');input.value='morning';input.dispatchEvent(new Event('input'));document.querySelector('#search-local').getBoundingClientRect();return performance.now()-start}"
        )
        mounted = p.locator("#search-local .search-result").count()
        assert mounted == 12
        runs.append(
            dict(first_open_ms=round(first, 2), local_query_ms=round(query, 2), mounted=mounted)
        )
        c.close()
    print(
        json.dumps(
            dict(
                chromium=b.version,
                method="Five fresh contexts, localhost 1280×900, reduced motion, no throttling. Identical 1000-entry mixed movie/TV watched/planned fixture. First open includes lazy JavaScript/CSS and layout; subsequent query runs offline and includes synchronous result rendering/forced layout. No live catalog latency measured.",
                runs=runs,
                medians={k: statistics.median(r[k] for r in runs) for k in runs[0]},
            ),
            indent=2,
        )
    )
    b.close()
