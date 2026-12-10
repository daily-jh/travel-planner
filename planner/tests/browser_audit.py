"""Build with planner/build.py, then run this file with Playwright Chromium installed."""
import os
import base64
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from tempfile import TemporaryDirectory
import secrets
import sys
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
SITE = ROOT / "_site"


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def exercise(page, base):
    page.goto(base)
    search = page.locator(".trip-q")
    search.fill("파주")
    expect(page.locator(".trips > a.trip:visible")).to_have_count(1)
    page.locator(".trips > a.trip:visible").click()
    page.locator("#welcome[open] [data-close]").last.click()
    page.locator("[data-open=find]:visible").first.click()
    page.locator(".find-q").fill("헤이리")
    result = page.locator("#find [data-find-result][data-open]").first
    target = result.get_attribute("data-open")
    result.click()
    expect(page.locator(f"#{target}")).to_be_visible()
    page.keyboard.press("Escape")
    expect(page.locator("dialog[open]")).to_have_count(0)
    page.locator(".tabbar [data-tab=plan]").click()
    route = page.locator(".route-workspace:visible").first
    route.locator(".map-load").click()
    first = route.locator(".mapopen").get_attribute("href")
    route.locator("[data-route-step='1']").click()
    assert first != route.locator(".mapopen").get_attribute("href")
    assert "output=embed" in route.locator("iframe").get_attribute("src")
    page.locator("[data-open=blk-1-1]:visible").first.click()
    page.evaluate("""() => {
        const write = Storage.prototype.setItem;
        Storage.prototype.setItem = function(key, value) {
            if (key.startsWith('tp-log-')) throw new DOMException('QA quota', 'QuotaExceededError');
            return write.call(this, key, value);
        };
    }""")
    visit = page.locator("#blk-1-1 .jr-done")
    visit.click()
    expect(visit).to_have_attribute("aria-pressed", "false")
    page.locator("#blk-1-1 input[type=file]").set_input_files(str(ROOT / "planner/brand/icon-192.png"))
    expect(page.locator("#blk-1-1 [data-pid]")).to_have_count(1)
    expect(visit).to_have_attribute("aria-pressed", "false")
    expect(page.locator("#blk-1-1 .toast")).to_contain_text("방문 기록")
    page.keyboard.press("Escape")
    # 일정 직접 고치기: 고치면 팝업 제목이 바뀌고, 실행 취소로 원래대로 돌아온다.
    original = page.locator("#blk-1-1 .sheet-h b").inner_text()
    page.locator("[data-open=blk-1-1]:visible").first.click()
    page.locator("#blk-1-1 [data-ed=edit]").click()
    page.locator("#ed-sheet [name=place]").fill("QA 고친 장소")
    page.locator("#ed-sheet [type=submit]").click()
    expect(page.locator("#blk-1-1 .sheet-h b")).to_have_text("QA 고친 장소")
    page.locator(".toast-act").click()
    expect(page.locator("#blk-1-1 .sheet-h b")).to_have_text(original)
    page.keyboard.press("Escape")
    # 일정 보드(일정 탭): 키보드로 순서를 바꾸면 첫 줄이 바뀌고, 실행 취소로 돌아온다.
    board = page.locator(".pb-board:visible").first
    names = board.locator(".pbd-item .pbd-body b").all_inner_texts()[:2]
    board.locator(".pbd-item").first.locator(".pbd-grip").focus()
    page.keyboard.press("ArrowDown")
    expect(board.locator(".pbd-item").first.locator(".pbd-body b")).to_have_text(names[1])
    page.locator(".toast-act").click()
    expect(board.locator(".pbd-item").first.locator(".pbd-body b")).to_have_text(names[0])
    # 대안·근처에서 고르기: 한 번 눌러 넣으면 일정이 하나 늘고, 실행 취소로 돌아온다.
    count = board.locator(".pbd-item").count()
    board.locator(".pbd-pick").click()
    picker = page.locator("#ed-pick")
    expect(picker.locator(".kp-tabs")).to_be_visible()
    if picker.locator("[data-kgo]").count():
        picker.locator("[data-kgo]").first.click()
        expect(board.locator(".pbd-item")).to_have_count(count + 1)
        page.locator(".toast-act").click()
        expect(board.locator(".pbd-item")).to_have_count(count)
    else:
        page.keyboard.press("Escape")
    page.locator(".tabbar [data-tab=money]").click()
    page.locator("[data-open=tool-ex]:visible").first.click()
    form = page.locator("#tool-ex form.exf")
    form.locator("[name=what]").fill("QA 교통비")
    form.locator("[name=amt]").fill("1234")
    form.locator("[type=submit]").click()
    expect(page.locator("#tool-ex .exlist")).to_contain_text("QA 교통비")
    page.reload()
    page.locator("[data-open=tool-ex]:visible").first.click()
    expect(page.locator("#tool-ex .exlist")).to_contain_text("QA 교통비")
    page.keyboard.press("Escape")
    page.locator(".tabbar [data-tab=home]").click()
    album = page.locator(".album-panel")
    log = album.evaluate("el => el.closest('dialog').id")
    page.locator(f"[data-open='{log}']:visible").first.click()
    album.locator("[data-album-mode=stack]").click()
    album.locator("[data-album-expand]").click()
    album.locator("[data-album-mode=book]").click()
    album.locator("[data-pid]").click()
    page.locator("[data-pv=del]").click()
    page.locator("[data-confirm-cancel]").click()
    expect(page.locator(".photoview")).to_be_visible()
    page.locator("[data-pv=del]").click()
    page.locator("[data-confirm-accept]").click()
    expect(album.locator("[data-pid]")).to_have_count(0)
    page.evaluate("sessionStorage.setItem('tp-view','retired-tab')")
    page.reload()
    expect(page.locator(".album-panel [data-pid]")).to_have_count(0)
    expect(page.locator(".tabbar [aria-current=page]")).to_have_attribute("data-tab", "home")



def exercise_day3_layers(page, base):
    """Test the actual four-layer map and shared shop filters on each viewport."""
    page.goto(base + "trips/2027-03-fukuoka/#day3")
    welcome = page.locator("#welcome[open] [data-close]")
    if welcome.count():
        welcome.last.click()
    page.locator(".tabbar [data-tab=places]").click()
    shops = page.locator("#shops")
    fold = shops.locator(".sh-fold")
    if not fold.evaluate("el => el.open"):
        fold.locator("summary").first.click()
    map_fold = shops.locator(".sh-map")
    if not map_fold.evaluate("el => el.open"):
        map_fold.locator("summary").first.click()
    shops.locator("[data-shv='3']").click()
    panel = shops.locator("[data-shm='3'] .is-layered")
    expect(panel).to_be_visible()
    stack = panel.locator(".sm-layer-stack")
    expect(stack.locator(":scope > .sm-stack-layer")).to_have_count(4)
    box = stack.bounding_box()
    assert abs(box["width"] / box["height"] - 16/9) < 0.04, box
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    assert page.evaluate("""async () => {
        const img = new Image();
        img.src = 'fukuoka-day3-basemap.png';
        await img.decode();
        return img.naturalWidth === 2720 && img.naturalHeight === 1530;
    }""")
    for kind in ("routes", "landmarks"):
        toggle = panel.locator(f"[data-smlayer='{kind}']")
        layer = stack.locator(f".sm-stack-{kind}")
        expect(layer).to_be_visible()
        toggle.uncheck()
        expect(layer).to_be_hidden()
        toggle.check()
        expect(layer).to_be_visible()
    required = panel.locator("[data-smlayer='required-only']")
    pins = stack.locator(".sm-stack-pins .sm-pin")
    expect(pins).to_have_count(16)
    expect(page.locator("dialog[id^='shop-']")).to_have_count(24)
    required.check()
    expect(stack.locator(".sm-pin.sm-extra:visible")).to_have_count(0)
    assert stack.locator(".sm-pin.sm-essential:visible").count() > 0
    expect(shops.locator("[data-shfilter]")).to_have_value("1")
    pin = stack.locator(".sm-pin.sm-essential:visible").last
    target = pin.get_attribute("data-open")
    pin.focus()
    page.keyboard.press("Enter")
    expect(page.locator(f"#{target}")).to_be_visible()
    page.keyboard.press("Escape")
    required.uncheck()
    expect(shops.locator("[data-shfilter]")).to_have_value("all")
    expect(stack.locator(".sm-pin:visible")).to_have_count(16)
    # Pointer target on topmost visible pin also opens the existing shop detail.
    pin = stack.locator(".sm-pin:visible").last
    target = pin.get_attribute("data-open")
    pin.locator(".sm-tag").click()
    expect(page.locator(f"#{target}")).to_be_visible()
    page.keyboard.press("Escape")
    shops.locator("[data-shv='2']").click()
    day2 = shops.locator("[data-shm='2']")
    expect(day2).to_be_visible()
    expect(day2.locator(".sm-stack-layer")).to_have_count(0)
    expect(day2.locator("svg[aria-label='유후인 여행 안내도']")).to_be_visible()
    tiles = day2.locator("svg[aria-label='유후인 여행 안내도'] image[data-gsi-src]")
    assert tiles.count() > 0
    expect(tiles.first).to_have_attribute("href", tiles.first.get_attribute("data-gsi-src"))
    expect(day2.locator(".sm-panel").filter(has=day2.locator("svg[aria-label='유후인 여행 안내도']")).locator(".sm-tile-status")).to_contain_text("실제 지형")


def check_password(browser):
    # Encrypt one disposable page with the same generator used by Pages.
    sys.path.insert(0, str(ROOT / "planner"))
    import lock
    with TemporaryDirectory() as tmp:
        root = Path(tmp)
        (root / "index.html").write_text("<!doctype html><h1>QA unlocked</h1>")
        password = secrets.token_urlsafe(20)
        previous = lock.OUT
        try:
            lock.OUT = tmp
            lock.lock_pages(lock.derive(password), "")
        finally:
            lock.OUT = previous
        with ThreadingHTTPServer(("127.0.0.1", 0), partial(Handler, directory=root)) as server:
            Thread(target=server.serve_forever, daemon=True).start()
            page = browser.new_page()
            url = f"http://127.0.0.1:{server.server_port}/"
            page.goto(url)
            page.locator("#pw").fill("incorrect")
            page.locator("#go").click()
            expect(page.locator("#err")).to_contain_text("맞지")
            page.locator("#pw").fill(password)
            page.locator("#go").click()
            expect(page.locator("h1")).to_have_text("QA unlocked")
            page.reload()
            expect(page.locator("h1")).to_have_text("QA unlocked")
            page.goto(url + "?lock")
            expect(page.locator("#pw")).to_be_visible()
            page.close()
            server.shutdown()


def main():
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Handler, directory=SITE)) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        base = f"http://127.0.0.1:{server.server_port}/"
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        for width, height in [(390, 844), (820, 1180), (1440, 900)]:
            for scheme in ["light", "dark"]:
                ctx = browser.new_context(viewport={"width": width, "height": height}, color_scheme=scheme,
                                          has_touch=width < 1000, reduced_motion="reduce", service_workers="block")
                # Test local pages without external network dependencies. Return a
                # valid tiny PNG only for GSI tile requests, so the production
                # load/error handlers exercise the success path rather than removing
                # every tile merely because the audit blocks external requests.
                gsi_requests = []
                tile_png = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP48OEDAAWkAtFabOJuAAAAAElFTkSuQmCC")
                def route_request(r):
                    url = urlparse(r.request.url)
                    if url.hostname == "127.0.0.1":
                        r.continue_()
                    elif url.hostname == "cyberjapandata.gsi.go.jp" and url.path.startswith("/xyz/pale/"):
                        gsi_requests.append(r.request.url)
                        r.fulfill(status=200, content_type="image/png", body=tile_png)
                    else:
                        r.abort()
                ctx.route("**/*", route_request)
                page = ctx.new_page()
                page.set_default_timeout(6000)
                errors = []
                page.on("pageerror", lambda e: errors.append(str(e)))
                for slug in [""] + sorted(p.parent.name for p in (ROOT / "trips").glob("*/trip.json")):
                    page.goto(base + (f"trips/{slug}/" if slug else ""))
                    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), (width, slug)
                    assert page.evaluate("matchMedia('(prefers-color-scheme: dark)').matches") == (scheme == "dark")
                    url = page.locator('meta[property="og:image"]').get_attribute("content")
                    assert (SITE / url.split("/travel-planner/")[-1]).is_file(), url
                exercise(page, base)
                exercise_day3_layers(page, base)
                assert gsi_requests, "GSI tile request missing"
                assert not errors, errors
                ctx.close()
                print(width, scheme, "passed", flush=True)
        check_password(browser)
        browser.close()
        server.shutdown()


if __name__ == "__main__":
    main()
