"""AI에게 묻기: 여행 일정과 질문을 담아 휴대폰의 ChatGPT·Claude를 열고, 받은 답을 다시 넣어 일정에 반영한다.

build.py가 부른다. 표준 라이브러리만 쓴다. 화면 동작은 planner/ask.js, 모양은 planner/ask.css.

- 서버도 API 키도 쓰지 않는다. 지훈·지윤이 이미 쓰는 AI 앱에서 답을 받는다(유료 API는 쓰지 않기로 함, 2026-12-25).
- 링크에 담는 글은 짧아야 해서 ask.js가 그때그때 줄여 만든다. 전체 자료(이 파일의 extra + 지금 일정)는 복사해 둔다.
- 지금 일정은 휴대폰에서 고친 것까지 반영해야 하므로 여기 넣지 않고 ask.js가 TPPlanDays에서 읽는다.
"""
import json

import build as B


def _t(x):
    return " ".join(B.plain(x).split()) if x else ""


def _join(*xs):
    return " · ".join(x for x in (_t(v) for v in xs) if x and x != "-")


def extra(t):
    """날짜별 시간표를 뺀 여행 자료 글: 숙소·이동·장소 정보·대안·후보·예약·준비."""
    o = [_t(t.get("intro", ""))]
    for k, lab in (("stay", "숙소"), ("transport", "이동")):
        if t.get(k):
            o.append(f"\n[{lab}]")
            o += [f"- {_t(a)}: {_t(b)}" for a, b in t[k]]
    for i, d in enumerate(t["days"], 1):
        rows = [f'- {_t(p["name"])}: ' + _join(p.get("address"), p.get("hours"), p.get("cost"), p.get("tip")) for p in d.get("places", [])]
        rows += [f'- 대안({_t(a["when"])}): {_t(a["text"])}' for a in d.get("alternatives") or []]
        for pb in B.plan_bs(d):
            rows.append(f'- 하루 대안: {_join(pb.get("label"), pb.get("title"), pb.get("when"))}')
            rows += [f'  - {_t(x.get("time", ""))} {_t(x.get("text", ""))}' for x in pb.get("simple") or []]
        if rows:
            o += [f"\n[{i}일차 장소와 대안]"] + rows
    seen = {_t(p["name"]) for d in t["days"] for p in d.get("places", [])}
    cands = [c for c in t.get("candidates") or [] if c.get("status") != "exc" and _t(c["name"]) not in seen]
    if cands:
        o.append("\n[저장해 둔 후보 장소]")
        o += [f'- {_t(c["name"])}: ' + _join(c.get("category"), c.get("rating") and "평점 " + str(c["rating"]), c.get("memo"), c.get("reason")) for c in cands]
    res = t.get("reservations") or {}
    rows = [(k, x) for k in ("required", "recommended") for x in res.get(k) or []]
    if rows:
        o.append("\n[예약]")
        o += [f'- {"필수" if k == "required" else "권장"} {_t(a)}: {_t(b)}' for k, (a, b) in rows]
    if (t.get("before") or {}).get("lists"):
        o.append("\n[출발 전 확인]")
        o += [f"- {_t(name)}: " + ", ".join(_t(x) for x in xs) for name, xs in t["before"]["lists"]]
    return "\n".join(x for x in o if x).strip()


def suggestions(t):
    """눌러 볼 질문. 출발 전·여행 중·다녀온 뒤에 맞춰 ask.js가 고른다."""
    return {"prep": ["비가 오면 어떻게 바꾸면 좋을까?", "빠듯한 날을 여유 있게 고쳐 줘"],
            "local": ["다음 일정까지 뭘 하면 좋을까?", "비가 와. 오늘 일정을 바꿔 줘"],
            "share": ["다음에 또 간다면 뭘 바꾸면 좋을까?"]}


def tiles(t):
    return [("t-ask", "tool-ask", "✦", "AI에게 묻기", "<small>답을 일정에 반영</small>")]


GO = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5"/></svg>'


def home(t):
    """여행 홈 맨 위의 한 줄 질문 칸. 보내면 팝업이 열린다. AI에게 묻고 돌아오면 같은 자리가 답 넣기 버튼이 된다."""
    return ('<section id="ask"><form class="askbar">'
            '<div class="ask-in"><input name="q" aria-label="AI에게 묻기" placeholder="AI에게 묻기 · 비 오면 어디로 갈까?" autocomplete="off" enterkeyhint="go" maxlength="500">'
            f'<button type="submit" class="ask-go" aria-label="물어보기">{GO}</button></div>'
            '<button type="button" class="btn primary ask-ret" data-open="tool-ask" hidden>복사한 답 넣기</button></form></section>')


def sheets(t):
    cfg = {"extra": extra(t), "themes": [_t(d["theme"]) for d in t["days"]], "title": _t(t["title"].replace("*", "")), "try": suggestions(t)}
    data = json.dumps(cfg, ensure_ascii=False).replace("<", "\\u003c")
    return (B.sheet("tool-ask", "AI에게 묻기", "일정을 담아 휴대폰의 AI 앱으로 물어봐요",
                    '<div class="ask-w"><textarea class="ask-q" name="q" rows="3" maxlength="500" aria-label="질문" placeholder="궁금한 것이나 바꾸고 싶은 것"></textarea><div class="ask-try"></div>'
                    '<div class="seg ask-ai" role="group" aria-label="어느 AI로 물을까요"><button type="button" data-ai="gpt">ChatGPT</button><button type="button" data-ai="claude">Claude</button></div></div>'
                    '<div class="ask-back" hidden><p class="ask-asked"></p><p class="ask-note">AI 앱에서 답을 복사한 뒤 돌아와 아래 버튼을 눌러 주세요. 바뀌는 것을 먼저 보여 드려요.</p>'
                    '<textarea class="ask-q ask-a" rows="4" aria-label="AI가 준 답" placeholder="길게 눌러 답을 붙여 넣어 주세요" hidden></textarea></div>'
                    '<div class="ask-res" role="status"></div>'
                    # 버튼 자리는 하나다: 묻기(앱으로 여는 링크) → 복사한 답 넣기 → 반영하기
                    '<div class="ask-do"><a class="btn primary ask-open" target="_blank" rel="noopener">AI에게 묻기</a><button type="button" class="btn primary ask-next" hidden></button></div>'
                    '<p class="ask-note ask-tip"></p><button type="button" class="linkbtn ask-again" hidden>다시 묻기</button>')
            # 팝업 안에 두면 '이 여행에서 찾기'가 이 글까지 뒤지므로 밖에 둔다
            + f'<script type="application/json" id="ask-cfg">{data}</script>')
