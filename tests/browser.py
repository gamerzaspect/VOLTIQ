"""Optional Playwright check. Uses one sample prediction."""
import os
from playwright.sync_api import sync_playwright, expect

base = os.getenv("VOLTIQ_URL", "http://127.0.0.1:8080")
with sync_playwright() as driver:
    browser = driver.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    page = browser.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("response", lambda r: errors.append(r.url) if r.status >= 400 else None)
    page.goto(base)
    expect(page.locator("#connection")).to_have_text("Simulation active", timeout=20000)
    page.click("#pause")
    expect(page.locator("#connection")).to_have_text("Paused")
    page.click("#tabs button:text('Temperature')")
    page.select_option("#window", "10")
    assert page.evaluate("Chart.getChart(document.querySelector('canvas')).data.labels.length") == 10
    with page.expect_download() as report:
        page.click("#export")
    assert "Pack 01" in report.value.path().read_text(encoding="utf-8")
    for width in [1360, 768, 390, 320]:
        page.set_viewport_size({"width": width, "height": 860})
        for key in ["overview", "telemetry", "predict", "history"]:
            page.click('nav a[href="#' + key + '"]')
            page.locator("#" + key).wait_for()
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), (width, key)
    page.click('nav a[href="#predict"]')
    page.fill("input[name=soc]", "105")
    assert not page.evaluate("document.querySelector('form').checkValidity()")
    page.click("#sample")
    page.click("form button")
    expect(page.locator("#result")).to_have_text("95.99%", timeout=20000)
    page.click('nav a[href="#history"]')
    expect(page.locator("#history tbody tr").first).to_contain_text("95.99%")
    with page.expect_download() as csv:
        page.click("#csv")
    assert "rolling_current_mean" in csv.value.path().read_text(encoding="utf-8")
    assert not errors, errors
    browser.close()
    print("Dashboard, downloads, viewport sweep and prediction passed")
