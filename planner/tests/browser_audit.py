"""Build with planner/build.py, then run this file with Playwright Chromium installed."""
import json
import os
import re
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from tempfile import TemporaryDirectory
import secrets
import sys
from urllib.parse import parse_qs, urlparse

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
    # 버스투어 날: 시각 없는 줄('오전'·'점심'·'오후')도 '지금쯤'으로 넘어간다
    for clock, now, nxt in [("07:50", "집합", "유후인"), ("10:30", "유후인", "점심"), ("12:30", "점심", "간식"),
                            ("14:30", "히타", "다자이후"), ("17:30", "다자이후", "하카타역"), ("18:35", "하카타역", "오코노미야키")]:
        page.goto(trip + "?now=2027-02-28T" + clock)
        rows = page.locator(".nowcard .nc-row[data-open] b")
        expect(rows.nth(0)).to_contain_text(now)
        expect(rows.nth(1)).to_contain_text(nxt)
    page.goto(trip + "?now=2027-02-27T13:30")
    # 위에 복사해 둔 '지금 쓰는 도구'가 원래 도구와 같이 바뀐다
    assert page.evaluate("""async () => { const t = document.querySelector('.tools .t-go .go-mini'); t.textContent = 'QA';
        await new Promise(r => setTimeout(r, 50)); return [...document.querySelectorAll('.t-go .go-mini')].every(x => x.textContent === 'QA'); }""")
    if page.viewport_size["width"] < 640:
        # 지금·다음 일정이 아래 탭에 가리지 않고 첫 화면에 들어온다
        page.evaluate("scrollTo(0, 0)")
        rows = page.locator(".nowcard .nc-row[data-open]")
        box, bar = rows.nth(1).bounding_box(), page.locator(".tabbar").bounding_box()
        assert box["y"] + box["height"] <= bar["y"], (box, bar)
    # 마감이 하루 안으로 남아도 남은 시간이 날짜 상자를 넘지 않는다
    page.goto(trip + "?now=2027-03-01T21:30")
    when = page.locator("#brief li.dl[data-st=soon] .dl-when").first
    expect(when).to_contain_text("분")
    assert when.evaluate("e => e.scrollWidth <= e.clientWidth && [...e.children].every(c => c.scrollWidth <= c.clientWidth)")
    page.goto(trip + "?now=2027-02-27T12:10")
    expect(page.locator(".qbanner")).to_contain_text("이치란")
    page.goto(trip + "?now=2027-03-05T10:00")
    expect(page.locator(".wrapup")).to_be_visible()
    page.evaluate("localStorage.setItem('tp-lessons', JSON.stringify([{id:'q',trip:'2027-03-fukuoka',t:'QA'}]))")
    page.reload()
    expect(page.locator(".wrapup [data-wu=les]")).to_have_class(re.compile(r"\bon\b"))


def check_compact(page, base):
    """겹치거나 긴 화면: 원래 일정·날짜별 기록·상품 설명은 접혀 있고, 공금 넣는 칸이 먼저 온다."""
    trip = base + "trips/2027-03-fukuoka/"
    page.goto(trip)
    expect(page.locator("#original .oprep")).to_be_hidden()
    page.locator("#original > details > summary").click()
    expect(page.locator("#original .oprep")).to_be_visible()
    page.goto("about:blank")
    page.goto(trip + "#money")
    field = page.locator("#money [data-pool-in=card]")
    expect(field).to_be_visible()
    assert field.bounding_box()["y"] < page.locator("#money .spend-dashboard").bounding_box()["y"]
    fold = page.locator("#money .spend-fold")
    expect(fold.locator(".spend-days")).to_be_hidden()
    fold.locator("summary").click()
    field.fill("500000")
    page.locator("#money [data-pool-save=card]").click()
    page.locator("#money [data-open=tool-ex]").click()
    page.locator(".exf [name=what]").fill("라멘")
    page.locator(".exf [name=amt]").fill("1000")
    page.locator(".exf [data-payer=지훈]").click()
    page.locator(".exf [type=submit]").click()
    page.keyboard.press("Escape")
    expect(page.locator("#money .spend-settlement")).to_contain_text("지윤 → 지훈")
    expect(fold).to_have_attribute("open", "")  # 다시 그려도 펼친 상태가 남는다
    page.goto(trip + "shopping/")
    card = page.locator("article.shop").first
    expect(card.locator(".shop-add")).to_be_visible()
    expect(card.locator(".shop-buy")).to_be_hidden()
    card.locator(".shop-more summary").click()
    expect(card.locator(".shop-buy")).to_be_visible()
    card.locator(".shop-add").click()
    expect(page.locator(".ss-n")).to_have_text("1개")
    # '살 곳'은 담은 물건에만 보이고 카드 밖으로 나가지 않는다
    expect(page.locator(".shop-at:visible")).to_have_count(1)
    box, edge = card.locator(".shop-at select").bounding_box(), card.bounding_box()
    assert box["x"] + box["width"] <= edge["x"] + edge["width"], (box, edge)


def check_convenience(page, base):
    """여행 중 편의 기능: 귀국편 안내, 내 위치로 찾기, 새 여행 만들기 이어서 하기."""
    trip = base + "trips/2027-03-fukuoka/"
    card = page.locator(".nowcard")
    page.goto(trip + "?now=2027-03-03T14:30")
    expect(card).to_contain_text("지금 공항에 있어야 해요")
    page.goto(trip + "?now=2027-03-03T15:40")  # 비행기가 뜬 뒤
    expect(card).to_contain_text("귀국편")
    expect(card).not_to_contain_text("공항에 있어야")
    expect(card.locator(".nc-near")).to_have_count(0)  # 이동 중엔 대안을 권하지 않는다
    page.goto(trip + "?now=2027-03-01T13:30#brief")  # 앞 검사가 예산 탭을 남겨 둔다
    page.context.grant_permissions(["geolocation"])
    page.context.set_geolocation({"latitude": 33.5898, "longitude": 130.4207})
    card.locator(".nc-near").click()
    near = page.locator("#tool-near")
    expect(near.locator(".near-q")).to_be_hidden()  # 검색·필터는 접혀 있고 후보가 먼저 보인다
    near.locator(".near-gps").click()
    expect(near.locator(".near-where")).to_contain_text("내 위치 기준")
    expect(near.locator("ul.near li").first).to_contain_text("하카타역")
    page.context.set_geolocation({"latitude": 37.5665, "longitude": 126.978})  # 여행지에서 먼 곳
    expect(page.locator(".toast:visible")).to_contain_text("떨어져 있어요")
    expect(near.locator(".near-where")).to_contain_text("텐진 기준")
    near.locator(".near-more > summary").click()
    expect(near.locator(".near-q")).to_be_visible()
    page.context.clear_permissions()
    page.goto(base)
    page.locator("[data-open=howto]").first.click()
    page.locator("#aitrip [name=place]").fill("강릉")
    page.locator("#aitrip [name=travelers]").fill("010-1234-5678")  # 전화번호는 남기지 않는다
    page.locator("#aitrip .ai-paste").fill("{}")
    page.wait_for_function("(localStorage.getItem('tp-ai-form')||'').includes('강릉')")
    page.reload()
    page.locator("[data-open=howto]").first.click()
    expect(page.locator("#aitrip [name=place]")).to_have_value("강릉")
    expect(page.locator("#aitrip [name=travelers]")).to_have_value("")
    expect(page.locator("#aitrip .ai-paste")).to_have_value("{}")
    page.locator("#aitrip [data-ai=reset]").click()
    expect(page.locator("#aitrip [name=place]")).to_have_value("")


def check_plan_share(browser, base):
    """고친 일정이 '일행과 공유' 링크로 다른 휴대폰에 날짜별로 옮겨 간다."""
    trip = base + "trips/2027-03-fukuoka/"

    def phone():
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, reduced_motion="reduce", service_workers="block")
        ctx.route("**/*", lambda r: r.continue_() if urlparse(r.request.url).hostname == "127.0.0.1" else r.abort())
        ctx.add_init_script("navigator.share = d => { window.sharedUrl = d.url; return Promise.resolve(); }")
        page = ctx.new_page()
        page.set_default_timeout(6000)
        page.goto(trip)
        page.locator("#welcome[open] [data-close]").last.click()
        return page

    def remove(page, blk):
        page.goto(trip + "?open=" + blk)
        page.locator(f"#{blk} .ed-ctl [data-ed=del]").click()
        page.wait_for_function("id => !TPPlanDays().some(d => d.blocks.some(b => b.id === id))", arg=blk)

    def send(page, name):
        page.goto(trip + "?open=tool-sync")
        page.locator(f"[data-syncme={name}]").click()
        page.evaluate("window.sharedUrl = ''")
        page.locator("[data-sync=send]").click()
        page.wait_for_function("window.sharedUrl")
        return page.evaluate("window.sharedUrl")

    def ids(page, day):
        return page.evaluate("d => TPPlanDays()[d - 1].blocks.map(b => b.id)", day)

    def receive(page, url):
        page.goto("about:blank")
        page.goto(url)
        expect(page.locator("#sync-in")).to_be_visible()

    a, b = phone(), phone()
    remove(a, "blk-3-2")
    first = send(a, "지훈")
    receive(b, first)
    expect(b.locator(".sync-days label")).to_have_count(1)
    expect(b.locator(".sync-days input")).to_be_checked()
    b.locator("[data-sync=merge]").click()
    b.wait_for_function("!location.hash && window.TPPlanDays && !TPPlanDays()[2].blocks.some(b => b.id === 'blk-3-2')")
    assert ids(a, 3) == ids(b, 3)
    # 받은 사람이 나중에 고친 날은 체크가 꺼져 있어 덮어쓰지 않는다. 다른 날은 그대로 온다.
    remove(b, "blk-3-4")
    remove(a, "blk-4-2")
    receive(b, send(a, "지훈"))
    expect(b.locator(".sync-days input[value='3']")).not_to_be_checked()
    expect(b.locator(".sync-days input[value='4']")).to_be_checked()
    b.locator("[data-sync=merge]").click()
    b.wait_for_function("!location.hash && window.TPPlanDays && !TPPlanDays()[3].blocks.some(b => b.id === 'blk-4-2')")
    assert "blk-3-4" not in ids(b, 3)
    # 원래 일정으로 되돌린 것도 전해진다
    b.goto(trip)
    b.evaluate("""() => { const k = 'tp-ed-2027-03-fukuoka', s = JSON.parse(localStorage[k]);
        s.x = {}; s.o = {}; s.e = {}; s.t = {3: Date.now(), 4: Date.now()}; localStorage[k] = JSON.stringify(s); }""")
    receive(a, send(b, "지윤"))
    expect(a.locator(".sync-days input:checked")).to_have_count(2)
    a.locator("[data-sync=merge]").click()
    a.wait_for_function("!location.hash && window.TPPlanDays && TPPlanDays()[2].blocks.some(b => b.id === 'blk-3-2')")
    # 원래 일정이 다른 판에서 온 날은 고를 수 없다
    assert a.evaluate("""() => { const o = {e:{},x:{'blk-3-2':1},g:{3:'other'},t:{3:Date.now()}};
        const d = TPPlanShare.diff(o); return d.length === 1 && !d[0].ok && !TPPlanShare.merge(o, [3]).x['blk-3-2']; }""")
    a.context.close()
    b.context.close()


def check_ask(browser, base):
    """AI에게 묻기: 버튼 하나로 묻기 → 복사한 답 넣기 → 반영. AI 앱은 열지 않고 링크와 답만 본다."""
    trip = base + "trips/2027-03-fukuoka/"
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, reduced_motion="reduce", service_workers="block",
                              permissions=["clipboard-read", "clipboard-write"])
    ctx.route("**/*", lambda r: r.continue_() if urlparse(r.request.url).hostname == "127.0.0.1" else r.abort())
    page = ctx.new_page()
    page.set_default_timeout(6000)
    page.goto(trip)
    page.locator("#welcome[open] [data-close]").last.click()
    sheet = page.locator("#tool-ask")
    link, button = sheet.locator(".ask-open"), sheet.locator(".ask-next")
    page.locator(".askbar [name=q]").fill("3일차에 비 오면 어떻게 해?")
    page.keyboard.press("Enter")
    expect(link).to_have_text("ChatGPT로 묻기")
    url = urlparse(link.get_attribute("href"))
    prompt = parse_qs(url.query)["q"][0]
    assert url.netloc == "chatgpt.com" and prompt.startswith("3일차에 비 오면") and len(prompt) <= 2000, len(prompt)
    blocks = page.evaluate("TPPlanDays()[2].blocks.map(b => [b.id, b.place])")
    assert all(i.replace("blk-", "") + " " in prompt and name in prompt for i, name in blocks)
    with ctx.expect_page() as opened:
        link.click()
    opened.value.close()
    expect(button).to_have_text("복사한 답 넣기")
    assert "저장해 둔 후보 장소" in page.evaluate("navigator.clipboard.readText()")
    # 질문이 그대로 복사돼 있으면 답으로 읽지 않는다
    button.click()
    expect(sheet.locator(".ask-res")).to_contain_text("아직 AI의 답이 아니라")
    # 앱에 다녀오는 사이 페이지가 새로 열려도 이어진다
    page.goto(trip)
    page.locator(".ask-ret").click()
    (a, a_name), (b, b_name) = blocks[1], blocks[2]
    pinned = page.evaluate("""() => { const el = document.querySelector('.pbd-item.pinned'); return [el.dataset.id, el.querySelector('.pbd-body b').textContent]; }""")
    changes = [{"do": "del", "id": a[4:], "was": a_name}, {"do": "edit", "id": b[4:], "was": b_name, "time": "15:10-15:50", "what": "<img src=x onerror=alert(1)>"},
               {"do": "add", "day": 3, "time": "00:20", "type": "밤", "place": "QA 야식"}, {"do": "edit", "id": "3-1", "was": "전혀 다른 곳", "time": "10:00"},
               {"do": "del", "id": pinned[0], "was": pinned[1]}, {"do": "add", "day": 9, "place": "없는 날"}]
    answer = "비가 오면 이렇게 바꿔요.\n\n```json\n" + json.dumps({"trip": "2027-03-fukuoka", "changes": changes}, ensure_ascii=False) + "\n```"
    page.evaluate("t => navigator.clipboard.writeText(t)", answer)
    button.click()
    rows = sheet.locator(".ask-ch input")
    expect(rows).to_have_count(6)
    assert rows.evaluate_all("els => els.map(e => [e.checked, e.disabled])") == [[True, False]] * 3 + [[False, True], [False, False], [False, True]]
    expect(sheet.locator(".ask-ch img")).to_have_count(0)
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    before = page.evaluate("JSON.stringify(TPPlanDays())")
    expect(button).to_have_text("일정 3건 반영하기")
    button.click()
    expect(sheet).to_be_hidden()
    expect(page.locator("#day3 .pb-board")).to_contain_text("QA 야식")
    day = page.evaluate("TPPlanDays()[2].blocks")
    assert a not in [x["id"] for x in day] and day[-1]["place"] == "QA 야식"
    assert next(x for x in day if x["id"] == b)["time"] == "15:10–15:50"
    page.locator(".toast-act").click()
    page.wait_for_function("was => JSON.stringify(TPPlanDays()) === was", arg=before)
    # 첫 화면 검색창에 쓴 말이 질문으로 넘어가고, 고른 AI를 기억한다
    page.goto(trip + "?open=tool-ask")
    sheet.locator("[data-ai=claude]").click()
    page.keyboard.press("Escape")
    expect(page.locator("dialog[open]")).to_have_count(0)
    page.wait_for_function("!history.state || !history.state.tpSheet")
    page.goto(base)
    page.locator(".trip-q").fill("우산 사기 좋은 곳")
    page.locator(".gs-ask").click()
    expect(sheet.locator("[name=q]")).to_have_value("우산 사기 좋은 곳")
    expect(link).to_have_text("Claude로 묻기")
    assert link.get_attribute("href").startswith("https://claude.ai/new?q=")
    ctx.close()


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
                check_compact(page, base)
                check_convenience(page, base)
                assert not errors, errors
                ctx.close()
                print(width, scheme, "passed", flush=True)
        check_plan_share(browser, base)
        print("plan share passed", flush=True)
        check_ask(browser, base)
        print("ask passed", flush=True)
        check_password(browser)
        browser.close()
        server.shutdown()


if __name__ == "__main__":
    main()
