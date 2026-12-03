"""Journey adapters: focused dialogs still close with Escape; pages use navigation."""


def dismiss(page):
    if page.locator("dialog:modal").count():
        page.keyboard.press("Escape")
    elif page.locator("#library-open").count():
        page.locator("#library-open").click()
    else:
        page.keyboard.press("Escape")


def library(page):
    page.locator(
        "#library-open" if page.locator("#library-open").count() else "#account-close"
    ).click()
