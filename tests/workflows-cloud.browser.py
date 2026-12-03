"""Two disposable accounts/devices: corrections, private search, status and offline queue."""

import json
from pathlib import Path
import runpy
import shutil
from playwright.sync_api import sync_playwright, expect

f = runpy.run_path(str(Path(__file__).with_name("cloud.browser.py")))
with f["stack"]() as s, f["site"](journal=True) as url, sync_playwright() as pw:
    s["sql"]("update aftercredits_private.journal_rollout set enabled=true where singleton")
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    a, pa, wire, ea = f["device"](browser, url, s)
    b, pb, _, eb = f["device"](browser, url, s)
    email, password, uid = s["users"][0]
    key = f"aftercredits.cloud.v1.{f['HOST']}.{uid}.archive"
    for p in [pa, pb]:
        f["login"](p, email, password)
        f["signed_in"](p, uid)
        f["synced"](p)
        p.locator("#library-open").click()
    id_ = f["change"](
        pa,
        dict(
            title="Private morning",
            mediaType="movie",
            rating=8.5,
            journal=dict(
                status="watched", favorite=True, watchedOn="2024-02-29", notes="Original thought"
            ),
        ),
    )
    f["force"](pa)
    f["force"](pb)
    original = f["entries"](pa)[0]
    # Independent backup reminders must not change a synchronized account's global status.
    status = f"aftercredits.cloud.v1.{f['HOST']}.{uid}.aftercredits.vault.status.v1"
    pa.evaluate(
        "k=>localStorage.setItem(k,JSON.stringify({exportedAt:null,changes:8,dismissedAt:0}))",
        status,
    )
    pa.reload()
    expect(pa.locator("#save-status")).to_have_attribute("data-state", "saved")
    expect(pa.locator("#vault-open")).to_have_accessible_name("Data & backup")
    assert pa.locator("#vault-open").evaluate("e=>getComputedStyle(e,'::after').content") in [
        "none",
        "normal",
    ]
    pa.locator("#vault-open").click()
    expect(pa.locator("#vault-reminder")).to_contain_text("independent backup")
    pa.locator("#library-open").click()
    pa.evaluate("navigator.serviceWorker.ready")
    pa.reload()
    pa.wait_for_function("!!navigator.serviceWorker.controller")
    a.set_offline(True)
    pa.reload(wait_until="domcontentloaded")
    pa.locator("#collection-search").click()
    pa.locator("#global-query").fill("private")
    expect(pa.locator("#search-local .search-result")).to_have_count(1)
    pa.locator("#search-local").get_by_role("button", name="View title").click()
    pa.locator("#detail-edit").click()
    pa.get_by_label("Watch later", exact=True).check()
    pa.locator("#status-consent").check()
    pa.locator("#save").click()
    expect(pa.locator("#editor")).to_be_hidden()
    expect(pa.locator("#save-status")).to_have_attribute("data-state", "offline")
    expect(pa.locator("#save-status")).not_to_contain_text("All changes saved")
    assert json.loads(f["read"](pa, key))["pending"]
    # Another device changes notes while this status correction is still offline.
    f["change"](pb, dict(id=id_, journal=dict(notes="A second-device thought")))
    f["force"](pb)
    a.set_offline(False)
    f["force"](pa)
    f["force"](pb)
    for p in [pa, pb]:
        current = f["entries"](p)[0]
        assert current["id"] == id_ and current["added"] == original["added"]
        assert current["rating"] is None and current["cinemaJournal"] == dict(
            version=1, status="planned", favorite=False, notes="A second-device thought"
        )
        expect(p.locator("#save-status")).to_have_attribute("data-state", "saved")
    # A held RPC cannot be described as synchronized while a new logging save is queued.
    pa.locator("#library-open").click()
    pa.evaluate(
        "window.baseFetch=fetch;window.fetch=(u,o)=>String(u).includes('/rest/')?new Promise((resolve,reject)=>{window.held=true;o.signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')))}):baseFetch(u,o)"
    )
    pa.locator("#collection-search").click()
    pa.locator("#global-query").fill("private")
    pa.locator("#search-local").get_by_role("button", name="Mark as watched").click()
    expect(pa.locator("#score")).to_have_text("—")
    pa.locator("#rating").fill("9.5")
    pa.locator("#save").click()
    expect(pa.locator("#editor")).to_be_hidden()
    expect(pa.locator("#save-status")).to_have_attribute("data-state", "saving")
    assert json.loads(f["read"](pa, key))["pending"]
    pa.evaluate("window.fetch=window.baseFetch")
    a.set_offline(True)
    a.set_offline(False)
    f["force"](pa)
    f["force"](pb)
    current = f["entries"](pb)[0]
    assert (
        current["rating"] == 9.5
        and current["cinemaJournal"]["status"] == "watched"
        and "watchedOn" not in current["cinemaJournal"]
    )
    # Switch the session from another tab while private results are visible.
    pa.locator("#library-open").click()
    pa.locator("#collection-search").click()
    pa.locator("#global-query").fill("private")
    expect(pa.locator("#search-local .search-result")).to_have_count(1)
    tab = a.new_page()
    tab.goto(url)
    f["signout"](tab)
    pa.wait_for_function("async()=>!(await import('./js/cloud/scope.js')).owner")
    expect(pa.locator("#global-search")).to_have_count(0)
    other, pw2, uid2 = s["users"][1]
    f["login"](pa, other, pw2)
    f["signed_in"](pa, uid2)
    f["synced"](pa)
    pa.locator("#library-open").click()
    pa.locator("#collection-search").click()
    pa.locator("#global-query").fill("private")
    expect(pa.locator("#search-local .search-result")).to_have_count(0)
    assert not f["entries"](pa) and len(f["entries"](pb)) == 1
    assert not ea + eb, ea + eb
    a.close()
    b.close()
    browser.close()
print(
    "Passed isolated two-device status/notes/rating synchronization, backup indicator independence, offline queues and cross-account search isolation."
)
