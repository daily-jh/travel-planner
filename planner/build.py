"""여행 플래너 사이트 생성기.

trips/<폴더>/trip.json 을 모두 읽어서 _site/ 아래에 정적 페이지를 만든다.
  _site/index.html                  여행 목록
  _site/trips/<폴더>/index.html     여행 상세
  _site/trips/<폴더>/calendar.ics   애플·구글 캘린더용 일정
표준 라이브러리만 쓴다:  python planner/build.py
"""
import datetime as dt
import html
import json
import os
import re
import shutil
import sys
from urllib.parse import quote

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "_site")
SITE_NAME = "여행 플래너"
SITE = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "site.json"), encoding="utf-8"))
FEEDBACK = bool(SITE.get("feedback"))  # 번호는 공개 사이트에 두지 않는다: 문자 창에서 받는 사람을 직접 고른다


def asset_ver(*paths):
    """파일 내용 해시 8자리. 주소 뒤 ?v= 로 붙여 휴대폰 브라우저가 옛 스타일을 쓰지 않게 한다."""
    import hashlib
    h = hashlib.sha1()
    for p in paths:
        with open(p, "rb") as f:
            h.update(f.read())
    return h.hexdigest()[:8]


_P = os.path.dirname(os.path.abspath(__file__))
ASSET_V = {"css": asset_ver(*(os.path.join(_P, f) for f in ("style.css", "themes.json", "extras.py", "guide.py", "together.py", "seat.py", "shops.py", "ask.css", "cover.css"))),
           "js": asset_ver(*(os.path.join(_P, f) for f in ("sync.js", "edit.js", "app.js", "live.js", "deadlines.js", "guide.js", "together.js", "seat.js", "day-adjust.js", "aitrip.js", "shops.js", "ask.js")))}


def fb(subject, label="의견 보내기"):
    """누르면 장소 이름과 링크가 미리 적힌 문자 창이 열린다. 받는 사람은 보내는 사람이 연락처에서 고른다."""
    if not FEEDBACK:
        return ""
    return f'<button class="fb" type="button" data-subject="{e(subject)}">{e(label)}</button>'
WEEK = "월화수목금토일"
MODE_KO = {"transit": "대중교통", "driving": "차량", "walking": "도보"}
TYPE_CLS = {"아침": "meal", "점심": "meal", "저녁": "meal", "밤": "cafe", "카페": "cafe",
            "이동": "move", "숙소": "stay", "활동": "act", "쇼핑": "act"}
STATUS = {"sel": "선정", "alt": "대안", "off": "미배치", "exc": "배제"}
LANG_DEFAULT = {"code": "ja-JP", "name": "일본어", "icon": "あ", "taxi": "{stay}までお願いします"}


def lang(t):
    """현지 언어: 회화 탭 이름, 음성 언어, 택시 카드 문장. 없으면 일본어 (후쿠오카 여행과 같게)."""
    return {**LANG_DEFAULT, **(t.get("lang") or {})}
THEMES = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "themes.json"), encoding="utf-8"))


def fonts(themes):
    """애플 기기는 시스템 글꼴(SF·Apple SD Gothic Neo), 그 밖의 기기는 비슷한 Pretendard."""
    return ('<link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin>'
            '<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css">')


def e(s):
    return html.escape(str(s), quote=True)


def rich(s):
    """{확인 필요} → 배지, **굵게** → <b>. 나머지는 이스케이프."""
    s = e(s)
    s = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", s)
    return s.replace("{확인 필요}", '<span class="chk">확인 필요</span>')


# 지도: 해외는 구글 지도, 국내(한국)는 네이버 지도. 여행마다 render_trip·render_ics 가 MAP 을 바꾼다.
# 네이버 지도 웹 주소(map.naver.com/p/search/…)는 휴대폰에서 app.js 가 네이버 지도 앱(nmap://)으로 바꿔 연다.
MAP = {"kind": "google", "name": "구글 지도"}
KOREA = ("한국", "대한민국", "국내", "Korea", "South Korea", "KR")


def domestic(t):
    """국내 여행인지: domestic 값이 있으면 그것, 없으면 country 가 한국이면 국내."""
    if "domestic" in t:
        return bool(t["domestic"])
    return str(t.get("country", "")).strip() in KOREA


def map_kind(t):
    """trip.json map: "naver" 또는 "google". 없으면 국내는 네이버, 해외는 구글."""
    k = t.get("map") or ("naver" if domestic(t) else "google")
    return k if k in ("naver", "google") else "google"


def use_map(t):
    MAP["kind"] = map_kind(t)
    MAP["name"] = "네이버 지도" if MAP["kind"] == "naver" else "구글 지도"


def gmap(q):
    """장소 하나를 지도에서 여는 주소 (여행의 지도 종류를 따른다)."""
    if MAP["kind"] == "naver":
        return "https://map.naver.com/p/search/" + quote(q)
    return "https://www.google.com/maps/search/?api=1&query=" + quote(q)


NMAP_MODE = {"transit": "public", "driving": "car", "walking": "walk"}


def nmap_route(mode, stops):
    """네이버 지도 앱 길찾기 (좌표가 있는 경로만). 대중교통은 경유지를 못 넣어 출발→도착만, 차·도보는 경유지 5곳까지."""
    if not stops or not all(isinstance(s.get("lat"), (int, float)) and isinstance(s.get("lng"), (int, float)) for s in stops) or len(stops) < 2:
        return ""
    m = NMAP_MODE.get(mode, "public")
    pt = lambda k, s: f"{k}lat={s['lat']}&{k}lng={s['lng']}&{k}name={quote(s['label'])}"
    u = f"nmap://route/{m}?" + pt("s", stops[0]) + "&" + pt("d", stops[-1])
    if m != "public":
        for n, s in enumerate(stops[1:-1][:5], 1):
            u += "&" + pt(f"v{n}", s)
    return u


def embed(q):
    return "https://maps.google.com/maps?q=" + quote(q) + "&z=15&hl=ko&output=embed"


def dirurl(mode, stops):
    qs = [s["query"] for s in stops]
    u = ("https://www.google.com/maps/dir/?api=1&origin=" + quote(qs[0])
         + "&destination=" + quote(qs[-1]))
    if len(qs) > 2:
        u += "&waypoints=" + quote("|".join(qs[1:-1]))
    return u + "&travelmode=" + mode


def d_of(s):
    return dt.date.fromisoformat(s)


def stay_label(nights):
    """여행 길이 표기. 하루짜리는 '0박 1일'이 아니라 '당일치기'."""
    return "당일치기" if nights == 0 else f"{nights}박 {nights + 1}일"


def day_label(t, i, d):
    """'1일차 · 2/27(토)'. 보류한 여행은 날짜가 정해지지 않아 'n일차'만."""
    return f"{i}일차" if t.get("schedule_status") == "hold" else f'{i}일차 · {md(d["date"])}'


def depart_time(t):
    """첫날 첫 일정 시각(집에서 나서는 때). 출발 카운트다운의 기준."""
    for b in (t.get("days") or [{}])[0].get("blocks", []):
        m = re.match(r"\s*(\d{1,2}):(\d{2})", b.get("time", ""))
        if m:
            return f"{int(m.group(1)):02d}:{m.group(2)}"
    return "00:00"


def md(s):
    d = d_of(s)
    return f"{d.month}/{d.day}({WEEK[d.weekday()]})"


def ai_reco(c):
    """AI 추천: 구글 평점 4.6 이상이면서 리뷰 1,000개 이상이거나, 지도 메모에 '필수'가 있는 곳."""
    m = re.match(r"([\d.]+)\(([\d,]+)\)", c.get("rating") or "")
    r, n = (float(m.group(1)), int(m.group(2).replace(",", ""))) if m else (0, 0)
    why = []
    if r >= 4.6 and n >= 1000:
        why.append(f"평점 {r} · 리뷰 {n:,}개")
    if "필수" in (c.get("memo") or ""):
        why.append("지도 메모 '필수'")
    return " · ".join(why)


def pick_bar(key, ai):
    """픽 배지 자리(스크립트가 채움) + AI 추천 배지 + 픽 편집 버튼."""
    return (f'<span class="pickbar" data-pick="{e(key)}">'
            + (f'<span class="ai" title="{e(ai)}">AI 추천</span>' if ai else "")
            + '<span class="who"></span><span class="pk-edit"></span></span>')


def flags(b):
    """시간표 한 줄에서 여행자가 미리 알아야 할 표시: 예약·현금·줄서기."""
    x = plain(b.get("note", "")) + " " + plain(b.get("what", ""))
    f = []
    if "예약" in x and "예약 불가" not in x and "면세" not in x:
        f.append(("rsv", "예약"))
    if "현금" in x or "카드 불가" in x:
        f.append(("cash", "현금"))
    if "줄서기" in x or "대기" in x:
        f.append(("line", "줄서기"))
    return f


# 여행 도구를 쓰는 때에 따라 셋으로 묶는다. app.js가 출발 전·여행 중·다녀온 뒤에 맞춰 순서를 바꾼다
TOOL_GROUPS = [("prep", "떠나기 전"), ("local", "현지에서"), ("share", "함께·기록")]
TOOL_OF = {c: g for g, cs in {
    "prep": ["t-ask", "t-seat", "t-wx", "t-bag", "t-shop", "t-shz", "t-pass", "t-fx", "t-etq", "t-his"],
    "local": ["t-go", "t-taxi", "t-eat", "t-ph", "t-qr", "t-near", "t-tf", "t-coin", "t-tz", "t-sos"],
    "share": ["t-ex", "t-sync", "t-ch", "t-log", "t-mem", "t-rep", "t-cut"],
}.items() for c in cs}


def tz_gap(t):
    """여행지와 한국의 시차(분). 시차가 없으면 현지 시각 도구를 숨긴다."""
    try:
        from zoneinfo import ZoneInfo
        d = dt.datetime.fromisoformat(t["start"] + "T12:00")
        a = d.replace(tzinfo=ZoneInfo(t.get("timezone") or "Asia/Seoul")).utcoffset()
        b = d.replace(tzinfo=ZoneInfo("Asia/Seoul")).utcoffset()
        return int((a - b).total_seconds() // 60)
    except Exception:
        return 1


def phrasebook(trip_ph, country_ph):
    """여행 회화(trip.json) + 나라 공통 회화(planner/countries). 같은 분류는 합치고 같은 현지어 문장은 한 번만."""
    out, seen = [], set()
    for c in list(trip_ph or []) + list(country_ph or []):
        items = [x for x in c["items"] if x[1] not in seen]
        seen.update(x[1] for x in items)
        hit = next((o for o in out if o["cat"] == c["cat"]), None)
        if hit:
            hit["items"] += items
        elif items:
            out.append({"cat": c["cat"], "items": list(items)})
    return out


def sheet(did, title, sub, inner):
    """팝업(아래에서 올라오는 시트). data-open 버튼으로 연다."""
    return (f'<dialog class="sheet" id="{did}" aria-labelledby="{did}-t"><div class="sheet-h"><div><b id="{did}-t">{title}</b>'
            + (f'<small>{sub}</small>' if sub else "") + '</div><button class="x" type="button" data-close aria-label="닫기">✕</button></div>'
            f'<div class="sheet-b">{inner}</div></dialog>')


def plan_bs(d):
    """plan_b 는 하나(dict)거나 여러 개(list: 대안 1, 대안 2 …)."""
    pb = d.get("plan_b")
    return [x for x in (pb if isinstance(pb, list) else [pb]) if x]


def pb_name(pb):
    return (pb["label"] + " · " if pb.get("label") else "") + pb["title"]


def ed_btn(name, query="", cat="", note="", day=0, label="일정에 넣기", area="", group="", st=""):
    """대안 장소를 일정에 추가·교체하는 단추 (planner/edit.js 가 시트를 열어 주고, 보드의 '대안·근처에서 고르기'도 이 단추들을 모은다)."""
    extra = "".join(f' data-{k}="{e(v)}"' for k, v in (("area", area), ("group", group), ("st", st)) if v)
    return (f'<button type="button" class="btn ed-place" data-ed="place" data-name="{e(name)}" data-q="{e(query or name)}" '
            f'data-cat="{e(cat)}" data-note="{e(note)}" data-day="{day or ""}"{extra}>{label}</button>')


def planb_html(d, day=0):
    """플랜 B 팝업: 하루 대안 일정(6칸·장소) + 상황별 짧은 대안. 대안이 여러 개면 차례로."""
    out = ""
    for pb in plan_bs(d):
        out += f'<div class="pbday">' + (f'<span class="pb-label">{e(pb["label"])}</span>' if pb.get("label") else "") + f'<b class="pb-title">{e(pb["title"])}</b><p class="pb-when">{rich(pb.get("when", ""))}</p><table class="simple"><tbody>'
        for r in pb["simple"]:
            cls = "meal" if r["slot"] in ("아침", "점심", "저녁") else ""
            out += f'<tr class="{cls}"><td class="k">{e(r["slot"])}</td><td class="t">{e(r["time"])}</td><td>{rich(r["text"])}</td></tr>'
        out += '</tbody></table>'
        if pb.get("places"):
            out += '<div class="sub">대안 장소 · 이날 요일에 여는지 확인한 곳</div><ul class="pb-places">'
            for p in pb["places"]:
                out += (f'<li><div><b>{e(p["name"])}</b>' + (f' <small>{e(p.get("local", ""))}</small>' if p.get("local") else "")
                        + f'<p>{rich(p.get("why", ""))}</p><p class="hrs">{rich(p.get("hours", ""))}' + (f' · {rich(p["cost"])}' if p.get("cost") else "")
                        + f'</p></div><div class="pb-act"><a class="btn" href="{gmap(p.get("query") or p["name"])}" target="_blank" rel="noopener">지도</a>'
                        + ed_btn(p["name"], p.get("query"), p.get("category", ""), plain(p.get("hours", "")), day, "일정에 넣기", area=p.get("area", ""), group=pb_name(pb)) + '</div></li>')
            out += '</ul>'
        out += '</div>'
    if d.get("alternatives"):
        out += ('<div class="sub">상황별로 조금만 바꾸기</div>' if plan_bs(d) else "") + '<div class="alts">' + "".join(f'<div class="alt"><b>{e(a["when"])}</b><p>{rich(a["text"])}</p></div>' for a in d["alternatives"]) + '</div>'
    return out


BASE = SITE.get("base_url", "").rstrip("/") + "/"
MARK = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "brand", "icon.svg"), encoding="utf-8").read().strip()


def brand(up):
    """로고: 경로 점선 + 핀 심볼과 워드마크. 홈으로 가는 링크."""
    m = MARK.replace("<svg ", '<svg aria-hidden="true" width="34" height="34" ', 1)  # CSS가 늦게 붙어도(페이지 전환 중) 아이콘이 화면 가득 커지지 않게
    return f'<a class="brand" href="{up or "./"}" aria-label="{SITE_NAME} 홈">{m}<span>{SITE_NAME}</span></a>'


def head_meta(title, depth, og):
    up = "../" * depth
    og = og or {}
    url = BASE + og.get("path", "")
    img = BASE + og["image"] if og.get("image") else ""
    desc = og.get("desc", "")
    m = [f'<link rel="icon" href="{up}assets/favicon.svg" type="image/svg+xml">',
         f'<link rel="apple-touch-icon" href="{up}assets/apple-touch-icon.png">',
         f'<link rel="manifest" href="{up}assets/manifest.webmanifest">',
         '<meta name="theme-color" content="#24346b">',
         '<meta name="apple-mobile-web-app-title" content="여행 플래너">',
         f'<meta name="description" content="{e(desc)}">',
         '<meta property="og:type" content="website">', f'<meta property="og:site_name" content="{SITE_NAME}">',
         f'<meta property="og:title" content="{e(og.get("title", title))}">', f'<meta property="og:description" content="{e(desc)}">',
         f'<meta property="og:url" content="{e(url)}">', '<meta property="og:locale" content="ko_KR">',
         '<meta name="twitter:card" content="summary_large_image">']
    if img:
        m += [f'<meta property="og:image" content="{e(img)}">', '<meta property="og:image:width" content="1200">',
              '<meta property="og:image:height" content="630">', f'<meta name="twitter:image" content="{e(img)}">']
    return "\n".join(m) + "\n"


# 서버 저장(sync.js) 주소. 배포 때 저장소 변수 TRAVEL_STORE_URL 이 있으면 그것, 없으면 site.json 의 store_url.
# (ts.net 주소는 인증서 공개 기록에 이미 나와 숨길 수 없다. 서버는 사이트 비밀번호 토큰으로 막는다)
_STORE = (os.environ.get("TRAVEL_STORE_URL", "").strip() or str(SITE.get("store_url", ""))).rstrip("/")
STORE_META = (f'<meta name="tp-store" content="{html.escape(_STORE)}">\n'
              if re.fullmatch(r"https://[A-Za-z0-9.-]+(?::\d{1,5})?", _STORE) else "")

# 화면 테마(자동·밝게·어둡게) 선택을 그리기 전에 적용해 깜빡임을 막는다. 버튼과 전환은 app.js.
THEME_BOOT = ('<script>try{var t=localStorage.getItem("tp-theme");if(t==="light"||t==="dark")'
              'document.documentElement.setAttribute("data-theme",t)}catch(e){}</script>\n')
THEME_BTN = ('<button type="button" class="help theme-btn" aria-label="화면 테마: 기기 설정 따름" title="화면 테마">'
             '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="7.5" fill="none" stroke="currentColor" stroke-width="2"/>'
             '<path d="M12 4.5a7.5 7.5 0 0 1 0 15z" fill="currentColor"/></svg></button>')


def page(title, body, depth, theme="hakata", font_themes=None, og=None):
    up = "../" * depth
    return (f'<!doctype html>\n<html lang="ko">\n<meta charset="utf-8">\n'
            f'<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n'
            + head_meta(title, depth, og)
            + ('<meta name="feedback" content="on">' if FEEDBACK else "") + STORE_META + THEME_BOOT + f'<title>{e(title)}</title>\n{fonts(font_themes or [theme])}\n<link rel="stylesheet" href="{up}assets/style.css?v={ASSET_V['css']}">\n'
            f'<body class="theme-{e(theme)}">\n{body}\n<div class="toast" role="status" aria-live="polite" hidden></div><a class="totop" href="#" aria-label="맨 위로">↑</a>\n<script src="{up}assets/app.js?v={ASSET_V['js']}"></script>\n</body>\n</html>\n')


# ---------------------------------------------------------------- 비용 카드
def won(n):
    """원화 금액을 '8.3만' 처럼 짧게"""
    if n >= 10000:
        v = n / 10000
        return (f"{v:.1f}".rstrip("0").rstrip(".") if v < 100 else f"{v:,.0f}") + "만"
    return f"{round(n, -2):,.0f}"


def budget_chart(t, b):
    """1인 비용 카드 하나: 일차별로 종류를 쌓은 막대(올리거나 누르면 상세) → 날짜별 구성 → 종류별 합계·1인당·총 예산.
    숫자는 모두 costs.breakdown 한 곳에서 나와서 막대·목록·합계가 늘 같다."""
    u = b.get("unit", "")
    data = costs.breakdown(t)
    if not data:
        return ""
    top = max(r["hi"] for r in data)
    step = 10 ** (len(str(int(top))) - 1)
    step = step // 2 if top / step < 3 else step  # 눈금 3~6개
    M = -(-top // step) * step
    rate = (t.get("currency") or {}).get("fallback_krw_per_100") if u != "₩" else None
    tl, th, cats = costs.totals(t)
    used = [c[0] for c in cats]
    color = {c: f"var(--{costs.CATS[c][0]})" if c in costs.CATS else f"var(--viz-{k % 6 + 1})" for k, c in enumerate(used)}

    def rng(a, z):
        return f"{u}{a:,}" if a == z else f"{u}{a:,}~{z:,}"

    def krw(a, z):
        if not rate:
            return ""
        return f"{won(a * rate / 100)}~{won(z * rate / 100)} 원" if a != z else f"{won(a * rate / 100)} 원"

    def dot(c):
        return f'<i style="background:{color[c]}"></i>'

    out = ['<div class="card bcard"><div class="bhead"><h3>일차별 1인 비용</h3>'
           '<p class="cap"><span class="hov">막대에 마우스를 올리면</span><span class="tap">막대를 누르면</span> 무엇에 얼마 쓰는지 보여요.</p></div>'
           '<div class="sbars">']
    rows = []
    for i, r in enumerate(data):
        mid = (r["lo"] + r["hi"]) / 2
        segs = "".join(f'<span class="sg" data-cat="{e(s["cat"])}" style="flex-grow:{s["w"]:.0f};background:{color[s["cat"]]}"></span>' for s in r["segs"])
        aria = ", ".join(f'{s["cat"]} {rng(s["lo"], s["hi"])}' for s in r["segs"])
        lis = "".join(f'<li data-cat="{e(s["cat"])}">{dot(s["cat"])}<span class="c">{e(s["cat"])}</span>'
                      f'<em>{rng(s["lo"], s["hi"])}</em><span class="pct">{s["w"] / mid * 100:.0f}%</span>'
                      + (f'<small>{" · ".join(e(x["place"]) + " " + rng(x["lo"], x["hi"]) for x in s["items"])}</small>'
                         if s["cat"] not in ("음료·추가 주문", "여유분") else f'<small>{e(s["items"][0]["what"])}</small>')
                      + '</li>' for s in r["segs"])
        det = f'<div class="bt-h"><b>{e(r["label"])}</b><span>{rng(r["lo"], r["hi"])}{" · " + krw(r["lo"], r["hi"]) if rate else ""}</span></div><ul>{lis}</ul>'
        out.append(f'<button type="button" class="sbar" data-row="{i}" aria-label="{e(r["label"])} {rng(r["lo"], r["hi"])}: {e(aria)}">'
                   f'<span class="lbl">{e(r["label"])}</span><span class="track">'
                   f'<span class="band" style="left:{r["lo"] / M * 100:.2f}%;width:{max((r["hi"] - r["lo"]) / M * 100, .6):.2f}%"></span>'
                   f'<span class="stk" style="width:{mid / M * 100:.2f}%">{segs}</span></span>'
                   f'<span class="val">{rng(r["lo"], r["hi"])}</span><template>{det}</template></button>')
        orig = b["rows"][i][4] if len(b["rows"][i]) > 4 else ""
        chips = "".join(f'<span class="bk">{dot(s["cat"])}{e(s["cat"])} {rng(s["lo"], s["hi"])}</span>' for s in r["segs"])
        rows.append(f'<li data-row="{i}"><b>{e(r["label"])}</b><em>{rng(r["lo"], r["hi"])}</em>'
                    f'<span class="mini stk" aria-hidden="true">{segs}</span>'
                    f'<span class="bcs">{chips}</span><span class="pl">{rich(r["text"])}</span>'
                    f'<small>{krw(r["lo"], r["hi"]) or e(orig)}</small></li>')
    ticks = range(0, int(M) + 1, int(step))
    out.append('</div><div class="saxis" aria-hidden="true"><span></span><span class="ticks">'
               + "".join(f'<span style="left:{k / M * 100:.1f}%">{(f"{k / 1000:g}k" if k >= 1000 else k)}</span>' for k in ticks) + '</span><span></span></div>')
    out.append('<div class="viz-leg">' + "".join(f'<span>{dot(c)}{e(c)}</span>' for c in used)
               + '<span><i class="band"></i>예상 범위</span></div>')
    out.append('<h3 class="bsub">날짜별 구성</h3><ul class="bud bud2">' + "".join(rows) + '</ul>')
    # 합계: 종류별 + 1인당 + 총 예산
    n = max(len(t.get("travelers") or []), 1)
    tw = sum(c[3] for c in cats) or 1
    out.append('<div class="btot-wrap"><h3 class="bsub">합계</h3>'
               '<div class="stk all" aria-hidden="true">' + "".join(f'<span class="sg" style="flex-grow:{c[3]:.0f};background:{color[c[0]]}"></span>' for c in cats) + '</div>'
               '<ul class="bcat">' + "".join(f'<li>{dot(c)}<span>{e(c)}</span><em>{rng(lo, hi)}</em><small>{w / tw * 100:.0f}%</small></li>' for c, lo, hi, w in cats) + '</ul>'
               '<div class="btot">'
               f'<div><small>1인당</small><b>{rng(tl, th)}</b><span>{krw(tl, th)}</span></div>'
               + (f'<div class="all"><small>총 필요 예산 · {n}명</small><b>{rng(tl * n, th * n)}</b><span>{krw(tl * n, th * n)}</span></div>' if n > 1 else '')
               + '</div></div>')
    out.append(f'<p class="lead bfoot">{rich(b.get("footnote", ""))}</p>')
    out.append('<div class="btip" role="tooltip" hidden></div></div>')
    return "".join(out)


# ---------------------------------------------------------------- 여행 상세
def journey_cover(slug, t):
    """Use only the same existing image shown in the trip library."""
    lm = t.get("landmark") or {}
    art = lm.get("art")
    if art and os.path.isfile(os.path.join(ROOT, "trips", slug, art)):
        name = os.path.basename(art)
        version = asset_ver(os.path.join(ROOT, "trips", slug, art))
        return (f'<figure class="journey-cover"><img src="{e(name)}?v={version}" '
                f'alt="{e(lm.get("name", ""))} 그림" width="400" height="250" '
                f'style="view-transition-name:trip-{slug.encode().hex()}" decoding="async"></figure>')
    if os.path.isfile(os.path.join(ROOT, "trips", slug, "og.png")):
        return (f'<figure class="journey-cover"><img src="og.png" alt="" width="1200" height="630" '
                f'style="view-transition-name:trip-{slug.encode().hex()}" decoding="async"></figure>')
    return ""


def render_trip(slug, t):
    P = []
    w = P.append
    use_map(t)
    DOM = domestic(t)  # 국내 여행: 환율·면세·회화·택시 카드·현지 시각처럼 해외에서만 쓰는 도구를 숨긴다
    SH = shops.load(slug)  # 소품샵: trips/<폴더>/shops.json → 일정 동선 근처에 자동으로 붙인다 (planner/shops.py)
    SL = shops.link(t, SH) if SH else []
    G = guide.load(slug, t)  # 여행지 안내: 나라 자료(planner/countries) + 도시 자료(trips/<폴더>/guide.json)
    start, end = d_of(t["start"]), d_of(t["end"])
    nights = (end - start).days
    AI = {}
    for c in t.get("candidates", []):
        a = ai_reco(c)
        if a:
            AI[c["name"]] = a

    def ai_for(name):
        if name in AI:
            return AI[name]
        for k, v in AI.items():
            if k in name or name in k:
                return v
        return ""
    links = []
    for l in t.get("links", []):
        url = l.get("url") or gmap(l["query"])
        links.append(f'<a class="btn{" primary" if l.get("primary") else ""}" href="{e(url)}" target="_blank" rel="noopener">{e(l["label"])}</a>')
    held = t.get("schedule_status") == "hold"
    if not held:
        links.append('<a class="btn" href="calendar.ics">캘린더에 추가</a>')
    date_label = "날짜 미정 · 기존 일정 참고용" if held else f"{start:%Y.%m.%d} — {end:%m.%d}"
    countdown = '<div class="facts"><span>일정 <b>보류 · 날짜 미정</b></span></div>' if held else f'<div class="countdown" data-start="{t["start"]}" data-end="{t["end"]}" data-dep="{depart_time(t)}" aria-live="off"><span class="cd-l">출발까지</span><div class="cd-tiles"><span><b data-u="d">--</b><small>일</small></span><span><b data-u="h">--</b><small>시간</small></span><span><b data-u="m">--</b><small>분</small></span></div></div>'
    if len(t.get("travelers", [])) > 1:
        # 일정 링크 보내기와 내 기록 보내기(#sync)를 한 팝업으로 모았다
        links.append('<button class="btn" type="button" data-open="tool-sync">일행과 공유</button>')
    else:
        links.append(f'<button class="btn share" type="button" data-title="{e(t.get("short", t["title"]))} 여행 일정">일행에게 공유</button>')
    title_html = re.sub(r"\*(.+?)\*", r"<em>\1</em>", e(t["title"]))
    # 표지에는 대표 단추와 공유만 두고 나머지 링크·사실은 접는 줄로 (planner/cover.css)
    share = links.pop()
    main_link = next((l for l in links if 'class="btn primary"' in l), None)
    if main_link:
        links.remove(main_link)
    facts = "".join(f'<div><dt>{e(k)}</dt><dd>{rich(v)}</dd></div>' for k, v in t.get("facts", []))
    rows = (f'<details class="cv-row"><summary>여행 정보</summary><dl class="cv-facts">{facts}</dl></details>' if facts else "") + (
        f'<details class="cv-row"><summary>바로가기 <small>{len(links)}</small></summary><div class="cv-links">{"".join(links)}</div></details>' if links else "")
    w(f'''<header class="hero"><div class="wrap">
<div class="topbar">{brand("../../")}<a class="back" href="../../">여행 목록</a><button type="button" class="find-btn" data-open="find" aria-label="이 여행에서 찾기"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M15.5 15.5 20 20" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg></button><button type="button" class="help" data-open="welcome" aria-label="사용법">?</button>{THEME_BTN}</div>
{journey_cover(slug, t)}
<div class="eyebrow">{e(t.get("eyebrow", ""))} · {(date_label if nights or held else f"{start:%Y.%m.%d}")} · {stay_label(nights)}</div>
<h1 style="view-transition-name:trip-title-{slug.encode().hex()}">{title_html}</h1>
<p>{rich(t.get("intro", ""))}</p>
{countdown}
<div class="cta">{main_link or ""}{share}</div>
<div class="cv-rows">{rows}</div>
</div><canvas class="petals" aria-hidden="true"></canvas><div class="kenjo" aria-hidden="true"></div></header>''')
    if held:
        pass  # 보류 여행은 실시간 여행 표시를 숨긴다.
    elif t.get("stay_ja") and not domestic(t):
        w(live.quickbar(t, lang(t)["taxi"].replace("{stay}", t["stay_ja"]), t["stay"][0][1].split(" (")[0] + "까지 가 주세요"))
    else:
        w(live.quickbar(t, "", ""))
    w('<main class="wrap">')

    # 1. 시간순 일정: 메인 화면은 시간표(blocks) 그대로. 한 줄을 누르면 그 줄 팝업이 열린다
    orig = t.get("original")
    w('<section id="simple"><h2>시간순 일정</h2>'
      '<p class="lead">' + (f'{e(orig.get("by", ""))}이 짠 일정을 영업시간·휴무·동선에 맞춰 시간 순서로 놓았어요. ' if orig else '')
      + '날짜를 누르면 펼쳐지고, 한 줄을 누르면 자세히 보여요.</p><div class="days">')
    for i, d in enumerate(t["days"], 1):
        stops_count = sum(b.get("type") != "이동" for b in d["blocks"])
        moves_count = len(d["blocks"]) - stops_count
        w(f'<details class="day c-{e(d["color"])}" data-date="{d["date"]}"{" open" if i == 1 else ""}><summary class="dh"><b>{day_label(t, i, d)}</b><small>{e(d["theme"])}</small><span class="day-summary"><span>일정 {stops_count}건</span><span>이동 {moves_count}건</span></span></summary><table class="simple tl"><tbody>')
        for j, b in enumerate(d["blocks"], 1):
            m = re.match(r"\s*(\d{1,2}:\d{2})\s*[–~-]\s*(\d{1,2}:\d{2})", b["time"])
            tm = f'{m.group(1)}<small>~{m.group(2)}</small>' if m else e(b["time"])
            cls = "meal" if b["type"] in ("아침", "점심", "저녁") else ("mv" if b["type"] == "이동" else "")
            w(f'<tr class="tap {cls}" data-open="blk-{i}-{j}" tabindex="0" role="button"><td class="t">{tm}</td>'
              f'<td class="place"><span class="tag {TYPE_CLS.get(b["type"], "act")}">{e(b["type"])}</span><b class="pl">{rich(b["place"])}</b>'
              + (f'<span class="wh">{rich(b["what"])}</span>' if plain(b["what"]) else "") + '</td></tr>')
        w(f'</tbody></table><button type="button" class="day-go" data-goto="day{i}">{i}일차 지도·동선 보기</button>'
          + "".join(f'<button type="button" class="day-go pb" data-open="alt-{i}">{e(pb.get("label") or "플랜 B")} · {e(pb["title"])}</button>' for pb in plan_bs(d)) + shops.home_btn(SL, i) + '</details>')
    w('</div></section>')

    # 1-1. 일정을 짠 사람이 보낸 원래 목록 (trip.json original). 시간순 일정 바로 아래
    if orig:
        # 위 시간순 일정과 겹치므로 접어 둔다
        w(f'<section id="original"><details class="orig-fold"><summary><h2>{e(orig.get("title", "원래 일정"))}</h2><small>{e(orig.get("version", ""))} · 보낸 그대로 보기</small></summary>'
          + (f'<p class="lead">{rich(orig["note"])}</p>' if orig.get("note") else ""))
        if orig.get("prep"):
            w('<div class="card oprep"><h3>📌 준비할 것</h3><ul class="ochips">' + "".join(f'<li>{e(x)}</li>' for x in orig["prep"])
              + '</ul><button type="button" class="linkbtn" data-goto="before">출발 전 확인에서 체크하기 ›</button></div>')
        w('<div class="days odays">')
        dd = {d["date"]: (k, d) for k, d in enumerate(t["days"], 1)}
        for od in orig.get("days", []):
            k, d = dd.get(od["date"], (0, {"color": "indigo", "theme": ""}))
            w(f'<details class="day oday c-{e(d["color"])}"><summary class="dh"><b>📌 {k}일차 · {md(od["date"])}</b><small>{e(d.get("theme", ""))}</small></summary><div class="obody">')
            if od.get("lines"):
                w('<ul class="olines">' + "".join(f'<li>{e(x)}</li>' for x in od["lines"]) + '</ul>')
            for g in od.get("groups", []):
                w(f'<h4>{e(g["cat"])}</h4><ul class="oitems">' + "".join(
                    f'<li{" class=w" if len(it) > 2 else ""}><span>{e(it[0])}</span>' + (f'<em>{e(it[1])}</em>' if len(it) > 1 and it[1] else "") + '</li>'
                    for it in g["items"]) + '</ul>')
            w('</div></details>')
        w('</div></details></section>')

    # 2. 한눈에 보기
    trav = t.get("travelers", [])
    if trav:
        cfg = {"trip": slug, "travelers": trav, "supabase": {"url": SITE.get("supabase_url", ""), "key": SITE.get("supabase_anon_key", "")},
               "geo": t.get("geo"), "currency": t.get("currency"), "start": t["start"], "end": t["end"],
               "days": [{"date": d["date"], "blocks": [{"id": f"blk-{di}-{bj}", "time": b["time"], "type": b["type"], "place": plain(b["place"]), "what": plain(b["what"]), "move": plain(b.get("move", "")), "note": plain(b["note"]), "fl": [k for k, _ in flags(b)], "area": b.get("area", ""), "map_query": b.get("map_query", ""), "travel_mode": b.get("travel_mode") or (d.get("route") or {}).get("mode", "transit"), "alert": b.get("alert")} for bj, b in enumerate(d["blocks"], 1)], "alt": bool(d.get("alternatives") or d.get("plan_b")),
                        "variants": [{"name": pb_name(pb), "rows": [{"time": x.get("time", ""), "slot": x.get("slot", ""), "text": plain(x.get("text", ""))} for x in (pb.get("adjust_rows") or pb.get("simple") or [])]} for pb in plan_bs(d)]} for di, d in enumerate(t["days"], 1)],
               "budget": [[r["lo"], r["hi"]] for r in costs.breakdown(t)[:len(t["days"])]],
               "budget_unit": (t.get("budget") or {}).get("unit", ""),
               "flights": t.get("flights", []), "held": t.get("schedule_status") == "hold", "stay_ja": t.get("stay_ja", ""), "stay_query": t.get("stay_query", ""),
               "timezone": t.get("timezone", "Asia/Seoul" if DOM else "Asia/Tokyo"), "lang": lang(t)["code"],
               "map": MAP["kind"], "domestic": DOM, "default_picks": t.get("default_picks")}
        cfg.update(live.cfg_extra(t))
        if t.get("budget"):
            _tl, _th, _ = costs.totals(t)
            _n = max(len(trav), 1)
            cfg["need"] = [_tl * _n, _th * _n]  # 총 필요 예산 (현지 통화), 공금 카드에서 비교
        cfg.update(guide.cfg(t, G))
        cfg.update(together.cfg(t))
        _th = THEMES.get(t.get("theme", "hakata"), THEMES["hakata"])["light"]
        _art = (t.get("landmark") or {}).get("art")
        cfg["frame"] = {"pri": _th["pri"], "acc": _th["acc"], "pri_soft": _th["pri-soft"], "acc_soft": _th["acc-soft"],
                        "art": os.path.basename(_art) if _art and os.path.isfile(os.path.join(ROOT, "trips", slug, _art)) else "",
                        "name": t.get("short", t["title"]).replace("*", ""), "intl": not t.get("domestic"),
                        # 네컷 여행지 모티프·경로 (trip.json frames). 없으면 해외는 탑승권, 국내는 드라이브
                        "motifs": (t.get("frames") or {}).get("motifs") or (["road"] if t.get("domestic") else ["ticket"]),
                        "route": (t.get("frames") or {}).get("route") or []}
        cfg.update(comfort.cfg(t))  # 여행자 편의: 오늘 챙길 것·쉼표·다음 여행 메모
        w(f'<script type="application/json" id="trip-cfg">{json.dumps(cfg, ensure_ascii=False)}</script>')
        w('<section id="picks"><div class="card pickpanel"><div class="pp-h"><h3>우리의 픽</h3><span class="pp-store"></span></div>'
          '<p class="lead" style="margin:0 0 10px">가고 싶은 곳에 하트를 눌러 두면 누가 고른 곳인지 장소마다 보여요. '
          '<span class="ai">AI 추천</span>은 ' + ("네이버" if MAP["kind"] == "naver" else "구글") + ' 평점·리뷰 수와 지도 메모를 보고 Claude가 고른 곳이에요.</p>'
          '<div class="pp-who" role="group" aria-label="나는 누구">' + "".join(f'<button type="button" class="tone-{e(x.get("tone", "pri"))}" data-me="{e(x["name"])}">{e(x["name"])}</button>' for x in trav) + '</div>'
          '<div class="pp-actions"><button type="button" class="btn primary" data-pk="start">픽 고르기</button>'
          '<button type="button" class="btn" data-pk="save" hidden>저장</button><button type="button" class="btn" data-pk="cancel" hidden>취소</button>'
          '<button type="button" class="btn" data-open="picks-all">모아보기</button></div>'
          '<div class="pp-sum"></div></div></section>')
        w(sheet("picks-all", "우리의 픽 모아보기", "둘 다 고른 곳부터 보여요", '<div class="pk-list"></div>'))
    # 여행 도구 (트리플·완더로그·스티플에서 흔한 기능을 정적 사이트로)
    cur = {} if DOM else (t.get("currency") or {})
    sym = cur.get("symbol", "")
    city = (t.get("geo") or {}).get("city", "")
    ph = [] if DOM else (t.get("phrases") or [])
    if ph and isinstance(ph[0], list):
        ph = [{"cat": "기본", "items": ph}]
    ph = phrasebook(ph, [] if DOM else G["country"].get("phrases"))
    pk = t.get("packing") or []
    npk = sum(len(c["items"]) for c in pk)
    fx_mini = f'{sym}100 ≈ ₩{cur.get("fallback_krw_per_100", "")}' if cur else ""
    tiles = [
        ("t-wx", "tool-wx", "☀︎", "날씨", f'<small class="wx-mini">{e(city)}</small>'),
        ("t-fx", "tool-fx", e(sym or "₩"), "환율 계산", f'<small class="fx-mini">{e(fx_mini)}</small>') if cur else None,
        ("t-ph", "tool-ph", lang(t)["icon"], lang(t)["name"] + " 회화", f'<small>{sum(len(c["items"]) for c in ph)}문장 · 소리로 듣기</small>') if ph else None,
        ("t-bag", "tool-bag", "⌸", "캐리어 짐", f'<small class="bag-mini">{npk}개 챙기기</small>') if pk else None,
        ("t-ex", "tool-ex", "÷", "함께 쓴 돈", '<small class="ex-mini">기록하고 나눠요</small>'),
        ("t-go", "", "➚", "다음 장소 길찾기", f'<small class="go-mini">{MAP["name"]}로 열기</small>'),
        ("t-sos", "tool-sos", "!", "비상 연락", '<small>경찰·구급' + ('·병원' if DOM else '·영사콜센터') + '</small>') if t.get("emergency") else None,
        ("t-taxi", "", "⛟", "택시 카드", '<small>기사님께 보여 주기</small>') if t.get("stay_ja") and not DOM else None,
        ("t-log", "tool-log", "✎", "여행 기록", '<small class="log-mini">다녀온 곳·사진·한 줄</small>'),
        ("t-sync", "tool-sync", "⇄", "일행과 공유", '<small>일정 링크·내 기록 보내기</small>') if len(trav) > 1 else None,
        ("t-tz", "tool-tz", "◷", "현지 시각", f'<small class="tz-mini">{e(t.get("local_tz_note", ""))}</small>') if not DOM and tz_gap(t) else None,
    ]
    tiles += comfort.tiles(t)
    at = next((k for k, x in enumerate(tiles) if x and x[0] == "t-taxi"), len(tiles) - 1) + 1
    tiles[at:at] = live.tiles(t)
    tiles += guide.tiles(t, G)
    tiles += extras.tiles(t)
    tiles += together.tiles(t)
    tiles += seat.tiles(t)
    tiles += ask.tiles(t)
    if SL:
        tiles.append(("t-shz", "href:#shops", "⌂", "소품샵", f'<small>{len(SL)}곳 · 동선 근처</small>'))
    groups = {g: [] for g, _ in TOOL_GROUPS}
    for x in tiles:
        if not x:
            continue
        cls, did, ic, name, sub = x
        tl = groups[TOOL_OF.get(cls, "local")]
        if cls == "t-taxi":
            tl.append(f'<button type="button" class="tool {cls}" data-big="{e(lang(t)["taxi"].replace("{stay}", t["stay_ja"]))}" data-bigko="{e(t["stay"][0][1].split(" (")[0])}까지 가 주세요"><span class="ti" aria-hidden="true">{ic}</span><b>{name}</b>{sub}</button>')
            continue
        if did.startswith("href:"):
            ext = ' target="_blank" rel="noopener"' if did.startswith("href:http") else ""
            tl.append(f'<a class="tool {cls}" href="{e(did[5:])}"{ext}><span class="ti" aria-hidden="true">{ic}</span><b>{name}</b>{sub}</a>')
        elif cls == "t-go":
            tl.append(f'<a class="tool {cls}" href="{gmap(t.get("stay_query") or city)}" target="_blank" rel="noopener"><span class="ti" aria-hidden="true">{ic}</span><b>{name}</b>{sub}</a>')
        else:
            tl.append(f'<button type="button" class="tool {cls}" data-open="{did}"><span class="ti" aria-hidden="true">{ic}</span><b>{name}</b>{sub}</button>')
    # 홈 맨 위: 놓치면 안 되는 예약 + 지금 카드 + 지금 쓰는 도구 몇 개(app.js가 채움). 전체 도구 묶음은 시간순 일정·원래 일정 아래
    w('<section id="brief" class="brief-sec">' + deadlines.trip_card(slug, t) + '<div class="nowcard card" hidden></div>' + wrap_card(t) +
      '<div class="tquick" hidden><div class="tq-h"><b>지금 쓰는 도구</b><button type="button" class="linkbtn" data-goto="tools">도구 전체 보기</button></div><div class="tq-row"></div></div></section>')
    w(ask.home(t))
    w('<section id="tools" class="tools-sec"><h2>여행 도구</h2><div class="tgroups">' + "".join(
        f'<div class="tgrp" data-g="{g}"><h3>{lab}<em class="tg-now" hidden>지금</em></h3><div class="tools">' + "".join(groups[g]) + '</div></div>'
        for g, lab in TOOL_GROUPS if groups[g]) + '</div></section>')
    w(sheet("tool-wx", "날씨", e(city) + " · 지금과 여행 날짜", '<div class="wx" aria-live="polite"><p class="lead">불러오는 중이에요…</p></div><p class="lead" style="margin:12px 0 0;font-size:13px">여행이 가까워지면 예보를, 출발까지 시간이 남으면 작년 같은 날짜 자료를 보여 줘요. 다녀온 여행은 여행 당시의 과거 자료를 보여 줘요. 자료: Open-Meteo</p>'))
    if cur:
        w(sheet("tool-fx", "환율 계산", f'{e(cur.get("name", ""))} ↔ 원', f'<div class="fx" data-sym="{e(sym)}"><div class="fx-dir seg" role="group" aria-label="방향"><button type="button" data-dir="f" aria-pressed="true">{e(sym)} → ₩</button><button type="button" data-dir="k" aria-pressed="false">₩ → {e(sym)}</button></div>'
              f'<label class="fx-row"><span class="fx-from">{e(sym)}</span><input type="number" inputmode="decimal" class="fx-in" value="1000" aria-label="금액"></label>'
              f'<div class="fx-out"><span class="fx-to">₩</span> <b>-</b></div><div class="fx-quick"></div>'
              + (f'<p class="fx-tax">면세: 2026년 11월부터 가게에서는 세금 포함으로 내고, 출국할 때 공항에서 소비세 10%를 돌려받아요. 같은 가게 하루 세금 제외 {e(sym)}5,000 이상, 여권 필수예요.</p>' if t.get("country") == "일본" else "")
              + f'<p class="lead fx-rate" style="margin:12px 0 0;font-size:13px">기본값 {e(sym)}100 ≈ ₩{cur.get("fallback_krw_per_100", "")} · 실시간 환율을 불러오는 중이에요</p></div>'))
    if ph:
        # 찾기 칸 · ★ 자주 쓰는 말(모든 여행 공용, 이 휴대폰에 저장) · 분류 탭. 문장 id 는 현지어 문장 그대로 (분류가 바뀌어도 ★ 유지)
        top = ('<div class="ph-top"><input type="search" class="ph-q" placeholder="찾기 (예: 화장실, 면세, 카드)" aria-label="회화 찾기" enterkeyhint="search">'
               '<button type="button" class="ph-slow" aria-pressed="false">천천히</button></div><p class="ph-voice"></p>')
        tabs = ('<div class="seg ph-tabs" role="tablist"><button type="button" role="tab" data-cat="fav" aria-selected="false">★ 자주</button>'
                + "".join(f'<button type="button" role="tab" data-cat="{k}" aria-selected="{str(k == 0).lower()}">{e(c["cat"])}</button>' for k, c in enumerate(ph)) + '</div>')
        lists = "".join(f'<ul class="phr" data-cat="{k}" data-name="{e(c["cat"])}"{"" if k == 0 else " hidden"}>' + "".join(
            f'<li data-ph="{e(j)}"><button type="button" data-say="{e(j)}"><span class="ko">{e(ko)}</span><b lang="ja">{e(j)}</b><small>{e(r)}</small></button>'
            f'<button type="button" class="star" data-star aria-pressed="false" aria-label="자주 쓰는 말에 넣기">☆</button><button type="button" class="big" data-big="{e(j)}" data-bigko="{e(ko)}" aria-label="크게 보여주기">⤢</button></li>'
            for ko, j, r in c["items"]) + '</ul>' for k, c in enumerate(ph))
        lists += ('<ul class="phr ph-fav" data-cat="fav" hidden></ul><p class="ph-empty lead" hidden></p>'
                  '<p class="lead ph-foot">○○ 자리는 손가락으로 가리키거나 이름을 넣어 말해요. (점원)·(방송)이 붙은 말은 현지에서 듣게 되는 말이에요.</p>')
        n_ph = sum(len(c["items"]) for c in ph)
        w(sheet("tool-ph", lang(t)["name"] + " 회화", f"{n_ph}문장 · 누르면 소리로 · ☆ 모아 두기 · ⤢ 크게", top + tabs + lists))
    if pk:
        inner = ('<div class="bag-top"><div class="ring"><svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="15.5" class="bg"/><circle cx="18" cy="18" r="15.5" class="fg" pathLength="100"/></svg><b class="bag-pct">0%</b></div>'
                 '<div class="bag-filter seg" role="group"><button type="button" data-bf="all" aria-pressed="true">전체</button><button type="button" data-bf="기내" aria-pressed="false">기내</button><button type="button" data-bf="위탁" aria-pressed="false">위탁</button><button type="button" data-bf="left" aria-pressed="false">남은 것</button></div></div>'
                 + "".join(f'<div class="bag-cat"><h4>{e(c["cat"])}</h4><ul class="bag" role="group" aria-label="{e(c["cat"])}">' + "".join(
                     f'<li data-bag="{e(c["cat"])}-{n}" data-where="{e(wh)}" tabindex="0" role="checkbox" aria-checked="false"><span class="box"></span><span class="nm">{e(it)}</span><span class="wh {"cab" if wh == "기내" else "chk"}">{e(wh)}</span></li>'
                     for n, (it, wh) in enumerate(c["items"])) + '</ul></div>' for c in pk)
                 + '<form class="bag-add"><input name="it" placeholder="챙길 것 직접 추가" required><select name="wh" aria-label="기내 또는 위탁"><option>기내</option><option>위탁</option></select><button class="btn primary" type="submit">추가</button></form>'
                 '<div class="bag-mine"></div><button type="button" class="btn bag-reset">체크 모두 지우기</button>')
        w(sheet("tool-bag", "캐리어 짐 싸기", e(t.get("packing_note") or f"{start.month}월 {'초' if start.day <= 10 else '중순' if start.day <= 20 else '말'} {city} 날씨 기준") + " · 이 휴대폰에 저장돼요", inner))
    cats = ["식비", "교통", "쇼핑", "카페·간식", "입장료", "기타"]
    w(sheet("tool-ex", "함께 쓴 돈", "이 휴대폰에 저장돼요", '<form class="exf"><input name="what" placeholder="무엇에 썼나요 (예: 라멘)" required>'
            '<label class="ex-date-label">지출 날짜 <select name="expense-date" aria-label="지출 날짜"></select></label><div class="exf-cat seg" role="group" aria-label="분류">' + "".join(f'<button type="button" data-cat="{c}" aria-pressed="{str(k == 0).lower()}">{c}</button>' for k, c in enumerate(cats)) + '</div>'
            f'<div class="exf-row"><label class="fx-row sm"><span>{e(sym or "₩")}</span><input name="amt" type="number" inputmode="decimal" min="0.01" step="any" placeholder="금액" required></label>'
            '<div class="exf-who" role="group" aria-label="낸 곳">' + '<button type="button" class="tone-pool" data-payer="공금카드" aria-pressed="true">공금 카드</button><button type="button" class="tone-pool" data-payer="공금현금" aria-pressed="false">공금 현금</button>' + "".join(f'<button type="button" class="tone-{e(x.get("tone", "pri"))}" data-payer="{e(x["name"])}" aria-pressed="false">{e(x["name"])}</button>' for n, x in enumerate(trav)) + '</div></div>'
            '<div class="exf-row">' + ("" if DOM else '<button type="button" class="exf-tf" aria-pressed="false">면세로 샀어요</button>') + '<button class="btn primary" type="submit">추가</button></div></form><div class="pool" data-pool></div><div class="exsum"></div><div class="excat"></div><div class="extf"></div><ul class="exlist"></ul>'))
    w(sheet("tool-sync", "일행과 공유", "일정 링크, 또는 내 픽·지출·체크·고친 일정을 링크 하나로",
            '<ol class="steps"><li><b>내 기록 보내기</b><span>아래 버튼을 누르면 내 픽, 함께 쓴 돈, 출발 전 체크, 고친 일정이 담긴 링크가 만들어져요. 카카오톡이나 문자로 보내요.</span></li>'
            '<li><b>받은 사람이 링크 열기</b><span>링크를 열면 무엇이 들어 있는지 보여 줘요. 고친 일정은 바꿀 날짜를 고르고, 합치기를 누르면 그 휴대폰 기록과 합쳐져요.</span></li>'
            '<li><b>서로 한 번씩</b><span>둘이 한 번씩 보내면 양쪽이 같아져요. 기록은 링크 안에만 담기고 어디에도 올라가지 않아요.</span></li></ol>'
            '<div class="sync-me"></div><div class="row"><button type="button" class="btn primary" data-sync="send">내 기록 보내기</button>'
            '<button type="button" class="btn" data-sync="protect">비밀번호 걸어 보내기</button>'
            '<button type="button" class="btn" data-backup="export">여행 기록 백업</button>'
            '<label class="btn">백업 복원 <input type="file" accept=".json,application/json" data-backup="import" aria-label="여행 기록 백업 파일 선택"></label>'
            '<p class="lead">백업에는 이 기기의 지출·선택·체크·좌석 등을 담아요. 사진과 바우처는 각 도구에서 따로 관리해 주세요.</p>'
            f'<button class="btn share" type="button" data-title="{e(t.get("short", t["title"]))} 여행 일정">일정 링크만 보내기</button></div>'
            '<div class="srv" data-srv><h4>내 기기끼리 서버에 저장</h4><p class="lead srv-state" role="status" aria-live="polite"></p>'
            '<form class="srv-form" hidden><input name="url" type="url" inputmode="url" autocomplete="off" placeholder="서버 주소 (https://….ts.net:8443)" aria-label="서버 주소" required>'
            '<input name="key" type="password" autocomplete="off" placeholder="저장 키 (Tailscale 계정으로 연결되면 비워 두기)" aria-label="저장 키"><button class="btn primary" type="submit">연결</button></form>'
            '<div class="row srv-on" hidden><button type="button" class="btn" data-srv-act="now">지금 맞추기</button><button type="button" class="btn" data-srv-act="off">연결 끊기</button></div>'
            '<p class="lead">사진·바우처와 기기별 설정은 올라가지 않아요. 여행 사이트 비밀번호로 연 일행도 같은 값을 봐요.</p></div>'))
    w(sheet("find", "이 여행에서 찾기", "장소·일정·도구·준비물을 한 번에", '<label class="search"><input class="find-q" type="search" placeholder="예: 라멘, 면세, 택시, 3일차" aria-label="찾을 말" autocomplete="off" enterkeyhint="search"></label><label class="find-kind-label">검색 분류<select class="find-kind"><option value="">전체</option><option>일정</option><option>장소</option><option>후보</option><option>플랜 B</option><option>도구</option><option>준비</option><option>화면</option><option>날짜</option><option>보기</option></select></label><p class="find-count" role="status" aria-live="polite"></p><ul class="find-r" aria-label="검색 결과"></ul>'))
    w(sheet("sync-in", "기록을 받았어요", "", '<div class="sync-body"></div><div class="row"><button type="button" class="btn primary" data-sync="merge">내 기록과 합치기</button><button type="button" class="btn" data-close>나중에</button></div>'))
    w('<dialog class="photoview" aria-label="사진 보기"><img alt=""><div class="pv-bar"><button type="button" data-pv="del">삭제</button><button type="button" data-pv="close">닫기</button></div></dialog>')
    if t.get("emergency"):
        w(sheet("tool-sos", "비상 연락", "누르면 전화가 걸려요", '<ul class="sos">' + "".join(
            (f'<li><a href="tel:{e(num.replace("-", ""))}"><span>{e(nm)}</span><b>{e(num)}</b></a></li>' if any(ch.isdigit() for ch in num) else f'<li><a href="{e(t.get("emergency_link", "#"))}" target="_blank" rel="noopener"><span>{e(nm)}</span><b>{e(num)} ↗</b></a></li>')
            for nm, num in t["emergency"]) + '</ul>' + ("" if DOM else '<p class="lead" style="margin:12px 0 0;font-size:13px">여권을 잃어버리면 경찰서에서 분실 신고서를 받은 뒤 총영사관에서 여행증명서를 받아요. 여권 사진면을 휴대폰에 찍어 두면 빨라요.</p>')))
    w('<dialog class="bigshow" aria-label="크게 보여주기"><b lang="ja"></b><small></small><span>화면을 누르면 닫혀요</span></dialog>')
    w(sheet("tool-log", "여행 기록", "다녀온 곳, 한 줄 기록, 사진 · 이 휴대폰에 저장돼요", '<div class="log"></div>'))
    w(comfort.sheets(t))
    w(extras.sheets(slug, t))
    w(live.sheets(t))
    w(guide.sheets(slug, t, G))
    w(together.sheets(t))
    w(seat.sheets(t))
    w(ask.sheets(t))
    w(sheet("tool-tz", "현지 시각", e(t.get("local_tz_note", "")), '<div class="tz"><div><small>현지</small><b class="tz-local">--:--</b></div><div><small>한국</small><b class="tz-home">--:--</b></div></div>'))
    w('<section id="overview"><h2>숙소·이동·예약</h2><p class="lead">누르면 자세한 내용이 열려요.</p><div class="stack">')
    kv = lambda rows: "".join(f"<dt>{e(k)}</dt><dd>{rich(v)}</dd>" for k, v in rows)
    plain1 = lambda x: re.sub(r"\*\*|\{확인 필요\}", "", x)
    ov_chips, ov_dlgs = [], []
    stay_map = f'<div class="row"><a class="btn primary" href="{gmap(t["stay_query"])}" target="_blank" rel="noopener">숙소 {MAP["name"]}</a></div>' if t.get("stay_query") else ""
    for did, label, rows, extra in (("ov-stay", "숙소", t.get("stay", []), stay_map), ("ov-move", "이동", t.get("transport", []), "")):
        if rows:
            ov_chips.append(f'<button type="button" class="gchip ov" data-open="{did}"><span class="k">{label}</span><span class="nm">{e(plain1(rows[0][1]))}</span><small>{e(plain1(rows[1][0] + " · " + rows[1][1])) if len(rows) > 1 else ""}</small></button>')
            ov_dlgs.append(sheet(did, label, f"{len(rows)}항목", f'<dl class="kv">{kv(rows)}</dl>{extra}'))
    res = t.get("reservations") or {}
    for key, label in (("required", "예약 필수"), ("recommended", "예약 권장")):
        if res.get(key):
            did = "ov-" + key
            names = ", ".join(plain1(a) for a, _ in res[key][:3]) + (" 외" if len(res[key]) > 3 else "")
            ov_chips.append(f'<button type="button" class="gchip ov{" hot" if key == "required" else ""}" data-open="{did}"><span class="k">{label} · {len(res[key])}</span><span class="nm">{e(names)}</span><small>누르면 언제·어디서 예약하는지</small></button>')
            ov_dlgs.append(sheet(did, label, f"{len(res[key])}곳", '<table class="plain"><tbody>' + "".join(f'<tr><td class="n">{e(a)}</td><td>{rich(b)}</td></tr>' for a, b in res[key]) + "</tbody></table>"))
    w('<div class="ovchips">' + "".join(ov_chips) + "</div>" + "".join(ov_dlgs))
    if t.get("pace"):
        p = t["pace"]
        w('<div class="card"><h3>날짜별 강도·복귀 계획</h3><ul class="pace">')
        for r in p["rows"]:
            w(f'<li><b>{rich(r[0])}</b><span>{rich(r[1])}</span><small>{rich(" · ".join(r[2:-1]))}</small><em>{e(p["columns"][-1])} {rich(r[-1])}</em></li>')
        w("</ul></div>")
    if t.get("closures"):
        rows = []
        for a, b, c, st in t["closures"]:
            mark = '<td class="ok">통과</td>' if st == "ok" else '<td><span class="chk">확인 필요</span></td>'
            rows.append(f'<tr><td>{e(a)}</td><td>{e(b)}</td><td class="n">{e(c)}</td>{mark}</tr>')
        nchk = sum(1 for x in t["closures"] if x[3] != "ok")
        w(f'<button type="button" class="gchip wide" data-open="closures"><span class="nm">방문 요일 휴무 점검</span><small>{len(t["closures"])}곳 · 확인 필요 {nchk}</small></button>')
        w(sheet("closures", "방문 요일 휴무 점검", "", '<div class="scrollx"><table class="plain"><thead><tr><th>장소</th><th>휴무</th><th>방문</th><th></th></tr></thead><tbody>' + "".join(rows) + '</tbody></table></div>'))
    w("</div></section>")

    # 3. 날짜별 상세
    w('<section id="detail"><h2>날짜별 일정</h2>')
    w('<div class="daytabs" role="tablist" aria-label="날짜 고르기">' + "".join(
        f'<button type="button" role="tab" id="date-tab-{i}" aria-controls="day{i}" aria-selected="{"true" if i == 1 else "false"}" tabindex="{0 if i == 1 else -1}" class="c-{e(d["color"])}" data-pane="day{i}" data-date="{d["date"]}"><b>{i}일차</b><small>{e(d["theme"].split(" → ")[0]) if t.get("schedule_status") == "hold" else md(d["date"])}</small></button>'
        for i, d in enumerate(t["days"], 1)) + '</div>')
    for i, d in enumerate(t["days"], 1):
        r = d["route"]
        stops = r["stops"]
        w(f'<div id="day{i}" role="tabpanel" aria-labelledby="date-tab-{i}" class="daypane c-{e(d["color"])}" data-date="{d["date"]}" style="scroll-margin-top:60px"><div class="dayhead"><div class="t">{day_label(t, i, d)} {e(d["theme"])}</div><div class="s">{rich(d.get("summary", ""))}</div></div><div class="stack">')
        if r.get("mode") == "driving":
            w(f'<details class="card adjust-day" data-date="{d["date"]}" data-drive="1"><summary><b>주차 위치</b></summary><div class="adjust-parking"></div></details>')
        if stops:
            day_fb = fb(t.get("short", "") + f" {i}일차 {md(d['date'])} 동선", "이 날 의견 보내기")
            w(f'<div class="card route route-workspace" id="route-day{i}"><div class="route-heading"><h3>하루 동선</h3><span>{len(stops)}개 경유지 · {e(MODE_KO.get(r["mode"], r["mode"]))}</span></div><div class="route-list"><ol aria-label="방문 순서">')
            for n, s in enumerate(stops, 1):
                w(f'<li><a href="{gmap(s["query"])}" target="_blank" rel="noopener" data-q="{e(s["query"])}" data-label="{e(s["label"])}"{" class=on" if n == 1 else ""}><i>{n}</i>{e(s["label"])}</a></li>')
            mk = MODE_KO.get(r["mode"], r["mode"])
            nm = nmap_route(r["mode"], stops) if MAP["kind"] == "naver" else ""
            if nm:  # 네이버 지도 앱 길찾기. 앱이 없거나 컴퓨터면 구글 지도 경로로 연다
                rbtn = f'<a class="btn primary" href="{dirurl(r["mode"], stops)}" data-nmap="{e(nm)}" target="_blank" rel="noopener">네이버 지도 길찾기 ({mk})</a>'
                hint = "장소를 누르면 네이버 지도가 열려요. 아래 지도를 불러온 뒤에는 누른 장소로 지도가 바뀌어요. 길찾기는 네이버 지도 앱으로, 앱이 없으면 구글 지도로 열어요."
            elif MAP["kind"] == "naver":
                rbtn = f'<a class="btn primary" href="{dirurl(r["mode"], stops)}" target="_blank" rel="noopener">구글 지도에서 전체 경로 ({mk})</a>'
                hint = "장소를 누르면 네이버 지도가 열려요. 아래 지도를 불러온 뒤에는 누른 장소로 지도가 바뀌어요. 하루 전체 경로는 구글 지도로 열어요."
            else:
                rbtn = f'<a class="btn primary" href="{dirurl(r["mode"], stops)}" target="_blank" rel="noopener">구글 지도에서 경로 보기 ({mk})</a>'
                hint = "장소를 누르면 구글 지도 앱이 열려요. 아래 지도를 불러온 뒤에는 누른 장소로 지도가 바뀌어요."
            w('</ol><div class="row route-actions">' + rbtn + day_fb + '</div>'
              '<p class="hint">장소를 선택하면 화면 안 구글 지도에서 위치를 확인할 수 있어요. 외부 지도와 전체 길찾기는 별도 버튼을 이용하세요. 실제 이동시간은 지도 앱에서 확인해 주세요.</p></div>'
              f'<div class="route-preview"><div class="route-selection"><span class="route-position" role="status">1 / {len(stops)}</span><div class="route-step" hidden><button type="button" data-route-step="-1" aria-label="이전 장소">‹</button><button type="button" data-route-step="1" aria-label="다음 장소">›</button></div></div>'
              f'<div class="mapbox idle" tabindex="-1"><iframe loading="lazy" referrerpolicy="no-referrer-when-downgrade" title="{i}일차 지도" data-src="{embed(stops[0]["query"])}"></iframe>'
              '<button type="button" class="map-load"><b>지도 불러오기</b><small>선택한 장소의 위치를 화면 안에서 확인해요.</small></button>'
              f'<div class="mapcap">지도: <b>{e(stops[0]["label"])}</b></div></div>'
              f'<a class="btn mapopen" href="{gmap(stops[0]["query"])}" target="_blank" rel="noopener">{MAP["name"]}에서 선택 장소 열기 ↗</a>'
              '<p class="route-map-note">지도 미리보기는 구글 검색 지도예요. 경로 안내·교통 상황은 외부 지도에서 확인하세요.</p></div></div>')
        # 하루 동선 지도(구글 임베드)는 일정 보드 위에 둔다. PR #66에서 보드가 지도 위로 올라가 지도가 화면 아래로 밀렸었다.
        w(f'<div class="pb-board" data-day="{i}" hidden></div>')
        w('<div class="card" style="padding:6px 12px"><table class="blocks"><thead><tr><th>시간</th><th>구분</th><th>장소</th><th>내용</th><th>이동·소요</th><th>비고</th></tr></thead><tbody>')
        pl_ids = {p["name"]: f"pl-{i}-{n}" for n, p in enumerate(d.get("places", []), 1)}
        blk_dlgs = []
        for j, b in enumerate(d["blocks"], 1):
            bid = f"blk-{i}-{j}"
            pname = plain(b["place"])
            pid = next((v for k, v in pl_ids.items() if k in pname or (pname and pname.split()[0] in k)), "")
            w(f'<tr class="tap" data-open="{bid}" tabindex="0"><td class="time">{e(b["time"])}</td><td class="cat"><span class="tag {TYPE_CLS.get(b["type"], "act")}">{e(b["type"])}</span></td>'
              f'<td class="place">{rich(b["place"])}{"".join(f"<span class=\'fl {k}\'>{v}</span>" for k, v in flags(b))}{live.alert_badge(b)}{shops.block_near(SL, i, bid, pname, b.get("id"))}</td><td>{rich(b["what"])}</td><td class="move">{rich(b["move"])}</td><td class="note">{rich(b["note"])}</td></tr>')
            rows = [("할 일", b["what"]), ("이동·소요", b["move"]), ("메모", b["note"])]
            inner = live.block_extra(b) + '<dl class="kv">' + "".join(f"<dt>{k}</dt><dd>{rich(v)}</dd>" for k, v in rows if plain(v) not in ("", "-")) + "</dl>"
            btns = []
            if pid:
                btns.append(f'<button type="button" class="btn primary" data-open="{pid}">장소 상세 보기</button>')
            if pname and pname not in ("미정", "-"):
                btns.append(f'<a class="btn" href="{gmap(pname)}" target="_blank" rel="noopener">{MAP["name"]}</a>')
            exact_stop = next((s for s in stops if s["label"] == pname), None)
            exact_place = next((p for p in d.get("places", []) if p["name"] == pname), None)
            preview_q = b.get("map_query") or (exact_stop or {}).get("query") or (exact_place or {}).get("query")
            if stops and preview_q and b["type"] != "이동":
                btns.append(f'<button type="button" class="btn" data-route-day="day{i}" data-route-query="{e(preview_q)}" data-route-label="{e(pname)}" data-route-href="{e(gmap(preview_q))}">일정 지도에서 보기</button>')
            inner += together.block_choose(t, b, bid)
            inner += guide.block_tips(t, G, b, i)
            inner += '<div class="row">' + "".join(btns) + "</div>" + live.plan_ctl(bid, b.get("area"), b["type"])
            inner += (f'<div class="jr" data-jr="{bid}"><button type="button" class="jr-done" aria-pressed="false">다녀왔어요</button>'
                      '<div class="jr-stars" role="group" aria-label="별점">' + "".join(f'<button type="button" data-star="{k}" aria-label="{k}점">★</button>' for k in range(1, 6)) + '</div>'
                      '<textarea rows="2" placeholder="한 줄 기록 (맛, 분위기, 다음에 또 올지)"></textarea>'
                      '<div class="jr-pics"></div><label class="jr-add">사진 추가<input type="file" accept="image/*" multiple hidden></label></div>')
            blk_dlgs.append(sheet(bid, rich(b["place"]), f'{i}일차 · {e(b["time"])} · {e(b["type"])}', inner))
        w('</tbody></table></div>' + "".join(blk_dlgs))
        if d.get("alternatives") or d.get("plan_b"):
            pbs = plan_bs(d)
            nm = " / ".join(pb_name(x) for x in pbs) if pbs else " · ".join(a["when"] for a in d["alternatives"])
            w(f'<button type="button" class="gchip ov wide planb" data-open="alt-{i}"><span class="k">{"대안 일정 " + str(len(pbs)) + "개" if len(pbs) > 1 else "플랜 B"}</span><span class="nm">{e(nm)}</span><small>{"하루 대안 일정 · 휴무 요일 확인" if pbs else "날씨나 컨디션이 안 좋을 때 바꿀 일정"}</small></button>')
            w(sheet(f"alt-{i}", "대안 일정" if len(plan_bs(d)) > 1 else "플랜 B", day_label(t, i, d), planb_html(d, i)))
        if d.get("places"):
            w('<div><div class="sub">장소 ' + str(len(d["places"])) + '곳 · 누르면 상세</div><div class="pchips">')
            dlgs = []
            for n, p in enumerate(d["places"], 1):
                place_fb = fb(t.get("short", "") + f" {md(d['date'])} " + p["name"])
                did = f"pl-{i}-{n}"
                w(f'<div class="pitem"><button type="button" class="pchip" data-open="{did}"><span class="nm">{e(p["name"])}</span><span class="cost">{rich(p.get("cost", ""))}</span></button>{pick_bar(p["name"], ai_for(p["name"]))}</div>')
                inner = (f'<dl class="kv"><dt>주소</dt><dd>{rich(p.get("address", ""))}</dd><dt>영업·휴무</dt><dd>{rich(p.get("hours", ""))}</dd><dt>추천 이유</dt><dd>{rich(p.get("why", ""))}</dd>'
                         + (f'<dt>팁</dt><dd>{rich(p["tip"])}</dd>' if p.get("tip") else "")
                         + f'<dt>예상 비용</dt><dd>{rich(p.get("cost", ""))}</dd></dl><div class="row"><a class="btn primary" href="{gmap(p.get("query") or p["name"])}" target="_blank" rel="noopener">{MAP["name"]}에서 보기</a>{place_fb}'
                         + ed_btn(p["name"], p.get("query"), p.get("category", ""), plain(p.get("hours", "")), i) + '</div>')
                if stops:
                    pq = p.get("query") or p["name"]
                    inner += f'<div class="row"><button type="button" class="btn" data-route-day="day{i}" data-route-query="{e(pq)}" data-route-label="{e(p["name"])}" data-route-href="{e(gmap(pq))}">일정 지도에서 보기</button></div>'
                dlgs.append(sheet(did, e(p["name"]), e(p.get("local", "")), inner))
            w('</div></div>' + "".join(dlgs))
        w(shops.day_strip(t, SL, i))
        w('</div></div>')
    w('</section>')

    w(shops.section(slug, t, SH, SL))  # 소품샵: 장소 탭에서 픽 바로 아래

    # 4. 후보 정리
    cands = t.get("candidates", [])
    if cands:
        cnt = {k: sum(1 for c in cands if c["status"] == k) for k in STATUS}
        w(f'<section id="cands"><h2>후보 장소</h2><p class="lead">조사한 장소 {len(cands)}곳이에요. '
          + " · ".join(f"{STATUS[k]} {cnt[k]}" for k in STATUS) + '. 미배치 장소는 영업시간·휴무를 아직 확인하지 않았어요.</p>'
          '<div class="legend">' + "".join(f'<span class="st {k}">{v}</span>' for k, v in STATUS.items()) + '</div>')
        groups = []
        for c in cands:
            if not groups or groups[-1][0] != c["group"]:
                groups.append((c["group"], []))
            groups[-1][1].append(c)
        order = {"sel": 0, "alt": 1, "off": 2, "exc": 3}
        chips, dlgs = [], []
        for k, (g, items) in enumerate(groups, 1):
            nsel = sum(1 for c in items if c["status"] == "sel")
            rows = []
            for c in sorted(items, key=lambda c: order[c["status"]]):
                meta = " · ".join(x for x in [c.get("rating") and "★ " + c["rating"], c.get("category"), c.get("memo")] if x)
                nm = f'<a href="{gmap(c["query"])}" target="_blank" rel="noopener">{e(c["name"])}</a>' if c.get("query") else e(c["name"])
                rows.append(f'<div class="cand"><span class="nm">{nm}</span><span class="st {c["status"]}">{STATUS[c["status"]]}</span>{pick_bar(c["name"], AI.get(c["name"], ""))}'
                            + (f'<span class="meta">{e(meta)}</span>' if meta else "") + f'<span class="why">{rich(c.get("reason", ""))}</span>'
                            + f'<span class="ed-cand">{ed_btn(c["name"], c.get("query"), c.get("category", ""), c.get("memo", ""), area=c.get("area", ""), group=c["group"], st=c["status"])}</span></div>')
            chips.append(f'<button type="button" class="gchip" data-open="cg-{k}"><span class="nm">{e(g)}</span><small>{len(items)}곳 · 선정 {nsel}</small></button>')
            dlgs.append(sheet(f"cg-{k}", e(g), f"{len(items)}곳 중 선정 {nsel}", "".join(rows)))
        w('<label class="search"><input type="search" class="cand-q" placeholder="장소 찾기 (이름, 종류, 메모)" aria-label="장소 찾기" autocomplete="off"></label><div class="cand-res card" hidden></div>')
        w('<div class="gchips">' + "".join(chips) + '</div>' + "".join(dlgs))
        w('</section>')

    # 5. 예산 탭: 맨 위 공금(넣은 돈 → 지출 차감), 아래 예상 비용
    w('<section id="money"><h2>공금</h2><p class="lead">커플통장·트래블카드와 현금에 넣은 돈을 적어 두면, 함께 쓴 돈에서 공금으로 낸 만큼 빠져요. 이 휴대폰에 기억돼요.</p>'
      '<div class="card pool pool-card" data-pool></div><div class="pool-go"><button type="button" class="btn primary" data-open="tool-ex">지출 적기·수정</button><button type="button" class="btn" data-open="tool-rep">여행 기록 보고서</button></div><div class="card spend-dashboard" data-spend-dashboard hidden></div></section>')
    b = t.get("budget")
    if b:
        w(f'<section id="budget"><h2>{e(b["title"])}</h2><p class="lead">{rich(b.get("note", ""))}</p>')
        w(budget_chart(t, b) + '</section>')

    # 6. 출발 전 확인
    bf = t.get("before") or {}
    w(f'<section id="before"><h2>출발 전 확인</h2><p class="lead">{rich(bf.get("note", ""))}</p><div class="grid2">')
    if bf:
        dlk = deadlines.before_links(t)  # 예약 알림과 같은 항목은 '했어요'와 체크가 함께 움직인다
        for title, items in bf.get("lists", []):
            w(f'<div class="card"><h3>{e(title)}</h3><ul class="todo" role="group" aria-label="{e(title)}">'
              + "".join(f'<li tabindex="0" role="checkbox" aria-checked="false" data-ck="{e(title)}-{n}"'
                        + (f' data-dlid="{e(dlk[(title, n)])}"' if (title, n) in dlk else "")
                        + f'><span class="box"></span><span>{rich(x)}'
                        + ('<em class="dl-tag" hidden></em>' if (title, n) in dlk else "") + '</span></li>' for n, x in enumerate(items)) + '</ul></div>')
    w('</div></section>')
    w(extras.export_section(slug, t))
    w('</main>')
    if FEEDBACK:
        w(f'<section id="feedback"><div class="card fbcard"><h3>의견 보내기</h3><p class="lead" style="margin:0 0 10px">바꾸고 싶은 곳, 가고 싶은 곳이 있으면 {e(SITE.get("feedback_name", ""))}에게 문자로 알려 주세요. 버튼을 누르면 내용이 적힌 문자 창이 열리고, 받는 사람은 연락처에서 고르면 돼요.</p>'
          f'<div class="row">{fb(t.get("short", "") + " 여행 전체", "문자로 의견 보내기")}</div></div></section>')
    w(f'<footer><div class="wrap">출처: {rich(t.get("source", ""))} <span class="chk">확인 필요</span> 표시는 아직 확정되지 않은 정보예요.</div></footer>')
    names = " · ".join(x["name"] for x in t.get("travelers", []))
    steps = [("아래 탭 5개", "홈은 지금 일정과 여행 도구, 일정은 날짜별 동선과 지도, 장소는 픽과 후보, 예산은 비용과 지출, 준비는 예약·체크예요."),
             ("누르면 팝업", "시간표 한 줄, 장소, 숙소·예약 칩을 누르면 자세한 내용이 아래에서 올라와요. 바깥을 누르거나 ✕로 닫아요."),
             ("우리의 픽", "가고 싶은 곳에 하트를 눌러 저장하면 누가 고른 곳인지" + (f"({names})" if names else "") + " 장소마다 보여요. 나중에 '픽 수정'으로 바꿀 수 있어요."),
             ("찾기", "맨 위 돋보기를 누르면 장소·일정·도구·준비물을 한 번에 찾아요."),
             ("일행과 공유", "맨 위 '일행과 공유'에서 '내 기록 보내기'를 누르면 서로의 픽·지출·고친 일정을 합칠 수 있어요.")]
    w(sheet("welcome", "이렇게 보면 돼요", e(t.get("short", "")) + " 여행 페이지 사용법",
            '<div class="fan" aria-hidden="true">' + "".join(f'<div class="fc c-{e(d["color"])}" style="--i:{k - (min(len(t["days"]), 5) - 1) / 2}"><small>{day_label(t, k + 1, d)}</small><b>{e(d["theme"])}</b><span>{len(d["route"]["stops"])}곳</span></div>' for k, d in enumerate(t["days"][:5])) + '</div>'
            '<ol class="steps">' + "".join(f'<li><b>{e(a)}</b><span>{e(b)}</span></li>' for a, b in steps) + '</ol>'
            '<div class="row"><button type="button" class="btn primary" data-close>시작하기</button></div>').replace('<dialog class="sheet"', f'<dialog class="sheet welcome" data-auto="tp-welcome-{e(slug)}"', 1))
    days_txt = " / ".join(d["theme"] for d in t["days"])
    share_image = f"trips/{slug}/og.png" if os.path.isfile(os.path.join(ROOT, "trips", slug, "og.png")) else "assets/og-home.png"
    og = {"title": t.get("short", t["title"]) + " 여행 · " + t["start"].replace("-", ".") + "~",
          "desc": f'{stay_label(nights)} 일정과 지도: {days_txt}', "image": share_image, "path": f"trips/{slug}/"}
    body = "\n".join(P)
    views = {"brief": "home", "ask": "home", "simple": "home", "original": "home", "tools": "home", "detail": "plan", "picks": "places", "cands": "places", "shops": "places",
             "overview": "prep", "money": "money", "budget": "money", "before": "prep", "export": "prep", "feedback": "prep"}
    for sid, v in views.items():
        body = body.replace(f'<section id="{sid}"', f'<section data-view="{v}" id="{sid}"', 1)
    body = body.replace('<header class="hero"', '<header class="hero" data-view="home"', 1)
    icons = {"home": '<path d="M4 11.5 12 4l8 7.5V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z"/>',
             "plan": '<rect x="4" y="5" width="16" height="16" rx="3"/><path d="M4 10h16M8.5 3v4M15.5 3v4"/>',
             "places": '<path d="M12 21s-7-5.6-7-11a7 7 0 0 1 14 0c0 5.4-7 11-7 11z"/><circle cx="12" cy="10" r="2.6"/>',
             "money": '<rect x="3.5" y="6" width="17" height="13" rx="2.5"/><path d="M3.5 10h17"/><circle cx="16" cy="14.5" r="1.3"/>',
             "prep": '<path d="M5 6.5h14M5 12h14M5 17.5h9"/><path d="m16.5 17.5 1.8 1.8 3-3.4"/>'}
    body += ('<nav class="tabbar" aria-label="화면 바꾸기">' + "".join(
        f'<button type="button" data-tab="{k}"><svg viewBox="0 0 24 24" aria-hidden="true">{icons[k]}</svg><span>{lab}</span></button>'
        for k, lab in (("home", "홈"), ("plan", "일정"), ("places", "장소"), ("money", "예산"), ("prep", "준비"))) + '</nav>')
    return page(t.get("short", t["title"]) + " 여행", body, 2, t.get("theme", "hakata"), og=og)


# ---------------------------------------------------------------- 캘린더
def ics_escape(x):
    return x.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")


def ics_fold(line):
    out, cur = [], b""
    for ch in line:
        c = ch.encode("utf-8")
        if len(cur) + len(c) > (75 if not out else 74):
            out.append(cur)
            cur = b""
        cur += c
    out.append(cur)
    return "\r\n ".join(x.decode("utf-8") for x in out)


def plain(s):
    return re.sub(r"\*\*|\{확인 필요\}", lambda m: "" if m.group(0) == "**" else "확인 필요", s or "").strip()


def vtimezone(tz, day):
    """여행 시작일 기준 시차로 VTIMEZONE을 만든다. 서머타임이 있는 곳도 여행 기간 동안은 대개 한 가지 시차라 이것으로 충분하다."""
    try:
        from zoneinfo import ZoneInfo
        z = dt.datetime.combine(day, dt.time(12), ZoneInfo(tz))
    except Exception:
        return []
    m = int(z.utcoffset().total_seconds() // 60)
    off = f"{'+' if m >= 0 else '-'}{abs(m) // 60:02d}{abs(m) % 60:02d}"
    return ["BEGIN:VTIMEZONE", f"TZID:{tz}", "BEGIN:STANDARD", "DTSTART:19700101T000000",
            f"TZOFFSETFROM:{off}", f"TZOFFSETTO:{off}", f"TZNAME:{z.tzname()}", "END:STANDARD", "END:VTIMEZONE"]


def render_ics(slug, t):
    use_map(t)
    tz = t.get("timezone", "Asia/Seoul")
    if t.get("schedule_status") == "hold":
        return "\r\n".join(["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//travel-planner//KO", "CALSCALE:GREGORIAN", "END:VCALENDAR", ""]), 0
    ev = []

    from hashlib import sha256
    occurrences = {}

    def add(day, st, en, summary, loc, desc, url, alarm=0, *, event_id=None, kind="slot"):
        if event_id:
            key = event_id
        else:
            label = f"{kind}|{day}|{summary}"
            occurrences[label] = occurrences.get(label, 0) + 1
            key = sha256(f"{label}|{occurrences[label]}".encode()).hexdigest()[:24]
        s = dt.datetime.combine(day, st)
        z = dt.datetime.combine(day, en)
        if z <= s:
            z = s + dt.timedelta(minutes=30)
        L = ["BEGIN:VEVENT", f"UID:{key}-{slug}@travel-planner",
             f"DTSTAMP:{dt.datetime.now(dt.timezone.utc):%Y%m%dT%H%M%SZ}",
             f"DTSTART;TZID={tz}:{s:%Y%m%dT%H%M%S}", f"DTEND;TZID={tz}:{z:%Y%m%dT%H%M%S}",
             "SUMMARY:" + ics_escape(summary)]
        if loc:
            L.append("LOCATION:" + ics_escape(loc))
        if desc:
            L.append("DESCRIPTION:" + ics_escape(desc))
        if url:
            L.append("URL:" + url)
        if alarm:
            L += ["BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:" + ics_escape(summary), f"TRIGGER:-PT{alarm}M", "END:VALARM"]
        ev.extend(L + ["END:VEVENT"])

    tm = lambda x: dt.time(*map(int, x.split(":")))
    for x in t.get("calendar_extra", []):
        add(d_of(x["date"]), tm(x["start"]), tm(x["end"]), x["title"], x.get("location"), x.get("description"), gmap(x["location"]) if x.get("location") else None, x.get("alarm", 60), event_id=x.get("id"), kind="extra")
    skip = t.get("calendar_skip", {})
    for d in t["days"]:
        day = d_of(d["date"])
        stops = d["route"]["stops"]
        for b in d["blocks"]:
            m = re.findall(r"(\d{1,2}:\d{2})", b["time"])
            if not m:
                continue
            place = plain(b["place"])
            if b["type"] in skip.get(d["date"], []) and not any(s["label"].split()[0] in place for s in stops[:1]):
                continue
            st = tm(m[0])
            en = tm(m[1]) if len(m) > 1 else (dt.datetime.combine(day, st) + dt.timedelta(minutes=60 if "이후" in b["time"] else 30)).time()
            q = next((s["query"] for s in stops if s["label"].split()[0] in place or place.split()[0] in s["label"]), None)
            desc = " / ".join(x for x in [plain(b["what"]),
                                          "이동: " + plain(b["move"]) if plain(b["move"]) not in ("", "-") else "",
                                          "메모: " + plain(b["note"]) if plain(b["note"]) else ""] if x)
            loc = q or (place if place != "미정" else "")
            fl = [k for k, _ in flags(b)]
            alarm = 180 if re.search(r"(?<![A-Za-z0-9])(?:[A-Z]{2}|[A-Z]\d|\d[A-Z])\d{3,4}(?!\d)", b["what"]) else (60 if "rsv" in fl else 0)
            add(day, st, en, f"[{b['type']}] {place}", loc, desc, gmap(q or place) if loc else None, alarm, event_id=b.get("id"))
    cal = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//travel-planner//KO", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
           "X-WR-CALNAME:" + ics_escape(t.get("short", t["title"]) + " 여행"), "X-WR-TIMEZONE:" + tz]
    cal += vtimezone(tz, d_of(t["start"]))
    dl, dtz = deadlines.ics_events(slug, t)  # 예약 오픈·마감 (한국 시각이 많아 시간대를 따로 넣는다)
    for z in dtz:
        if z != tz:
            cal += vtimezone(z, d_of(t["start"]))
    cal += ev + dl + ["END:VCALENDAR"]
    return "\r\n".join(ics_fold(x) for x in cal) + "\r\n", (ev + dl).count("BEGIN:VEVENT")


# ---------------------------------------------------------------- 여행 목록
def search_index(trips):
    """첫 화면 통합 검색용 목록: 여행마다 시간표·장소·후보 이름을 짧게 모은다.
    [여행 번호, 종류(0 일정 · 1 장소 · 2 후보), 이름, 설명, 더 찾을 글, 여는 곳]
    여는 곳은 'blk-1-2'처럼 그 여행 페이지의 팝업 id(없으면 빈칸 → 여행 안 찾기로 연다)."""
    out, seen = [], set()
    for ti, (slug, t) in enumerate(trips):
        for i, d in enumerate(t.get("days", []), 1):
            for j, b in enumerate(d.get("blocks", []), 1):
                name = plain(b.get("place", ""))
                if not name or name in ("-", "미정") or b.get("type") == "이동":
                    continue
                tm = (b.get("time") or "").split("–")[0].split("~")[0].strip()
                out.append([ti, 0, name, f'{day_label(t, i, d)} {tm} · {b.get("type", "")}'.strip(), plain(b.get("what", ""))[:30], f"blk-{i}-{j}"])
                seen.add((ti, name))
            for n, pl in enumerate(d.get("places", []), 1):
                if (ti, pl["name"]) in seen:
                    continue
                seen.add((ti, pl["name"]))
                out.append([ti, 1, pl["name"], f'{i}일차 장소' + (f' · {plain(pl.get("cost", ""))[:24]}' if pl.get("cost") else ""), pl.get("local", ""), f"pl-{i}-{n}"])
        for c in t.get("candidates", []):
            if c.get("status") == "exc" or (ti, c["name"]) in seen:
                continue
            seen.add((ti, c["name"]))
            out.append([ti, 2, c["name"], " · ".join(filter(None, [c.get("group", ""), c.get("category", "")]))[:40], "", ""])
    return out


def wrap_card(t):
    """다녀온 여행의 홈 맨 위 '여행 마무리'. 상태는 이 휴대폰 기록으로 app.js가 채운다."""
    if t.get("schedule_status") == "hold":
        return ""
    rows = [("tool-log", "log", "다녀온 곳·사진", "별점과 한 줄을 남겨요"),
            ("tool-ex", "ex", "지출 정산", "빠진 지출을 적고 나눠요")]
    if len(t.get("travelers", [])) > 1:
        rows.append(("tool-mem", "mem", "돌아보기", "날마다 한 질문에 둘이 답해요"))
    rows.append(("tool-les", "les", "다음 여행 메모", "이번에 배운 것을 적어 둬요"))
    return (f'<div class="card wrapup" data-end="{e(t["end"])}" hidden><div class="nc-h"><span class="live off"></span>여행 마무리<em class="wu-n"></em></div>'
            '<div class="wu-list">' + "".join(
                f'<button type="button" data-open="{did}" data-wu="{k}"><i aria-hidden="true"></i><span><b>{name}</b><small>{hint}</small></span></button>'
                for did, k, name, hint in rows) + "</div></div>")


def render_home(trips):
    cards = []
    for slug, t in sorted(trips, key=lambda x: (x[1].get("schedule_status") == "hold", x[1]["start"])):  # 다녀온 여행은 deadlines.js 가 맨 아래로 옮긴다
        s, z = d_of(t["start"]), d_of(t["end"])
        n = (z - s).days
        color = t["days"][0]["color"] if t.get("days") else "hakata"
        held = t.get("schedule_status") == "hold"
        badge = '<span class="dday">보류</span>' if held else f'<span class="dday" data-start="{t["start"]}" data-end="{t["end"]}">{s:%Y.%m}</span>'
        duration = stay_label(n)
        when = "날짜 미정 · 기존 계획 보존" if held else (f"{s:%Y.%m.%d}" if n == 0 else f"{s:%Y.%m.%d} — {z:%m.%d}")
        trip_meta = f'data-trip-start="{e(t["start"])}" data-trip-end="{e(t["end"])}" data-trip-held="{int(held)}" data-trip-region="{"domestic" if domestic(t) else "abroad"}"'
        trip_info = f'<span class="trip-meta"><span>{duration}</span><span>{e(t.get("country", ""))}</span><span>{len(t.get("days", []))}일 일정</span></span>'
        trip_action = '<span class="trip-action" aria-hidden="true">여행 열기 <span>›</span></span>'
        lm = t.get("landmark") or {}
        art = lm.get("art")
        if art and os.path.isfile(os.path.join(ROOT, "trips", slug, art)):
            # 랜드마크 일러스트 카드: 위에 그림(직접 그린 SVG), 아래에 제목·날짜·소개
            cards.append(f'<a class="trip lm theme-{e(t.get("theme", "hakata"))} c-{e(color)}" {trip_meta} href="trips/{e(slug)}/">'
                         f'<span class="lm-ph"><img style="view-transition-name:trip-{slug.encode().hex()}" src="trips/{e(slug)}/{e(art)}?v={asset_ver(os.path.join(ROOT, "trips", slug, art))}" alt="{e(lm.get("name", ""))} 그림" width="400" height="250" loading="lazy" decoding="async">'
                         f'<span class="lm-top">{badge}'
                         + (f'<span class="lm-name">{e(lm["name"])}</span>' if lm.get("name") else "") + '</span></span>'
                         f'<span class="ttl" style="view-transition-name:trip-title-{slug.encode().hex()}">{e(t["title"].replace("*", ""))}</span>'
                         f'<span class="when">{when}</span>{trip_info}'
                         f'<span class="intro">{e(t.get("intro", ""))}</span>{trip_action}</a>')
            continue
        has_og = os.path.isfile(os.path.join(ROOT, "trips", slug, "og.png"))
        cover = f'<img class="cover" style="view-transition-name:trip-{slug.encode().hex()}" src="trips/{e(slug)}/og.png" alt="" width="1200" height="630" loading="lazy">' if has_og else ""
        cards.append(f'<a class="trip theme-{e(t.get("theme", "hakata"))} c-{e(color)}{" has-cover" if has_og else ""}" {trip_meta} href="trips/{e(slug)}/">{cover}{badge}'
                     f'<span class="ttl" style="view-transition-name:trip-title-{slug.encode().hex()}">{e(t["title"].replace("*", ""))}</span><span class="when">{when}</span>{trip_info}'
                     f'<span class="intro">{e(t.get("intro", ""))}</span>{trip_action}</a>')
    # 새 여행 만들기(AI 연계): planner/aitrip.js + planner/ai/contract.json. 조건 → AI 요청 → 불러오기·검수 → 등록 요청
    ai_contract = json.load(open(os.path.join(ROOT, "planner", "ai", "contract.json"), encoding="utf-8"))
    def inp(n, lab, ph="", t="text", extra=""):
        return f'<label class="ai-f">{lab}<input name="{n}" type="{t}" placeholder="{e(ph)}" autocomplete="off"{extra}></label>'
    def sel(n, lab, opts):
        return f'<label class="ai-f">{lab}<select name="{n}">' + "".join(f'<option value="{e(v)}">{e(k)}</option>' for v, k in opts) + '</select></label>'
    def chk(n, items):
        return '<div class="ai-chips">' + "".join(f'<label class="ai-chip"><input type="checkbox" name="{n}" value="{e(x)}"><span>{e(x)}</span></label>' for x in items) + '</div>'
    interests = ["사진", "카페", "로스터리", "맛집", "소품샵", "독립서점", "도서관", "미술관", "문화·역사", "자연", "야경", "쇼핑", "온천", "드라이브"]
    existing = json.dumps(sorted(slug for slug, _ in trips))
    howto_sheet = sheet("howto", "새 여행 만들기", "AI 여행플래너 · 조사부터 등록까지", f'''<div id="aitrip" data-existing="{e(existing)}">
<ol class="ai-steps" aria-label="진행 단계"><li>여행 조건</li><li>AI에게 조사 요청</li><li>결과 불러오기·검수</li><li>등록 요청</li></ol>
<section class="ai-step ai-step1" aria-labelledby="ai-s1"><h3 id="ai-s1"><span>1</span>여행 조건</h3>
<div class="ai-grid">{sel("scope", "국내·해외", [("auto", "자동 판별"), ("domestic", "국내"), ("abroad", "해외")])}{inp("place", "여행지 (도시·권역)", "예: 강릉, 오사카", extra=" required")}{inp("origin", "출발지", "국내는 비우면 수원")}</div>
<label class="ai-r"><input type="checkbox" name="date_pending"> 날짜 미정 (확정 일정·캘린더 없이 초안만)</label>
<div class="ai-grid ai-dates">{inp("start", "시작일", t="date")}{inp("end", "끝나는 날", t="date")}{inp("depart_time", "출발 시각", t="time")}{inp("return_by", "귀가·도착 제한", t="time")}</div>
<p class="ai-dur" aria-live="polite"></p>
<div class="ai-grid">{inp("people", "인원", "2", "number", ' min="1" max="50" inputmode="numeric"')}{sel("transport", "주요 교통", [("", "자동 (국내 자가용 · 해외 대중교통)"), ("자가용", "자가용"), ("대중교통", "대중교통"), ("렌터카", "렌터카"), ("택시·도보", "택시·도보")])}{inp("travelers", "여행자 이름 (공개 사이트에 보여요)", "예: 지훈, 지윤")}</div>
<fieldset class="ai-f"><legend>관심사 (여러 개)</legend>{chk("interest", interests)}{inp("interest_more", "직접 입력", "예: 빈티지숍, LP바")}</fieldset>
<details class="ai-more"><summary>더 자세한 조건 (예산·확정 일정·꼭 갈 곳·지도)</summary>
<div class="ai-grid">{inp("budget", "1인 예산", "예: 400000", "number", ' min="0" inputmode="numeric"')}{sel("currency", "통화", [("KRW", "원 (₩)"), ("JPY", "엔 (¥)"), ("USD", "달러 ($)"), ("EUR", "유로 (€)"), ("기타", "기타")])}</div>
<fieldset class="ai-f"><legend>예산에 포함</legend>{chk("bincl", ["숙소", "항공", "교통", "식사", "입장", "쇼핑"])}</fieldset>
<div class="ai-grid">{inp("stay", "숙소 (확정이면 이름·체크인)", "예: 확정 · 글로스터호텔 15:00")}{inp("fixed_times", "항공·기차 시간", "예: 7C1401 09:10 출발")}{inp("tours", "확정 투어·예약", "예: 11/28 14:00 도자기 체험")}</div>
<div class="ai-grid">{inp("must", "꼭 갈 곳", "")}{inp("avoid", "피할 곳·것", "예: 오래 걷기")}{inp("visited", "이미 가 본 곳", "")}</div>
<div class="ai-grid">{sel("pace", "여행 강도", [("보통", "보통"), ("여유", "여유롭게"), ("알차게", "알차게")])}{sel("map", "지도", [("", "자동 (국내 네이버 · 해외 구글)"), ("naver", "네이버"), ("google", "구글")])}{sel("research", "조사 수준", [("deep", "정밀 조사 (기본)"), ("quick", "간편 조사")])}</div>
<label class="ai-r"><input type="checkbox" name="cover"> 표지 손그림도 요청 (이미지 생성이 되는 곳에서만)</label>
<label class="ai-f">기타 요청<textarea name="other" rows="2" maxlength="600"></textarea></label>
</details>
<p class="ai-req-msg" role="status" aria-live="polite"></p>
<div class="ai-row ai-keep"><small>적은 조건과 붙여 넣은 답은 이 기기에 남아서, 다른 앱에 다녀와도 이어서 할 수 있어요.</small><button type="button" class="btn" data-ai="reset">처음부터 다시</button></div>
<p class="ai-privacy">전화번호·예약번호·여권·주소·API 키는 적지 마세요. 적으면 복사를 막아요. 조건은 이 기기 안에서만 글로 만들고 어디에도 보내지 않아요.</p>
</section>
<section class="ai-step ai-step2" aria-labelledby="ai-s2"><h3 id="ai-s2"><span>2</span>AI에게 조사 요청</h3>
<div class="ai-modes" role="radiogroup" aria-label="AI 고르기">
<label class="ai-mode"><input type="radio" name="ai_mode" value="gpt_plugin"><b>ChatGPT · Travel Planner 플러그인</b><small>플러그인을 고른 뒤 붙여 넣어요. 없으면 독립 실행으로 진행하라고 적혀 있어요</small></label>
<label class="ai-mode"><input type="radio" name="ai_mode" value="gpt"><b>ChatGPT · 독립 실행</b><small>플러그인 없이도 같은 조사 규칙으로</small></label>
<label class="ai-mode"><input type="radio" name="ai_mode" value="claude" checked><b>Claude · 조사·데이터 만들기</b><small>GitHub가 연결돼 있으면 저장소 규격을 직접 읽어요</small></label>
</div>
<div class="ai-row"><button type="button" class="btn primary" data-ai="open">복사하고 AI 열기</button><button type="button" class="btn" data-ai="copy">질문글 복사</button><button type="button" class="btn" data-ai="md">MD로 저장</button><a class="btn ai-open-link" target="_blank" rel="noopener" hidden></a></div>
<p class="ai-copy-status" role="status" aria-live="polite"></p>
<details class="ai-more"><summary>질문글 미리 보기</summary><textarea class="ai-prompt" rows="10" readonly aria-label="AI에게 보낼 질문글"></textarea></details>
<details class="ai-more ai-plugin"><summary>플러그인 안내</summary><p><b>{e(ai_contract["plugin"]["name"])}</b> ({e(ai_contract["plugin"]["package"])} {e(ai_contract["plugin"]["version"])})는 ChatGPT 안에 설치된 개인 플러그인이에요. 이 사이트의 단추는 ChatGPT를 열고 질문글을 복사해 줄 뿐, 플러그인을 직접 실행하거나 답을 받아 오지 못해요. ChatGPT 입력창에서 플러그인(@ 또는 + 메뉴)을 고른 뒤 붙여 넣으세요. 플러그인이 없으면 같은 규칙으로 독립 실행해요.</p></details>
</section>
<section class="ai-step ai-step3" aria-labelledby="ai-s3"><h3 id="ai-s3"><span>3</span>결과 불러오기·검수</h3>
<label class="ai-f">AI의 답 붙여 넣기<textarea class="ai-paste" rows="6" placeholder="AI가 준 JSON(코드 블록째 붙여도 돼요)" spellcheck="false"></textarea></label>
<div class="ai-row"><button type="button" class="btn primary" data-ai="check">형식 검수</button><label class="btn ai-filebtn">JSON 파일 열기<input class="ai-file" type="file" accept="application/json,.json" hidden></label></div>
<div class="ai-result" role="status" aria-live="polite" tabindex="-1"></div>
</section>
<section class="ai-step ai-step4" aria-labelledby="ai-s4"><h3 id="ai-s4"><span>4</span>등록 요청</h3>
<div class="ai-row ai-after" hidden><button type="button" class="btn" data-ai="fix" disabled>AI에게 수정 요청 복사</button><button type="button" class="btn" data-ai="download" disabled>검수된 초안 내려받기</button><button type="button" class="btn primary" data-ai="register" disabled>Claude에게 등록 요청</button></div>
<p class="ai-note">등록 요청은 검수를 통과한 지금 초안만 담아요. Claude가 저장소에서 여행 파일을 만들고 check_trip·빌드·테스트를 돌려 PR까지 올려요. 병합(배포)은 지훈 님 확인 뒤에 해요. 조건이나 답을 바꾸면 검수를 다시 해야 해요.</p>
</section>
<script type="application/json" id="ai-contract">{json.dumps(ai_contract, ensure_ascii=False).replace("<", "\\u003c")}</script>
</div>''')
    # 통합 검색: 여행 목록 + 여행마다의 일정·장소·후보 (app.js가 읽는다). 추천어는 다가오는 여행 이름
    sidx = {"trips": [[slug, t.get("short", t["title"]).replace("*", "")] for slug, t in trips], "items": search_index(trips)}
    sidx_json = json.dumps(sidx, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    soon = sorted([x for x in trips if x[1].get("schedule_status") != "hold"], key=lambda x: x[1]["start"])
    # 여행 이름 추천어는 끝난 날(data-gs-end)이 지나면 app.js가 숨긴다
    names = {x[1]["short"].replace("*", ""): x[1]["end"] for x in soon if x[1].get("short") and " " not in x[1]["short"]}
    words = [*list(names)[-2:][::-1], "라멘", "카페", "온천"]
    suggest = "".join(f'<button type="button" data-gs="{e(w_)}"' + (f' data-gs-end="{e(names[w_])}"' if w_ in names else "") + f'>{e(w_)}</button>' for w_ in dict.fromkeys(words))
    body = f'''<header class="hero home-hero"><div class="wrap">
<div class="topbar">{brand("")}{THEME_BTN}</div>
<a class="next-trip" href="./" hidden><span class="nt-art" aria-hidden="true"></span><span class="nt-txt"><small class="nt-k"></small><b class="nt-t"></b><span class="nt-w"></span></span><span class="nt-go" aria-hidden="true">›</span></a>
<h1>우리 여행을 한곳에</h1>
<div class="gsearch" role="search"><label class="gs-box"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M15.5 15.5 20 20" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg><span class="sr-only">여행·장소 찾기</span><input type="search" class="trip-q" placeholder="여행지, 장소, 음식으로 찾기" autocomplete="off" enterkeyhint="search" aria-controls="gs-hits" aria-describedby="gs-hint"><button type="button" class="gs-clear" aria-label="검색어 지우기" hidden>✕</button></label>
<div class="gs-suggest" id="gs-hint">{suggest}</div>
<div class="gs-hits" id="gs-hits" role="region" aria-live="polite" aria-label="장소·일정 검색 결과" hidden></div></div>
<div class="cta"><button class="btn" type="button" data-open="howto">＋ 새 여행 만들기</button><button class="btn share" type="button" data-title="{SITE_NAME}">일행에게 공유</button></div>
</div><div class="kenjo" aria-hidden="true"></div></header>
<main class="wrap">
{deadlines.home_section([(slug, t) for slug, t in trips if t.get("schedule_status") != "hold"])}
<section id="trip-library"><div class="trip-list-head"><div><h2>우리 여행 <span class="trip-total">{len(trips)}개</span></h2><p class="lead">다가오는 여행부터, 지난 여행의 기억까지.</p></div><button type="button" class="btn trip-manage" aria-pressed="false" hidden>여행 정리</button></div>
<div class="trip-controls" hidden><div class="tc-row"><div class="chips trip-status" role="group" aria-label="여행 상태"><button type="button" data-trip-filter="all" aria-pressed="true">전체</button><button type="button" data-trip-filter="active" aria-pressed="false">여행 중</button><button type="button" data-trip-filter="upcoming" aria-pressed="false">예정</button><button type="button" data-trip-filter="past" aria-pressed="false">다녀옴</button><button type="button" data-trip-filter="hold" aria-pressed="false">보류</button></div>
<div class="chips trip-region-chips" role="group" aria-label="지역"><button type="button" data-region-filter="all" aria-pressed="true">국내·해외</button><button type="button" data-region-filter="domestic" aria-pressed="false">국내</button><button type="button" data-region-filter="abroad" aria-pressed="false">해외</button></div></div>
<p class="trip-results" role="status"></p></div>
<div class="trips">{"".join(cards)}</div><div class="trip-empty card" hidden><b>조건에 맞는 여행이 없어요.</b><p class="lead">다른 검색어 또는 여행 상태를 골라 보세요.</p><button type="button" class="btn trip-reset">검색·필터 초기화</button></div></section>
<script type="application/json" id="trip-index">{sidx_json}</script>
<section class="howto"><button type="button" class="gchip ov wide" data-open="howto"><span class="k">AI 연계</span><span class="nm">새 여행 만들기</span><small>ChatGPT·Claude로 조사·초안을 받고 검수해서 등록까지</small></button></section>
</main>
{howto_sheet}
<footer><div class="wrap">각 여행의 '캘린더에 추가'를 아이폰에서 누르면 애플 캘린더에 일정이 들어가요.</div></footer>'''
    og = {"title": SITE_NAME, "desc": "우리 여행의 동선, 지도, 예약, 비용을 한곳에서 봐요.", "image": "assets/og-home.png", "path": ""}
    return page(SITE_NAME, body, 0, "hakata", [t.get("theme", "hakata") for _, t in trips] + ["hakata"], og=og)


def main():
    if os.path.isdir(OUT):
        shutil.rmtree(OUT)
    os.makedirs(os.path.join(OUT, "assets"))
    here = os.path.dirname(os.path.abspath(__file__))
    open(os.path.join(OUT, "assets", "app.js"), "w", encoding="utf-8").write(
        "\n".join(open(os.path.join(here, f), encoding="utf-8").read() for f in ("sync.js", "edit.js", "app.js", "live.js", "deadlines.js", "guide.js", "together.js", "seat.js", "day-adjust.js", "aitrip.js", "shops.js", "ask.js")))
    open(os.path.join(OUT, "assets", "style.css"), "w", encoding="utf-8").write(extras.mirror_dark(extras.theme_css() + "\n".join(open(os.path.join(here, f), encoding="utf-8").read() for f in ("style.css", "ask.css", "cover.css"))))
    for f in ("favicon.svg", "apple-touch-icon.png", "icon-192.png", "icon-512.png", "og-home.png"):
        shutil.copy(os.path.join(here, "brand", f), os.path.join(OUT, "assets", f))
    with open(os.path.join(OUT, "assets", "app.js"), "a", encoding="utf-8") as fp:  # 여행자 편의 스크립트는 맨 뒤에
        fp.write("\n" + open(os.path.join(here, "comfort.js"), encoding="utf-8").read())
    manifest = {"name": SITE_NAME, "short_name": SITE_NAME, "lang": "ko", "start_url": "../", "scope": "../", "display": "standalone",
                "background_color": "#f5f6f9", "theme_color": "#24346b",
                "icons": [{"src": "icon-192.png", "sizes": "192x192", "type": "image/png"}, {"src": "icon-512.png", "sizes": "512x512", "type": "image/png"},
                          {"src": "favicon.svg", "sizes": "any", "type": "image/svg+xml"}]}
    open(os.path.join(OUT, "assets", "manifest.webmanifest"), "w", encoding="utf-8").write(json.dumps(manifest, ensure_ascii=False))
    trips, extra_pre = [], []
    tdir = os.path.join(ROOT, "trips")
    for slug in sorted(os.listdir(tdir)):
        p = os.path.join(tdir, slug, "trip.json")
        if not os.path.isfile(p):
            continue
        t = json.load(open(p, encoding="utf-8"))
        t["_shopping"] = extras.load_shopping(slug)
        trips.append((slug, t))
        od = os.path.join(OUT, "trips", slug)
        os.makedirs(od)
        open(os.path.join(od, "index.html"), "w", encoding="utf-8").write(render_trip(slug, t))
        if os.path.isfile(os.path.join(tdir, slug, "og.png")):
            shutil.copy(os.path.join(tdir, slug, "og.png"), os.path.join(od, "og.png"))
        lmi = (t.get("landmark") or {}).get("art")
        if lmi and os.path.isfile(os.path.join(tdir, slug, lmi)):
            shutil.copy(os.path.join(tdir, slug, lmi), os.path.join(od, os.path.basename(lmi)))
            extra_pre.append(f"trips/{slug}/{os.path.basename(lmi)}")
        sh_data = shops.load(slug)
        if sh_data:
            for ctx in sh_data.get("map_context", []):
                bart = ctx.get("basemap_art")
                if bart and os.path.isfile(os.path.join(tdir, slug, bart)):
                    shutil.copy(os.path.join(tdir, slug, bart), os.path.join(od, os.path.basename(bart)))
                    extra_pre.append(f"trips/{slug}/{os.path.basename(bart)}")
        ics, n = render_ics(slug, t)
        open(os.path.join(od, "calendar.ics"), "w", encoding="utf-8", newline="").write(ics)
        for fn, body in ({} if t.get("schedule_status") == "hold" else deadlines.remind_files(slug, t)).items():
            open(os.path.join(od, fn), "w", encoding="utf-8", newline="").write(body)
        extra_pre += extras.write_trip_files(od, slug, t)
        print(f"{slug}: {len(t['days'])}일, 캘린더 {n}건")
    open(os.path.join(OUT, "index.html"), "w", encoding="utf-8").write(render_home(trips))
    os.makedirs(os.path.join(OUT, "design"))
    open(os.path.join(OUT, "design", "index.html"), "w", encoding="utf-8").write(extras.design_page())
    open(os.path.join(OUT, ".nojekyll"), "w").close()
    import hashlib
    pre = ["./", "assets/style.css", "assets/app.js", "assets/favicon.svg", "assets/manifest.webmanifest"] + [f"trips/{slug}/" for slug, _ in trips] + extra_pre
    h = hashlib.sha1()
    for f in pre:
        fp = os.path.join(OUT, f, "index.html") if f.endswith("/") else os.path.join(OUT, f)
        h.update(open(fp, "rb").read())
    sw = open(os.path.join(here, "sw.js"), encoding="utf-8").read().replace("__VER__", h.hexdigest()[:10]).replace("__PRE__", json.dumps(pre))
    open(os.path.join(OUT, "sw.js"), "w", encoding="utf-8").write(sw)


import comfort  # noqa: E402  (여행자 편의: planner/comfort.py)
# 다른 모듈 목록 줄을 건드리지 않고 여기서 더한다: 도구 묶음, 스타일·스크립트 버전
TOOL_OF.update(comfort.TOOL_OF)
_CV = asset_ver(os.path.join(_P, "comfort.py"), os.path.join(_P, "comfort.js"))
ASSET_V = {k: v[:4] + _CV[:4] for k, v in ASSET_V.items()}
import costs  # noqa: E402
import deadlines  # noqa: E402
import extras  # noqa: E402  (위 도우미 함수를 쓰므로 맨 아래에서 불러온다)
import live  # noqa: E402
import guide  # noqa: E402
import together  # noqa: E402
import seat  # noqa: E402  (내 좌석: planner/seat.py)
import shops  # noqa: E402  (소품샵: planner/shops.py)
import ask  # noqa: E402  (AI에게 묻기: planner/ask.py)

if __name__ == "__main__":
    sys.exit(main())
