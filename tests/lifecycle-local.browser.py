"""Focused local restore/identity edge cases and final physical-size captures. No live services."""

import json
from pathlib import Path
import runpy
import shutil
from playwright.sync_api import sync_playwright, expect

HERE = Path(__file__).resolve().parent
f = runpy.run_path(str(HERE / "cloud.browser.py"))
CAPTURES = HERE.parent / "docs/phase-6a-2b/captures"
CATALOG = "https://catalog.fixture.invalid"
KEY = f["GUEST"]
entry = dict(
    id="series-fixture",
    title="My morning ritual",
    mediaType="tv",
    tmdbId=None,
    metadata=None,
    rating=None,
    added="2024-04-18",
    cinemaJournal=dict(version=1, status="planned", notes="A thought to keep."),
)
match = dict(
    tmdbId=44,
    mediaType="tv",
    metadata=dict(
        title="The Morning Line",
        releaseDate="2024-04-18",
        genres=[dict(id=18, name="Drama")],
        posterPath="/morning-rail.webp",
        backdropPath="/morning-rail.webp",
        overview="Two travelers on a morning train.",
        seasonCount=2,
        episodeCount=24,
        releaseStatus="Ended",
    ),
)


def captures(p, name):
    p.evaluate("document.fonts.ready")
    p.evaluate(
        "async()=>await Promise.all([...document.images].filter(i=>i.getBoundingClientRect().bottom>0&&i.getBoundingClientRect().top<innerHeight).map(i=>i.decode().catch(()=>{})))"
    )
    f["capture"](p, CAPTURES, name)
    assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")


with f["site"](journal=True, lifecycle=True, catalog=CATALOG) as url, sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    ctx = browser.new_context(viewport=dict(width=1440, height=960), reduced_motion="reduce")
    ctx.route("https://**/*", lambda r: r.abort())
    ctx.route(
        CATALOG + "/**",
        lambda r: r.fulfill(
            json=dict(item=match) if "/details?" in r.request.url else dict(results=[match])
        ),
    )
    ctx.route(
        "https://image.tmdb.org/**",
        lambda r: r.fulfill(
            path=str(HERE.parent / "assets/images/morning-rail.webp"), content_type="image/webp"
        ),
    )
    p = ctx.new_page()
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.goto(url)
    p.evaluate(
        "([k,e])=>localStorage.setItem(k,JSON.stringify({version:3,entries:[e]}))", [KEY, entry]
    )
    p.reload()
    p.locator("#watchlist-open").click()
    p.locator("[data-section=tv]").click()
    p.locator(".watch-action").click()
    assert f["entries"](p)[0]["cinemaJournal"]["status"] == "watching"
    assert json.loads(f["read"](p, KEY))["version"] == 4
    p.locator(".open-card").click()
    p.locator("#detail-edit").click()
    p.locator("#catalog-management summary").click()
    p.locator("#metadata-link").click()
    p.locator("#catalog-query").fill("morning")
    p.locator("#matches button").click()
    expect(p.locator("#catalog-consent")).to_be_visible()
    p.locator("#catalog-consent").check()
    captures(p, "desktop-catalog-preview")
    p.locator("#save").click()
    expect(p.locator("#editor")).to_be_hidden()
    # No empty-status dead end: the existing clear action resets the status narrowing.
    p.locator("[data-watch-state=planned]").click()
    expect(p.locator("[data-clear]")).to_be_visible()
    p.locator("[data-clear]").click()
    expect(p.locator(".open-card")).to_have_count(1)
    p.locator("[data-watch-state=watching]").click()
    captures(p, "desktop-watching")
    # Recovery round trip protects all lifecycle and metadata fields, including quota refusal.
    result = p.evaluate("""async()=>{
      const c=await import('./js/collection.js'),v=await import('./js/vault-store.js'),b=await import('./js/backup.js');
      const initial=c.snapshot().items;const backup=b.makeBackup(initial);
      const imported={...initial[0],id:'second',title:'Manual second',tmdbId:null,metadata:null};
      await v.applyImport(v.review(b.readBackup(JSON.stringify(b.makeBackup([imported])))),'merge');
      const after=c.snapshot().items;
      const report=v.recoveryReport(v.checkpoints()[0]);
      if(JSON.stringify(report.entries)!==JSON.stringify(initial))throw Error('Bad recovery');
      const preview=v.review(report);const receipt=(await v.exportCurrent(()=>{},preview.base,true)).receipt;
      await v.applyImport(preview,'restore',new Set(),receipt);
      if(JSON.stringify(c.snapshot().items)!==JSON.stringify(initial))throw Error('Restore changed fields');
      const raw=localStorage.getItem(c.STORAGE_KEY);const set=Storage.prototype.setItem;
      Storage.prototype.setItem=function(k,val){if(k===c.STORAGE_KEY)throw new DOMException('Full','QuotaExceededError');return set.call(this,k,val)};
      let refused=false;try{await v.applyImport(v.review(b.readBackup(JSON.stringify(b.makeBackup([imported])))),'merge')}catch{refused=true}finally{Storage.prototype.setItem=set}
      if(!refused||localStorage.getItem(c.STORAGE_KEY)!==raw)throw Error('Quota protection failed');
      return [backup.backupVersion,after.length];
    }""")
    assert result == [3, 2]
    # A concurrent personal edit invalidates a pending catalog correction, preserving stored bytes.
    p.locator(".open-card").click()
    p.locator("#detail-edit").click()
    p.locator("#catalog-management summary").click()
    p.locator("#metadata-refresh").click()
    expect(p.locator("#catalog-before")).to_contain_text("ready")
    f["change"](p, dict(id=entry["id"], journal=dict(notes="Concurrent thought")))
    before = f["read"](p, KEY)
    p.locator("#save").click()
    expect(p.locator("#form-error")).to_contain_text("changed")
    assert f["read"](p, KEY) == before
    p.locator("#editor [data-dismiss]").first.click()
    # Representative mobile navigation and short viewport form, with keyboard-accessible controls.
    p.set_viewport_size(dict(width=390, height=844))
    p.locator("[data-watch-state=all]").click()
    p.locator("#results").scroll_into_view_if_needed()
    captures(p, "mobile-watching")
    p.locator(".open-card").click()
    expect(p.locator("#detail-facts")).to_contain_text("24")
    p.locator("#mark-watched").click()
    expect(p.locator("#score")).to_have_text("—")
    p.locator("#rating").focus()
    p.keyboard.press("ArrowRight")
    expect(p.locator("#score")).to_have_text("5.5")
    p.locator("#rating").fill("8.5")
    p.locator("#viewed-input").fill("2024-05-01")
    p.locator("#notes-input").fill("A final scene to keep. 雪")
    captures(p, "mobile-completion")
    p.set_viewport_size(dict(width=390, height=430))
    p.locator("#save").click()
    expect(p.locator("#editor")).to_be_hidden()
    expect(p.locator("#detail-dialog")).to_be_visible()
    final = f["entries"](p)[0]
    assert (
        final["rating"] == 8.5
        and final["cinemaJournal"]["status"] == "watched"
        and final["id"] == entry["id"]
        and final["added"] == entry["added"]
    )
    assert not errors, errors
    ctx.close()
    browser.close()
print(
    "PASS guest version fence, status reset, catalog stale edit, full backup/import/recovery, quota refusal, desktop/mobile captures and short-viewport keyboard completion"
)
