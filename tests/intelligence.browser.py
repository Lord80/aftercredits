"""One desktop/mobile walkthrough with synthetic archive, catalog and cached account scopes.
No production services, live accounts or database writes.
"""

import json
from pathlib import Path
import runpy
import shutil
from urllib.parse import parse_qs, urlsplit
from playwright.sync_api import sync_playwright, expect

HERE = Path(__file__).resolve().parent
f = runpy.run_path(str(HERE / "cloud.browser.py"))
d = runpy.run_path(str(HERE / "discover.browser.py"))
CATALOG = "https://catalog.fixture.workers.dev"
CAPTURES = HERE.parent / "docs/phase-6a-2c/captures"
KEY = f["GUEST"]
rows = d["seed"]()
# Existing owned catalog identity must stay out regardless of viewing state.
for i, (title, media, status, runtime, genre) in enumerate(
    [
        ("A Short Morning", "movie", "planned", 85, 18),
        ("A Longer Evening", "movie", "planned", 135, 35),
        ("An Unknown Length", "movie", "planned", None, 35),
        ("Morning Serial", "tv", "watching", None, 18),
        ("Tomorrow’s Serial", "tv", "planned", None, 18),
    ]
):
    e = f["record"](
        "later-" + str(i),
        title,
        media,
        rating=None,
        tmdbId=300 + i,
        metadata=dict(
            title=title,
            genres=[dict(id=genre, name="Drama" if genre == 18 else "Comedy")],
            releaseDate="1995-04-01",
            originalLanguage="ja",
            posterPath="/morning-rail.webp",
        ),
        cinemaJournal=dict(version=2 if status == "watching" else 1, status=status),
    )
    if runtime:
        e["metadata"]["runtime"] = runtime
    rows.append(e)


def routes(ctx):
    state = dict(requests=[], fail=False, hold=False, held=[])
    ctx.route("https://**/*", lambda r: r.abort())

    def catalog(route):
        q = parse_qs(urlsplit(route.request.url).query)
        path = urlsplit(route.request.url).path
        state["requests"].append((path, q))
        assert set(q) <= set(["type", "page", "genre", "language", "period", "id"])
        if state["hold"] and q.get("type") == ["tv"] and path == "/discover":
            state["held"].append(route)
            return
        if state["fail"]:
            return route.fulfill(status=503, json={"error": "Fixture unavailable"})
        media = q.get("type", ["movie"])[0]
        if path == "/details":
            return route.fulfill(json={"item": d["candidate"](int(q["id"][0]) - 501, media)})
        assert path == "/discover"
        items = [d["candidate"](i, media) for i in range(200)]
        if q.get("genre"):
            items = [
                e
                for e in items
                if str(e["metadata"]["genres"][0]["id"]) in q["genre"][0].split(",")
            ]
        if q.get("language"):
            items = [e for e in items if e["metadata"]["originalLanguage"] == q["language"][0]]
        if q.get("period"):
            items = [
                e for e in items if e["metadata"]["releaseDate"].startswith(q["period"][0][:3])
            ]
        page = int(q.get("page", ["1"])[0])
        pages = max(1, min(5, (len(items) + 19) // 20))
        route.fulfill(
            json={"results": items[(page - 1) * 20 : page * 20], "page": page, "pages": pages}
        )

    ctx.route(CATALOG + "/**", catalog)
    ctx.route(
        "https://image.tmdb.org/**",
        lambda r: r.fulfill(
            path=str(HERE.parent / "assets/images/morning-rail.webp"), content_type="image/webp"
        ),
    )
    return state


def keys(p):
    return p.locator("[data-catalog]").evaluate_all("(es)=>es.map(e=>e.dataset.catalog)")


def ready(p):
    expect(p.locator("#discover-fresh")).to_have_text("Fresh picks")
    p.wait_for_function('!!document.querySelector("[data-catalog]")')


def requests(state):
    return len([r for r in state["requests"] if r[0] == "/discover"])


def capture(p, name):
    p.evaluate("document.fonts.ready")
    p.evaluate(
        "async()=>Promise.all([...document.images].filter(i=>i.getBoundingClientRect().top<innerHeight&&i.getBoundingClientRect().bottom>0).map(i=>i.decode().catch(()=>{})))"
    )
    f["capture"](p, CAPTURES, name)
    assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")


with f["site"](journal=True, lifecycle=True, catalog=CATALOG) as url, sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    ctx = browser.new_context(viewport=dict(width=1440, height=960), reduced_motion="reduce")
    state = routes(ctx)
    p = ctx.new_page()
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.set_default_timeout(9000)
    p.goto(url)
    p.evaluate(
        "([k,rows])=>localStorage.setItem(k,JSON.stringify({version:4,entries:rows}))", [KEY, rows]
    )
    p.reload()
    assert requests(state) == 0
    assert not p.evaluate(
        "performance.getEntriesByType('resource').some(r=>r.name.includes('tonight-engine'))"
    )
    p.locator("#discover-open").click()
    ready(p)
    expect(p.locator("[data-catalog]")).to_have_count(6)
    expect(p.locator(".discover-feature .discover-reason")).to_contain_text("Shares")
    initial = set(keys(p))
    before = requests(state)
    assert before <= 2
    p.locator("#discover-fresh").click()
    ready(p)
    assert not initial.intersection(keys(p))
    assert requests(state) == before
    # Dismissal is separate from collection state, immediately undoable and persistent.
    archive = f["entries"](p)
    dismissed = keys(p)[0]
    p.locator(".discover-feature [data-reject-pick]").click()
    expect(p.locator(".discover-feedback")).to_contain_text("Hidden from For You")
    assert dismissed not in keys(p)
    assert f["entries"](p) == archive
    p.locator(".discover-feedback").get_by_role("button", name="Undo", exact=True).click()
    expect(p.locator(".discover-feedback")).to_contain_text("Pick restored")
    assert keys(p)[0] == dismissed
    p.locator(".discover-feature [data-reject-pick]").click()
    expect(p.locator(".discover-feedback")).to_contain_text("Hidden")
    p.reload()
    ready(p)
    assert dismissed not in keys(p)
    p.locator(".discover-tail summary").click()
    p.get_by_role("button", name="Reset hidden picks", exact=False).click()
    expect(p.locator(".discover-feedback")).to_contain_text("reset")
    assert (
        p.evaluate(
            "async()=>[...(await import('./js/discover/feedback.js')).createFeedback().read()].length"
        )
        == 0
    )
    # Further pages/strategies are bounded by explicit clicks, never an automatic loop.
    for _ in range(6):
        old = set(keys(p))
        count = requests(state)
        if p.locator("#discover-fresh").is_disabled():
            break
        p.locator("#discover-fresh").click()
        ready(p)
        assert requests(state) - count <= 2
        if old != set(keys(p)):
            assert not old.intersection(keys(p))
    capture(p, "desktop-discover")
    # Explore consumes its first page in chunks and retains actual DOM nodes/context.
    p.locator("[data-discover-tab=explore]").click()
    p.wait_for_function('document.querySelectorAll("[data-catalog]").length===6')
    old = keys(p)
    count = requests(state)
    p.evaluate('window.firstPrint=document.querySelector("[data-catalog]")')
    p.locator("#discover-more").click()
    expect(p.locator("[data-catalog]")).to_have_count(12)
    assert keys(p)[:6] == old and requests(state) == count
    assert p.evaluate('firstPrint===document.querySelector("[data-catalog]")')
    p.locator("[data-discover-tab=you]").click()
    ready(p)
    p.locator("[data-discover-tab=explore]").click()
    expect(p.locator("[data-catalog]")).to_have_count(12)
    assert requests(state) == count
    # Cached Explore still browses offline; a new selection tells the truth.
    ctx.set_offline(True)
    p.locator("#discover-more").click()
    expect(p.locator("[data-catalog]")).to_have_count(18)
    p.locator("#discover-language").select_option("fr")
    expect(p.locator(".discover-empty")).to_contain_text("offline")
    ctx.set_offline(False)
    # Rapid control changes cancel old requests; late TV replies never replace movies.
    state["hold"] = True
    p.locator("#discover-type").select_option("tv")
    p.wait_for_timeout(100)
    p.locator("#discover-type").select_option("movie")
    expect(p.locator("[data-catalog]")).to_have_count(6)
    state["hold"] = False
    for route in state["held"]:
        try:
            route.fulfill(json={"results": [d["candidate"](199, "tv")], "page": 1, "pages": 1})
        except Exception:
            pass
    p.locator("#discover-language").select_option("")
    expect(p.locator("[data-catalog]")).to_have_count(18)
    assert all(k.startswith("movie:") for k in keys(p))
    state["fail"] = True
    p.locator("#discover-period").select_option("1920")
    expect(p.locator(".discover-empty")).to_contain_text("unavailable")
    before = requests(state)
    p.get_by_role("button", name="Retry catalog", exact=True).click()
    expect(p.get_by_role("button", name="Retry catalog", exact=True)).to_have_count(0)
    assert requests(state) == before + 1
    state["fail"] = False
    p.locator("[data-discover-tab=you]").click()
    ready(p)
    expect(p.locator(".discover-tail")).not_to_contain_text("unavailable")
    owned_before = len(f["entries"](p))
    p.locator(".discover-feature [data-save]").click()
    p.wait_for_function(
        'async n=>(await import("./js/collection.js")).snapshot().items.length===n',
        arg=owned_before + 1,
    )
    assert f["entries"](p)[0]["rating"] is None

    # Simulated account caches exercise actual keyFor/scope reloads without touching Auth servers.
    def scope(uid):
        p.evaluate(
            """([uid,host,rows])=>{const prefix='aftercredits.cloud.v1.'+host;localStorage.setItem(prefix+'.session',JSON.stringify({id:uid,access:'fixture',refresh:'fixture',expires:Date.now()+3600000,linked:true}));localStorage.setItem(prefix+'.'+uid+'.archive',JSON.stringify({version:3,cursor:rows.length,rows:rows.map((e,i)=>({id:e.id,entry:e,revision:i+1})),pending:[],order:rows.map(e=>e.id),flight:null,incoming:null,lastSync:null}));}""",
            [uid, f["HOST"], rows],
        )
        p.reload()
        ready(p)

    one = "aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa"
    two = "bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb"
    scope(one)
    p.locator(".discover-feature [data-reject-pick]").click()
    expect(p.locator(".discover-feedback")).to_contain_text("Hidden")
    akey = p.evaluate("async()=>(await import('./js/discover/feedback.js')).feedbackKey")
    assert one in akey and len(json.loads(f["read"](p, akey))["dismissed"]) == 1
    scope(two)
    bkey = p.evaluate("async()=>(await import('./js/discover/feedback.js')).feedbackKey")
    assert two in bkey and bkey != akey
    assert (
        p.evaluate(
            "async()=>[...(await import('./js/discover/feedback.js')).createFeedback().read()].length"
        )
        == 0
    )
    assert len(json.loads(f["read"](p, akey))["dismissed"]) == 1
    assert not errors, errors
    ctx.close()
    # A physical-sized mobile journey: one-click default, runtime honesty, series continuation.
    mobile = browser.new_context(viewport=dict(width=390, height=844), reduced_motion="reduce")
    mstate = routes(mobile)
    m = mobile.new_page()
    me = []
    m.on("pageerror", lambda e: me.append(str(e)))
    m.goto(url)
    m.evaluate(
        "([k,rows])=>localStorage.setItem(k,JSON.stringify({version:4,entries:rows}))", [KEY, rows]
    )
    m.reload()
    m.locator("#watchlist-open").click()
    m.locator("#tonight-open").click()
    expect(m.locator("#tonight")).to_be_visible()
    assert m.locator("#pick-preferences").get_attribute("open") is None
    first = m.locator("#pick-title").inner_text()
    m.locator("#pick-again").click()
    assert m.locator("#pick-title").inner_text() != first
    m.locator("#pick-preferences summary").click()
    m.locator("#pick-type").select_option("movie")
    m.locator("#pick-runtime").select_option("90")
    expect(m.locator("#pick-title")).to_have_text("A Short Morning")
    expect(m.locator("#pick-caption")).to_contain_text("85 min")
    m.locator("#pick-genre").select_option("35")
    expect(m.locator("#pick-relax")).to_be_visible()
    expect(m.locator("#pick-detail")).to_be_hidden()
    expect(m.locator("#pick-summary")).to_contain_text("known runtime")
    m.locator("#pick-relax").click()
    expect(m.locator("#pick-detail")).to_be_visible()
    assert m.locator("#pick-runtime").input_value() == ""
    m.locator("#pick-genre").select_option("")
    m.locator("#pick-type").select_option("tv")
    expect(m.locator("#pick-runtime-field")).to_be_hidden()
    if "Currently watching" not in m.locator("#pick-caption").inner_text():
        m.locator("#pick-again").click()
    expect(m.locator("#pick-caption")).to_contain_text("Currently watching")
    expect(m.locator("#pick-start")).to_be_hidden()
    mobile.set_offline(True)
    m.locator("#pick-type").select_option("movie")
    m.locator("#pick-runtime").select_option("90")
    expect(m.locator("#pick-title")).to_have_text("A Short Morning")
    assert requests(mstate) == 0
    capture(m, "mobile-tonight")
    m.locator("#pick-watched").click()
    expect(m.locator("#score")).to_have_text("—")
    m.locator("#rating").focus()
    m.keyboard.press("ArrowRight")
    expect(m.locator("#score")).to_have_text("5.5")
    m.locator("#save").click()
    expect(m.locator("#editor")).to_be_hidden()
    logged = next(e for e in f["entries"](m) if e["title"] == "A Short Morning")
    assert logged["rating"] == 5.5 and logged["cinemaJournal"]["status"] == "watched"
    assert not me, me
    mobile.close()
    browser.close()
print(
    "PASS desktop/mobile discovery rotation, dismissal/undo/scopes, Explore node/context retention, bounded requests, cancellation/errors, offline Tonight/runtime/continuation and shared logging"
)
