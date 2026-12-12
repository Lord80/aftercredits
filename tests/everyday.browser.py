"""Focused everyday logging walkthrough. All storage and catalog traffic are isolated."""

from pathlib import Path
import re
import runpy
import shutil
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright

fixture = runpy.run_path(str(Path(__file__).with_name("cloud.browser.py")))
KEY = fixture["GUEST"]


def catalog(route, calls):
    url = urlsplit(route.request.url)
    params = parse_qs(url.query)
    calls.append(url.path)
    meta = dict(
        title="Arrival",
        releaseDate="2016-11-11",
        originalLanguage="en",
        genres=[dict(id=18, name="Drama")],
    )
    first = dict(tmdbId=71, mediaType=params["type"][0], metadata=meta)
    second = dict(
        first,
        tmdbId=72,
        metadata=dict(meta, originalTitle="到着", originalLanguage="ja", releaseDate="2016-05-02"),
    )
    if url.path == "/search":
        results = [first, first, second] if first["mediaType"] == "movie" else [first]
        data = dict(results=results)
    else:
        assert url.path == "/details"
        data = dict(item=first if params["id"] == ["71"] else second)
    route.fulfill(json=data, headers={"Access-Control-Allow-Origin": "*"})


def walkthrough(browser, url, width):
    mobile = width < 600
    ctx = browser.new_context(
        viewport=dict(width=width, height=844 if mobile else 768),
        reduced_motion="reduce" if mobile else "no-preference",
        has_touch=mobile,
    )
    calls, errors = [], []
    ctx.route("https://**/*", lambda r: r.abort())
    ctx.route("https://*.workers.dev/**", lambda r: catalog(r, calls))
    p = ctx.new_page()
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.goto(url)
    find = p.locator

    def entries():
        return p.evaluate("k=>JSON.parse(localStorage.getItem(k))?.entries || []", KEY)

    def fits():
        assert p.evaluate("""() => [document.documentElement, ...document.querySelectorAll(
            'dialog[open], dialog[open] .editor-body, dialog[open] .sheet-actions'
        )].every(el => el.scrollWidth <= el.clientWidth + 1)""")

    for section in ["tv", "movie"]:
        find(f"[data-section={section}]").click()
        expect(find(".empty-text p")).to_contain_text("Guest titles stay in this browser")
        expect(find(".empty-text p")).to_have_css("color", "rgb(25, 57, 66)")
        fits()
    find("#global-add").click()
    query, another, title = find("#catalog-query"), find("#save-another"), find("#title")
    query.fill("Arrival")
    hits = find("#matches .match")
    expect(hits).to_have_count(2)
    expect(hits.first).to_contain_text("English")
    expect(hits.last).to_contain_text("到着")
    assert calls == ["/search"]
    fits()
    assert find("#matches").evaluate("""list=>[...list.querySelectorAll('.match-hint')].every(
        hint=>hint.getBoundingClientRect().bottom <= list.getBoundingClientRect().bottom
    )""")
    hits.first.click()
    find("#rating").fill("8.5")
    find("#log-journal summary").click()
    find("#notes-input").fill("First entry only")
    find("#viewed-input").fill("2024-02-29")

    # Hold the actual guest write lock to check double submissions and resets.
    p.evaluate(
        "k=>{navigator.locks.request(k,()=>new Promise(resolve=>window.unlock=resolve))}", KEY
    )
    p.wait_for_function("!!window.unlock")
    another.click()
    expect(another).to_be_disabled()
    expect(find("#save")).to_be_disabled()
    find("#movie-form").evaluate("f=>f.requestSubmit()")
    assert not entries()
    p.evaluate("unlock()")
    expect(query).to_be_focused()
    expect(find("#log-confirmation")).to_have_text("Saved")
    expect(another).to_be_disabled()
    expect(find("#score")).to_have_text("—")
    expect(find("#picked .match")).to_have_count(0)
    for field in (query, title, find("#notes-input"), find("#viewed-input")):
        expect(field).to_have_value("")
    (first,) = entries()
    assert first["rating"] == 8.5 and first["tmdbId"] == 71
    journal = first["cinemaJournal"]
    assert journal["watchedOn"] == "2024-02-29" and journal["notes"] == "First entry only"

    query.fill("Arrival")
    hits.last.click()
    another.click()
    expect(find("#form-error")).to_contain_text("Choose your personal rating")
    expect(find("#picked")).to_contain_text("到着")
    assert entries() == [first]
    p.get_by_label("Watch later", exact=True).check()
    another.click()
    expect(query).to_be_focused()
    expect(p.get_by_label("Watch later", exact=True)).to_be_checked()
    second, saved = entries()
    assert saved == first and second["tmdbId"] == 72 and second["rating"] is None
    assert "notes" not in second["cinemaJournal"]

    find("#add-type label").last.click()
    find("#manual-mode").click()
    p.get_by_label("Currently watching", exact=True).check()
    title.fill("Night")
    another.click()
    expect(title).to_be_focused()
    expect(title).to_have_value("")
    expect(find("[name=media-type][value=tv]")).to_be_checked()
    expect(p.get_by_label("Currently watching", exact=True)).to_be_checked()
    title.fill(" NIGHT ")
    another.click()
    expect(find("#open-duplicate")).to_be_visible()
    expect(title).to_have_value(" NIGHT ")
    assert len(entries()) == 3
    title.fill("Morning")
    p.evaluate(
        """key=>{
        const set = Storage.prototype.setItem;
        Storage.prototype.setItem = function(k,v) {
            if(k === key) {
                Storage.prototype.setItem = set;
                throw new DOMException('Full','QuotaExceededError');
            }
            return set.call(this,k,v);
        };
    }""",
        KEY,
    )
    another.click()
    expect(find("#form-error")).to_contain_text("Could not save")
    expect(title).to_have_value("Morning")
    assert len(entries()) == 3
    fits()

    # Reopen at the earliest possible moment while normal Save changes routes.
    find("#editor").evaluate("""d=>d.addEventListener('close',()=>{
        document.querySelector('#global-add').click();
        window.initialFocus = document.activeElement.id;
    }, {once:true})""")
    title.press("Enter")
    p.wait_for_function("window.initialFocus !== undefined")
    assert p.evaluate("initialFocus") == "catalog-query"
    p.wait_for_url("**#/watchlist")
    expect(query).to_be_focused()
    expect(find("#save")).to_be_disabled()
    assert len(entries()) == 4 and entries()[0]["title"] == "Morning"
    find("#add-type label").first.click()
    query.fill("Arrival")
    hits.first.click()
    expect(find("#logging-existing")).to_be_visible()
    expect(another).to_be_hidden()
    p.keyboard.press("Escape")
    find("#collection-search").click()
    find("#global-query").fill("Arrival")
    expect(find("#search-catalog .search-result")).to_have_count(3)
    expect(find("#search-catalog .match-hint")).to_have_count(2)
    fits()
    p.keyboard.press("Escape")

    find("#insights-open").click()
    expect(find(".sample-label").first).to_have_text(re.compile(r".*1 watched title$"))
    expect(find(".map-key small").first).to_contain_text("1 title ·")
    find("[data-insight-tab=viewing]").click()
    expect(find("#insights-dialog")).to_contain_text("1 rating · average 8.5")
    expect(find(".rating-column:not(:disabled)")).to_have_attribute(
        "aria-label", "8.5 out of 10, 1 title"
    )
    expect(find("#insights-dialog")).to_contain_text("1 movie ·")
    fits()
    assert not errors, errors
    print(width, "passed")
    ctx.close()


if __name__ == "__main__":
    with (
        fixture["site"](
            journal=True, lifecycle=True, catalog="https://catalog.fixture.workers.dev"
        ) as url,
        sync_playwright() as pw,
    ):
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
        for width in (1366, 390):
            walkthrough(browser, url, width)
        browser.close()
