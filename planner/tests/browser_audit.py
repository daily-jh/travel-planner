"""Build with planner/build.py, then run this file with Playwright Chromium installed."""
import os
import re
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
    route.scroll_into_view_if_needed()
    # 지도는 화면에 들어오면 저절로 불러온다 (단추는 IntersectionObserver가 없을 때만 남음)
    expect(route.locator(".mapbox")).not_to_have_class(re.compile(r"\bidle\b"))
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


def check_phases(page, base):
    """출발 전·여행 중·다녀온 뒤 여행 홈: 때에 맞는 카드만 보인다."""
    trip = base + "trips/2027-03-fukuoka/"
    page.goto(trip + "?now=2027-02-20T10:00")
    expect(page.locator("#brief .dlcard li.dl.k-do:visible").first).to_be_visible()
    expect(page.locator(".wrapup")).to_be_hidden()
    page.goto(trip + "?now=2027-02-27T13:30")
    expect(page.locator("#brief > :first-child")).to_have_class(re.compile("nowcard"))
    expect(page.locator(".qbanner")).to_be_hidden()  # 급한 일정이 없으면 빈 띠도 없다
    expect(page.locator("#brief li.dl.k-do:visible")).to_have_count(0)
    page.goto(trip + "?now=2027-02-27T12:10")
    expect(page.locator(".qbanner")).to_contain_text("이치란")
    page.goto(trip + "?now=2027-03-05T10:00")
    expect(page.locator(".wrapup")).to_be_visible()
    page.evaluate("localStorage.setItem('tp-lessons', JSON.stringify([{id:'q',trip:'2027-03-fukuoka',t:'QA'}]))")
    page.reload()
    expect(page.locator(".wrapup [data-wu=les]")).to_have_class(re.compile(r"\bon\b"))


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
                ctx.route("**/*", lambda r: r.continue_() if urlparse(r.request.url).hostname == "127.0.0.1" else r.abort())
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
                check_phases(page, base)
                assert not errors, errors
                ctx.close()
                print(width, scheme, "passed", flush=True)
        check_password(browser)
        browser.close()
        server.shutdown()


if __name__ == "__main__":
    main()
