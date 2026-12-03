"""Exercise a previous release -> current service-worker upgrade on one disposable origin.
Pass a checkout of a configured earlier release as the first argument.
"""

from page_navigation import library

import json
import re
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import shutil
import sys
from threading import Thread
from playwright.sync_api import expect, sync_playwright

BASE = Path(sys.argv[1]).resolve()
ROOT = Path(__file__).resolve().parents[1]
release = [BASE]
prior_release = re.search(r"cachePrefix\s*\+\s*'([^']+)'", (BASE / "offline.js").read_text())[1]
next_release = re.search(r"cachePrefix\s*\+\s*'([^']+)'", (ROOT / "offline.js").read_text())[1]
assert prior_release != next_release


class Fixture(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(release[0]), **kwargs)

    def log_message(self, *args):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_GET(self):
        if self.path == "/upgrade-check.html":
            self.send_response(200)
            self.send_header("Content-Type", "text/html")
            self.end_headers()
            self.wfile.write(b"<title>Upgrade observer</title>")
            return
        if not self.path.startswith("/aftercredits/"):
            self.send_error(404)
            return
        self.path = self.path.removeprefix("/aftercredits")
        if self.path == "/js/cloud-config.js":
            data = b"export const projectUrl='https://ac-upgrade.supabase.co',publishableKey='sb_publishable_upgrade';"
            self.send_response(200)
            self.send_header("Content-Type", "text/javascript")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
        else:
            super().do_GET()


uid = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee"
prefix = "aftercredits.cloud.v1.ac-upgrade.supabase.co."
entry = dict(
    id="vintage",
    mediaType="movie",
    tmdbId=None,
    metadata=None,
    title="Archive opening",
    rating=7.5,
    added="2020-02-19",
)
cache = dict(
    version=1,
    cursor=1,
    rows=[dict(id=entry["id"], entry=dict(entry, rating=7), revision=1)],
    order=[entry["id"]],
    pending=[dict(id=entry["id"], entry=entry)],
    flight=None,
    incoming=None,
    lastSync="2025-01-01T12:05:05Z",
)
session = dict(
    id=uid,
    email="offline@example.test",
    access="fixture",
    refresh="fixture",
    expires=0,
    linked=True,
)
with ThreadingHTTPServer(("127.0.0.1", 0), Fixture) as server, sync_playwright() as pw:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    context = browser.new_context(reduced_motion="reduce")
    context.route("https://**", lambda r: r.abort())
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    url = f"http://127.0.0.1:{server.server_port}/aftercredits/"
    urlsplit_origin = f"http://127.0.0.1:{server.server_port}"
    page.goto(url)
    page.evaluate(
        "pairs=>pairs.forEach(([k,v])=>localStorage.setItem(k,JSON.stringify(v)))",
        [[prefix + "session", session], [prefix + uid + ".archive", cache]],
    )
    page.reload()
    page.locator("[data-layout=screening]").click()
    expect(page.locator("#headline")).to_have_text(entry["title"])
    page.wait_for_function("!!navigator.serviceWorker.controller")
    assert page.evaluate("v=>caches.keys().then(keys=>keys.some(k=>k.includes(v)))", prior_release)
    page.locator("[data-layout=gallery]").click()
    page.locator("#query").fill("archive")
    page.locator("#order").select_option("highest")
    pref_key = prefix + uid + ".aftercredits.discovery.v1"
    saved = page.evaluate(
        "keys=>keys.map(k=>localStorage.getItem(k))",
        [prefix + "session", prefix + uid + ".archive", pref_key],
    )
    release[0] = ROOT
    page.evaluate("async()=>{const r=await navigator.serviceWorker.ready;await r.update()}")
    page.evaluate("""async()=>{const r=await navigator.serviceWorker.ready;
      if(!r.waiting) await new Promise((resolve,reject)=>{
        const w=r.installing;if(!w)throw Error('No pending upgrade');
        w.onstatechange=()=>{if(w.state==='installed')resolve();if(w.state==='redundant')reject(Error('Install failed'))}
      })}""")
    # Feature-specific DOM markers cannot distinguish later maintenance releases.
    # The controlled client must still receive its old module until it closes.
    assert (
        page.evaluate("fetch('./js/catalog.js').then(r=>r.text())")
        == (BASE / "js/catalog.js").read_text()
    )
    observer = context.new_page()
    observer.goto(urlsplit_origin + "/upgrade-check.html")
    observer.evaluate(
        """async scope=>{const r=await navigator.serviceWorker.getRegistration(scope), w=r.waiting;
      if(!w)throw Error('Expected the installed worker to wait for the previous client');
      window.newShell=new Promise((resolve,reject)=>{
        const timeout=setTimeout(()=>reject(Error('Upgrade never activated')),12000);
        w.onstatechange=()=>{if(w.state==='activated'){clearTimeout(timeout);resolve()}}
      })
    }""",
        url,
    )
    page.close()
    observer.evaluate("window.newShell")
    page = context.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    # The old page has released its controller. A fresh client opens the new version.
    page.goto(url)
    page.wait_for_selector("#account-open", timeout=5000)
    assert page.evaluate(
        "([old,next])=>caches.keys().then(keys=>keys.some(k=>k.includes(next))&&!keys.some(k=>k.includes(old)))",
        [prior_release, next_release],
    )
    assert (
        page.evaluate(
            "keys=>keys.map(k=>localStorage.getItem(k))",
            [prefix + "session", prefix + uid + ".archive", pref_key],
        )
        == saved
    )
    expect(page.locator("#order")).to_have_value("highest")
    expect(page.locator(".library-card")).to_have_count(1)
    context.set_offline(True)
    page.reload()
    page.locator("#account-open").click()
    expect(page.locator(".cloud-state")).to_contain_text("Offline")
    library(page)
    expect(page.locator("[data-layout=gallery]")).to_have_attribute("aria-pressed", "true")
    expect(page.locator("#query")).to_have_value("archive")
    page.locator("#filter-open").click()
    page.locator("#filter-more summary").click()
    page.locator("[name=source]").select_option("manual")
    page.locator("#discovery-form [type=submit]").click()
    page.locator(".library-card [data-action=edit]").click()
    page.locator("#increase").click()
    page.locator("#save").click()
    expect(page.locator(".library-card .score-badge")).to_contain_text("8.0")
    page.reload()
    value = page.evaluate("k=>JSON.parse(localStorage.getItem(k))", prefix + uid + ".archive")
    assert value["pending"][0]["entry"] == dict(entry, rating=8)
    assert value["rows"][0]["entry"] == dict(entry, rating=7) and not errors, errors
    expect(page.locator("#active-filters")).to_contain_text("Manual")
    page.locator("#insights-open").click()
    expect(page.locator(".atlas-heading h2").first).to_have_text("Opening chapter")
    page.keyboard.press("Escape")
    page.locator("#discover-open").click()
    expect(page.locator(".discover-empty")).to_contain_text("offline")
    page.keyboard.press("Escape")
    if "cinemaJournal" not in (BASE / "js/collection.js").read_text():
        # A genuinely old frontend must protect bytes belonging to an upgraded archive.
        release[0] = BASE
        old = browser.new_context(reduced_motion="reduce", service_workers="block")
        old.route("https://**", lambda r: r.abort())
        old_page = old.new_page()
        old_page.goto(url)
        later = dict(entry, rating=None, cinemaJournal=dict(version=1, status="planned"))
        guest_bytes = json.dumps(dict(version=3, entries=[later]))
        old_page.evaluate("v=>localStorage.setItem('aftercredits.collection.v2',v)", guest_bytes)
        old_page.reload()
        expect(old_page.locator("#storage-note")).to_be_visible()
        old_page.evaluate("""async()=>{
          await (await import('./js/collection.js')).changeMovie({
            title:'Old tab attempted edit',mediaType:'movie',rating:7
          })
        }""")
        assert (
            old_page.evaluate("localStorage.getItem('aftercredits.collection.v2')") == guest_bytes
        )
        upgraded_cache = dict(cache, version=2)
        old_page.evaluate(
            "([k,v])=>localStorage.setItem(k,v)",
            [prefix + uid + ".archive", json.dumps(upgraded_cache)],
        )
        protected = old_page.evaluate(
            """async key=>{
          try {(await import('./js/cloud/cache.js')).cacheAt(key);return false}
          catch {return true}
        }""",
            prefix + uid + ".archive",
        )
        assert protected
        assert old_page.evaluate(
            "k=>localStorage.getItem(k)", prefix + uid + ".archive"
        ) == json.dumps(upgraded_cache)
        old.close()
    browser.close()
print(
    "Passed waiting-worker isolation, full shell upgrade, scoped offline reopening, filtering, queued rating edit and preserved archive bytes."
)
