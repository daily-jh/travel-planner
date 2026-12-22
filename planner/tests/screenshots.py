"""PR 검토용 화면 미리보기. planner/build.py 다음에 Playwright Chromium으로 실행해요.

_site/를 띄워 첫 화면과 여행마다 탭 5개를 휴대폰(390)·넓은 화면(1280), 밝은·어두운 화면으로 찍어
shots/에 저장해요. 바깥 요청(지도·날씨·환율)은 막아서 화면이 매번 같아요.
"""
import json
import os
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
SITE = ROOT / "_site"
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "shots")
TABS = ["home", "plan", "places", "prep", "money"]
# 미리 보는 날짜를 고정해 D-day·지금 카드가 매번 같게 보여요.
NOW = os.getenv("SHOT_NOW", "")
EXT = os.getenv("SHOT_EXT", "png")  # jpg면 용량이 작아요


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def close_welcome(page):
    btn = page.locator("#welcome[open] [data-close]")
    if btn.count():
        btn.last.click()
        page.wait_for_timeout(300)


def eager(page):
    """loading=lazy 그림도 전체 화면 사진에 나오게 미리 받아 둬요."""
    page.evaluate("document.querySelectorAll('img[loading=lazy]').forEach(i=>i.loading='eager')")
    h = page.evaluate("document.documentElement.scrollHeight")
    for y in range(0, h, 700):
        page.evaluate(f"scrollTo(0,{y})")
        page.wait_for_timeout(60)
    page.evaluate("scrollTo(0,0)")
    page.wait_for_load_state("networkidle")
    page.wait_for_timeout(500)


def shot(page, name, full=True):
    page.screenshot(path=str(OUT / f"{name}.{EXT}"), full_page=full, **({"quality": 60} if EXT == "jpg" else {}))


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    slugs = sorted(p.parent.name for p in (ROOT / "trips").glob("*/trip.json"))
    only = os.getenv("SHOT_TRIPS")
    if only:
        slugs = [s for s in slugs if s in only.split(",")]
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Handler, directory=SITE)) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        base = f"http://127.0.0.1:{server.server_port}/"
        browser = pw.chromium.launch()
        for width, height, tag in [(390, 844, "m"), (1280, 860, "w")]:
            for scheme in ["light", "dark"]:
                if tag == "w" and scheme == "dark":
                    continue
                ctx = browser.new_context(viewport={"width": width, "height": height}, color_scheme=scheme,
                                          device_scale_factor=int(os.getenv("SHOT_SCALE", "2")) if tag == "m" else 1, has_touch=tag == "m",
                                          reduced_motion="reduce", service_workers="block", locale="ko-KR",
                                          timezone_id="Asia/Seoul")
                ctx.route("**/*", lambda r: r.continue_() if urlparse(r.request.url).hostname == "127.0.0.1" else r.abort())
                # 첫 방문 안내 팝업은 미리 본 것으로 둬요 (화면을 가리지 않게)
                ctx.add_init_script("""try{for(const s of %s)localStorage.setItem('tp-welcome-'+s,'1')}catch(e){}""" % json.dumps(slugs))
                page = ctx.new_page()
                page.set_default_timeout(8000)
                q = f"?now={NOW}" if NOW else ""
                page.goto(base + q)
                eager(page)
                shot(page, f"index-{tag}-{scheme}")
                # 첫 화면 검색: 여행 안 장소까지 찾는 모습
                page.locator(".trip-q").fill("라멘")
                page.wait_for_timeout(400)
                page.evaluate("scrollTo(0,0)")
                shot(page, f"index-search-{tag}-{scheme}", full=False)
                page.locator(".trip-q").fill("")
                for slug in slugs:
                    page.goto(base + f"trips/{slug}/" + q)
                    eager(page)
                    close_welcome(page)
                    for tab in TABS:
                        b = page.locator(f".tabbar [data-tab={tab}]")
                        if not b.count():
                            continue
                        b.click(force=True)
                        page.wait_for_timeout(400)
                        page.evaluate("scrollTo(0,0)")
                        shot(page, f"{slug}-{tab}-{tag}-{scheme}")
                    print(width, scheme, slug, flush=True)
                if tag == "m" and scheme == "light" and slugs:
                    # 첫 화면 검색 결과를 눌렀을 때: 그 팝업(?open=)이나 여행 안 찾기(?find=)가 바로 열려요
                    page.goto(base + f"trips/{slugs[-1]}/?open=blk-1-2")
                    page.wait_for_timeout(900)
                    shot(page, "deeplink-open", full=False)
                    page.goto(base + f"trips/{slugs[-1]}/?find=" + "카페")
                    page.wait_for_timeout(900)
                    shot(page, "deeplink-find", full=False)
                ctx.close()
        browser.close()
        server.shutdown()


if __name__ == "__main__":
    main()
