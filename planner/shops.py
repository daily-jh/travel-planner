"""소품샵: trips/<폴더>/shops.json 의 가게를 일정 동선 근처에 자동으로 붙인다.

build.py가 부른다. 표준 라이브러리만 쓴다. 화면 동작은 planner/shops.js.
- 시간은 배정하지 않는다. 날짜마다 '근처 소품샵' 후보로만 붙이고, 기존 일정(trip.json)은 건드리지 않는다.
- 붙이는 기준: 그 날 일정 장소(이동 줄 제외) 중 가장 가까운 곳과의 직선거리가 near_km(기본 1.2km) 안,
  그 요일에 정기휴일이 아니어야 한다. 근처 일정 시각이 모두 영업시간 밖이면 경고를 단다.
- 일정 장소 좌표: shops.json anchors(장소 이름 일부가 맞으면) → 없으면 trip.json areas[줄의 area].
"""
import json
import math
import os
import re

import build as B

WALK_KMH = 4.5      # 걷는 속도
DETOUR = 1.3        # 직선거리 → 실제 걷는 길 보정
WK = "월화수목금토일"
DAY_COLORS = ["#b8325e", "#2f5ea3", "#9a6410", "#1f7a6f", "#6d43a6", "#4f6b1f", "#a3441f"]  # 지도에서 1일차·2일차… 구분 (밝은 그림 위라 고정색)
WALK_FAR_MIN = 30   # 소품샵 지도 연결선: 이보다 오래 걸리는 구간은 점선 + "걸으면 약 N분"
STRONG_MIN = 8      # 가장 가까운 날이 아니어도 이만큼 가까우면 그 날에도 붙인다


def load(slug):
    p = os.path.join(B.ROOT, "trips", slug, "shops.json")
    if not os.path.isfile(p):
        return None
    S = json.load(open(p, encoding="utf-8"))
    S["_walks"] = load_walks(slug).get("legs", {})  # 받아 둔 실제 도보 길 (planner/walk_routes.py)
    return S


def km(a, b):
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 6371 * 2 * math.asin(math.sqrt(h))


def walk_min(d):
    return max(1, round(d * DETOUR / WALK_KMH * 60))


def hm(s):
    m = re.match(r"\s*(\d{1,2}):(\d{2})", s or "")
    return int(m.group(1)) * 60 + int(m.group(2)) if m else None


def anchors(t, S):
    """[(날짜 번호, [{label, xy, start, bid}])] 이동 줄은 빼고, 좌표를 모르는 줄도 뺀다."""
    named = S.get("anchors", {})
    areas = t.get("areas", {})
    out = []
    for i, d in enumerate(t["days"], 1):
        pts = []
        for j, b in enumerate(d["blocks"], 1):
            if b["type"] == "이동":
                continue
            place = B.plain(b["place"])
            key = next((k for k in named if k in place), None)
            if key:
                xy, label = named[key], key
            elif b.get("area") in areas:
                xy, label = areas[b["area"]], (f'숙소({b["area"]})' if b["type"] == "숙소" else b["area"])
            else:
                continue
            pts.append({"label": label, "xy": xy, "start": hm(b["time"]), "bid": b.get("id") or f"blk-{i}-{j}"})
        out.append((i, pts))
    return out


def _in_ctx(ctx, xy):
    return km(ctx["center"], xy) <= ctx.get("radius_km", 8)


def leg_key(a, b):
    return f"{a[0]:.5f},{a[1]:.5f}>{b[0]:.5f},{b[1]:.5f}"


def leg_min(leg):
    return max(1, round(leg["s"] / 60))


def route_legs(t, S):
    """[(날짜 번호, [(a, b), ...])] 지도 권역 안에서 일정 순서대로 이어지는 걷는 구간 (80m 안 같은 곳은 하나로)."""
    out = []
    for i, ps in anchors(t, S):
        pairs = []
        for ctx in S.get("map_context", []):
            pts = []
            for p in ps:
                if _in_ctx(ctx, p["xy"]) and (not pts or km(pts[-1], p["xy"]) >= 0.08):
                    pts.append(p["xy"])
            pairs += list(zip(pts, pts[1:]))
        out.append((i, pairs))
    return out


def _dist(m):
    return f"{m / 1000:.1f}km" if m >= 1000 else f"{round(m, -1):.0f}m"


def load_walks(slug):
    """planner/walk_routes.py 가 받아 둔 도보 경로. 없으면 빈 dict (지도는 직선 + 추정 시간)."""
    p = os.path.join(B.ROOT, "trips", slug, "walk_routes.json") if slug else ""
    return json.load(open(p, encoding="utf-8")) if p and os.path.isfile(p) else {}


def link(t, S):
    """가게마다 붙는 날짜 [{day, km, walk, at, warn}] 와 가장 가까운 날(멀어도), 쉬는 날을 계산한다."""
    near = float(S.get("near_km", 1.2))
    days = anchors(t, S)
    res = []
    for n, s in enumerate(S["shops"], 1):
        o, c = hm(s.get("open")), hm(s.get("close"))
        links, closed, best = [], [], None
        for i, pts in days:
            wd = B.d_of(t["days"][i - 1]["date"]).weekday()
            if not pts:
                continue
            ds = sorted(((km(s["xy"], p["xy"]), p) for p in pts), key=lambda x: (round(x[0], 3), x[1]["label"].startswith("숙소")))
            d0, p0 = ds[0]
            cand = {"day": i, "km": round(d0, 2), "walk": walk_min(d0), "at": p0["label"], "wd": WK[wd], "bid": p0["bid"], "xy": p0["xy"]}
            if best is None or d0 < best["km"]:
                best = dict(cand)
            if d0 > near:
                continue
            if wd in s.get("closed_wd", []):
                closed.append(cand)
                continue
            # 근처(near 안) 일정 가운데 영업시간 안에 있는 줄이 있으면 그 줄을 기준으로
            inside = [(d, p) for d, p in ds if d <= near]
            fit = [(d, p) for d, p in inside if p["start"] is None or o is None or c is None or o <= p["start"] < c - 20]
            if fit:
                d1, p1 = fit[0]
                cand.update(km=round(d1, 2), walk=walk_min(d1), at=p1["label"], bid=p1["bid"], xy=p1["xy"], warn="")
            else:
                st = min(p["start"] for _, p in inside if p["start"] is not None)
                cand["warn"] = f'근처 일정 시간({st // 60:02d}:{st % 60:02d}~)엔 닫혀 있을 수 있어요 · 영업 {s.get("open")}~{s.get("close")}'
            links.append(cand)
        # 하카타역처럼 날마다 지나가는 곳 때문에 모든 날에 붙지 않게: 가장 가까운 날 + 걸어서 STRONG_MIN분 안이고 시간도 맞는 날만
        ok = [l for l in links if not l["warn"]]
        if ok:
            top = min(l["km"] for l in ok)
            links = [l for l in ok if l["km"] <= top + 0.05 or l["walk"] <= STRONG_MIN]
        elif links:
            links = [min(links, key=lambda l: l["km"])]
        # 화면에 보이는 걸음 시간은 받아 둔 실제 도보 길이 있으면 그 값 (어느 날에 붙일지는 위의 직선거리 기준 그대로)
        for l in links + [best] if best else links:
            leg = S.get("_walks", {}).get(leg_key(s["xy"], l["xy"]))
            if leg:
                l.update(walk=leg_min(leg), m=leg["m"], real=True)
        res.append({"n": n, "shop": s, "links": sorted(links, key=lambda x: x["km"]), "closed": closed, "best": best})
    return res


# ---------------------------------------------------------------- 지도(SVG): 그 날 동선 + 가게 핀
def _proj(pts, w=600, h=250, pad=34):
    lat0 = sum(p[0] for p in pts) / len(pts)
    k = math.cos(math.radians(lat0))
    xs = [p[1] * k for p in pts]
    ys = [-p[0] for p in pts]
    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
    span = max(x1 - x0, (y1 - y0) * (w - 2 * pad) / (h - 2 * pad), 0.004)
    sc = (w - 2 * pad) / span
    ox = pad + ((w - 2 * pad) - (x1 - x0) * sc) / 2
    oy = pad + ((h - 2 * pad) - (y1 - y0) * sc) / 2
    return lambda p: (round(ox + (p[1] * k - x0) * sc, 1), round(oy + (-p[0] - y0) * sc, 1)), sc


def _smooth(xy):
    """점을 부드러운 곡선으로 (Catmull-Rom → 베지어). 손으로 그은 동선 느낌."""
    if len(xy) < 2:
        return ""
    d = f"M{xy[0][0]},{xy[0][1]}"
    for k in range(len(xy) - 1):
        p0, p1, p2 = xy[k - 1] if k else xy[k], xy[k], xy[k + 1]
        p3 = xy[k + 2] if k + 2 < len(xy) else p2
        c1 = (round(p1[0] + (p2[0] - p0[0]) / 6, 1), round(p1[1] + (p2[1] - p0[1]) / 6, 1))
        c2 = (round(p2[0] - (p3[0] - p1[0]) / 6, 1), round(p2[1] - (p3[1] - p1[1]) / 6, 1))
        d += f" C{c1[0]},{c1[1]} {c2[0]},{c2[1]} {p2[0]},{p2[1]}"
    return d



def _mercator(xy):
    lat, lon = xy
    lat = max(-85.05112878, min(85.05112878, lat))
    return ((lon + 180) / 360, (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2)


def _basemap(pts, w=720, h=350, pad=54):
    """Web Mercator projection and bounded GSI tiles, fetched only when map is opened."""
    xy = [_mercator(p) for p in pts]
    xs, ys = zip(*xy)
    mx, my = (min(xs)+max(xs))/2, (min(ys)+max(ys))/2
    span = max((max(xs)-min(xs))/(w-2*pad), (max(ys)-min(ys))/(h-2*pad), 0.002/360/(w-2*pad))
    left, top = mx-w*span/2, my-h*span/2
    def P(p):
        x,y = _mercator(p)
        return round((x-left)/span, 1), round((y-top)/span, 1)
    z = max(12, min(17, round(math.log2(1/(256*span)))))
    n = 2**z
    size = 1/(n*span)
    tiles = []
    for tx in range(math.floor(left*n), math.ceil((left+w*span)*n)):
        for ty in range(math.floor(top*n), math.ceil((top+h*span)*n)):
            if not (0 <= tx < n and 0 <= ty < n):
                continue
            x,y = (tx/n-left)/span, (ty/n-top)/span
            # A fractional overlap avoids subpixel seams; tile geography remains projected.
            url = f"https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{tx}/{ty}.png"
            tiles.append(f'<image class="sm-tile" data-gsi-src="{url}" x="{x:.3f}" y="{y:.3f}" width="{size+.15:.3f}" height="{size+.15:.3f}" preserveAspectRatio="none"/>')
    lat = sum(p[0] for p in pts)/len(pts)
    mpp = 40075016.686 * math.cos(math.radians(lat)) * span
    length = min((100, 200, 500, 1000, 2000, 5000), key=lambda m: abs(m/mpp-82))
    return P, "".join(tiles), length, round(length/mpp,1)


def _fit_affine(points):
    """기준점 [[위도, 경도, 그림 x, 그림 y], ...]로 경위도 → 그림 픽셀 1차 변환을 최소제곱으로 맞춘다.
    그림은 사람이 그린(생성한) 지도라 축척이 정확히 맞지 않으므로, 경계 두 점 대신 알아볼 수 있는 장소 여러 곳에 맞춘다."""
    def solve(rows, rhs):
        # 3x3 정규방정식 (A^T A) c = A^T b
        m = [[sum(r[i] * r[j] for r in rows) for j in range(3)] + [sum(r[i] * y for r, y in zip(rows, rhs))] for i in range(3)]
        for c in range(3):
            piv = max(range(c, 3), key=lambda r: abs(m[r][c]))
            m[c], m[piv] = m[piv], m[c]
            for r in range(3):
                if r != c:
                    f = m[r][c] / m[c][c]
                    m[r] = [a - f * b for a, b in zip(m[r], m[c])]
        return [m[i][3] / m[i][i] for i in range(3)]
    lat0 = sum(p[0] for p in points) / len(points)
    lon0 = sum(p[1] for p in points) / len(points)
    rows = [(p[1] - lon0, p[0] - lat0, 1.0) for p in points]
    cx = solve(rows, [p[2] for p in points])
    cy = solve(rows, [p[3] for p in points])

    def F(xy):
        u, v = xy[1] - lon0, xy[0] - lat0
        return cx[0] * u + cx[1] * v + cx[2], cy[0] * u + cy[1] * v + cy[2]
    m_per_px = 111320 * math.cos(math.radians(lat0)) / math.hypot(cx[0], cy[0])
    resid = max(math.hypot(F(p[:2])[0] - p[2], F(p[:2])[1] - p[3]) for p in points) * m_per_px
    return F, m_per_px, resid


def _art_basemap(ctx, coords, w=720, h=405, pad=130, min_w=900):
    """일러스트 바탕 지도: 그림 전체에서 이 지도에 필요한 부분만 16:9로 잘라 확대한다 (그림 좌표계 기준)."""
    cal = ctx["basemap_control"]
    iw, ih = cal["size"]
    F, m_per_px, _ = _fit_affine(cal["points"])
    pts = [F(p) for p in coords]
    pts = [p for p in pts if -pad <= p[0] <= iw + pad and -pad <= p[1] <= ih + pad] or [(iw / 2, ih / 2)]
    x0, x1 = min(p[0] for p in pts) - pad, max(p[0] for p in pts) + pad
    y0, y1 = min(p[1] for p in pts) - pad, max(p[1] for p in pts) + pad
    cw = min(iw, max(min_w, x1 - x0, (y1 - y0) * w / h))
    ch = cw * h / w
    if ch > ih:
        ch, cw = ih, ih * w / h
    cx0 = min(max((x0 + x1) / 2 - cw / 2, 0), iw - cw)
    cy0 = min(max((y0 + y1) / 2 - ch / 2, 0), ih - ch)
    sc = w / cw

    def P(p):
        x, y = F(p)
        return round((x - cx0) * sc, 1), round((y - cy0) * sc, 1)
    mpu = m_per_px / sc
    length = min((100, 200, 500, 1000, 2000), key=lambda m: abs(m / mpu - 82))
    frame = (round(-cx0 * sc, 1), round(-cy0 * sc, 1), round(iw * sc, 1), round(ih * sc, 1))
    return P, length, round(length / mpu, 1), frame


def illustrated_map(t, S, L, v, order, slug=""):
    """Coordinate-based local illustrations; supports 16:9 4-layer custom basemap and GSI fallback."""
    e = B.e
    panels = []
    walks = S.get("_walks") or load_walks(slug).get("legs", {})
    chip_days = sorted({l["day"] for x in L for l in x["links"]})
    chips_done = False
    for ctx in S.get("map_context", []):
        if not v and ctx.get("show_in_all") is False:
            continue  # 유후인처럼 하루만 가는 곳은 그 날짜를 골랐을 때만 지도를 띄운다
        matches = lambda xy: km(ctx["center"], xy) <= ctx.get("radius_km", 8)
        selected = [(k, L[n-1]) for k, n in enumerate(order, 1) if matches(L[n-1]["shop"]["xy"])]
        if not selected:
            continue
        shop_coords = [x["shop"]["xy"] for _, x in selected]
        near_shop = lambda xy: min(km(xy, q) for q in shop_coords) <= 0.85
        features = [p for p in ctx["points"] if (not v or v in p.get("days", []))
                    and near_shop(p["xy"])]
        # 날짜별 주요 일정 장소 (같은 곳 80m 안은 하나로). 하루 보기면 그 날만, 전체 보기면 모든 날을 겹친다
        stops = {}
        for i, ps in anchors(t, S):
            if v and i != v:
                continue
            for p in ps:
                # 권역 이름 자체(예: '유후인')는 실제 장소가 아니라 지역 중심점이라 점으로 찍지 않는다
                if matches(p["xy"]) and p["label"] != ctx["region"] and not any(km(q["xy"], p["xy"]) < 0.08 for q in stops.get(i, [])):
                    stops.setdefault(i, []).append(p)
        route = [p for ps in stops.values() for p in ps]

        bart = ctx.get("basemap_art")
        art_file = os.path.join(B.ROOT, "trips", slug, bart) if (slug and bart) else ""
        is_layered = bool(bart and ctx.get("basemap_control") and (not slug or os.path.isfile(art_file)))
        vw, vh = (720, 405) if is_layered else (720, 350)

        if is_layered:
            # 확대 범위: 가게 + 가까운 역·공원 + 그 날 동선. 그림 밖(유후인 등)은 빠진다
            P, scale_m, scale_px, (fx, fy, fw, fh) = _art_basemap(ctx, shop_coords + [p["xy"] for p in features] + ([p["xy"] for p in route] if v else []))
            ver = B.asset_ver(art_file) if os.path.isfile(art_file) else "1"
            # 그림은 지도를 펼칠 때 불러온다 (shops.js). 그림 전체를 놓고 보이는 칸만 잘라 보여 준다
            layer01 = (
                f'<g class="sm-layer sm-layer-base" data-layer="base">'
                f'<image class="sm-custom-basemap" data-art-src="{e(bart)}?v={ver}" x="{fx}" y="{fy}" width="{fw}" height="{fh}" preserveAspectRatio="none"/>'
                f'</g>'
            )
            meta_html = (
                '<div class="sm-map-meta">'
                '<span class="sm-tile-status" aria-live="polite">지도를 열면 그림을 불러와요.</span>'
                '<span>그림 지도라 위치는 대략이에요</span>' + (f'<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">도보 길: © OpenStreetMap</a>' if walks else '') +
                '</div>'
            )
        else:
            coords = shop_coords + [p["xy"] for p in features]
            P, tile_html, scale_m, scale_px = _basemap(coords, w=vw, h=vh, pad=50)
            layer01 = (
                '<g class="sm-grid" aria-hidden="true">' +
                "".join(f'<path d="M{x} 0V{vh}"/>' for x in range(32, vw, 32)) +
                "".join(f'<path d="M0 {y}H{vw}"/>' for y in range(32, vh, 32)) + '</g>'
                f'<g class="sm-base-tiles" aria-hidden="true">{tile_html}</g>'
            )
            meta_html = (
                '<div class="sm-map-meta">'
                '<span class="sm-tile-status" aria-live="polite">지도를 열면 배경을 불러와요.</span>'
                '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener">지도: 일본 국토지리원 (GSI)</a>' + (f'<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">도보 길: © OpenStreetMap</a>' if walks else '') +
                '</div>'
            )

        # 켜고 끄기: 일정(동선·장소), 동선까지 거리, 역·공원 라벨, 필수만 + 전체 보기에선 날짜별로 겹쳐 보기
        day_keys = sorted(stops)
        layer_toggles = (
            '<div class="sm-layer-toggles" role="group" aria-label="지도에 보일 것">'
            '<label><input type="checkbox" checked data-smlayer="routes"> 일정 동선</label>'
            + ('<label><input type="checkbox" checked data-smlayer="near"> 동선까지 거리</label>' if v else '')
            + '<label><input type="checkbox" checked data-smlayer="landmarks"> 역·공원 라벨</label>'
            '<label><input type="checkbox" data-smlayer="required-only"> 필수 소품샵만</label>'
            '</div>'
            # 날짜 칩: 누르면 그 날 지도로 바뀐다 (위 날짜 탭과 같은 동작). 전체는 소품샵 중심에 모든 날 동선을 겹쳐 보여 준다
            + ('<div class="sm-day-chips" role="group" aria-label="날짜별 지도">'
               f'<button type="button" data-shv="0" aria-pressed="{str(not v).lower()}"><i></i>전체</button>'
               + "".join(f'<button type="button" data-shv="{d}" aria-pressed="{str(v == d).lower()}" style="--dc:{DAY_COLORS[(d - 1) % len(DAY_COLORS)]}"><i></i>{d}일차</button>' for d in chip_days)
               + '</div>' if not chips_done and len(chip_days) > 1 else '')
        )
        chips_done = True

        # Layer 01: Base Map
        g = [f'<rect width="{vw}" height="{vh}" rx="12" class="sm-paper"/>', layer01]
        if not is_layered:
            for p in features:
                if p["kind"] == "park":
                    x, y = P(p["xy"])
                    g.append(f'<g class="sm-fallback-park"><ellipse cx="{x}" cy="{y}" rx="26" ry="18" class="sm-green sm-park-halo"/><ellipse cx="{x}" cy="{y}" rx="20" ry="12" class="sm-green"/></g>')
                    g.append(f'<path d="M{x-12},{y+4} Q{x},{y-10} {x+12},{y+4}" class="sm-water sm-fallback-park"/>')

        # Layer 02: Routes SVG — 받아 둔 도보 경로(walk_routes.json)가 있으면 실제 길을 따라, 없으면 점선 직선
        route_g = []
        day_legs = {d: [(a, b) for a, b in pairs if _in_ctx(ctx, a) and _in_ctx(ctx, b)]
                    for d, pairs in route_legs(t, S) if d in stops}
        legs = day_legs.get(v, []) if v else []
        inside = lambda q, m=10: m <= q[0] <= vw - m and m <= q[1] <= vh - m
        tag_cands = []
        for d in day_keys:
            route_g.append(f'<g class="sm-layer sm-layer-routes sm-visit-route sm-day-layer" data-layer="routes" data-day="{d}" style="--dc:{DAY_COLORS[(d - 1) % len(DAY_COLORS)]}">')
            for a, b in day_legs.get(d, []):
                leg = walks.get(leg_key(a, b))
                line = [P(q) for q in (leg["line"] if leg else [a, b])]
                mins = leg_min(leg) if leg else max(1, round(km(a, b) * DETOUR / WALK_KMH * 60))
                dp = "M" + " L".join(f"{x},{y}" for x, y in line)
                far = mins > WALK_FAR_MIN   # 이 정도면 실제로는 지하철·버스로 갈 구간: 점선으로 흐리게
                cls = "sm-walk" + ("" if leg else " sm-walk-guess") + (" sm-walk-far" if far else "")
                route_g.append(f'<g class="{cls}"><path class="sm-route sm-route-under" d="{dp}" pathLength="1"/><path class="sm-route sm-illustrated-route" d="{dp}" pathLength="1"/>'
                               f'<path class="sm-route sm-route-flow" d="{dp}" pathLength="1"/><title>걸어서 약 {mins}분{"" if leg else " (직선거리로 추정)"}</title></g>')
                seg = [q for q in line if inside(q, 34)]
                if seg and v:
                    tag_cands.append((seg, f"걸으면 약 {mins}분" if far else f"약 {mins}분", leg, far, (a, b), mins))
            route_g.append('</g>')
        # 주요 일정 장소: 날짜 색 점. 하루 보기는 시각·이름 라벨(자리 있으면), 전체 보기는 점 안에 날짜 숫자
        stop_cands = []
        for d in day_keys:
            dc = DAY_COLORS[(d - 1) % len(DAY_COLORS)]
            dots = []
            for p in stops[d]:
                x, y = P(p["xy"])
                if not inside((x, y), 6):
                    continue
                st = f'{p["start"] // 60:02d}:{p["start"] % 60:02d}' if p["start"] is not None else ""
                name = p["label"]
                dots.append(f'<g class="sm-stop" transform="translate({x} {y})"><circle r="{6.5 if v else 7.5}"/>'
                            + ('' if v else f'<text y="3.4">{d}</text>') + f'<title>{d}일차 {st} {e(name)}</title></g>')
                if v:
                    stop_cands.append((x, y, f"{st} {name}".strip()))
            route_g.append(f'<g class="sm-layer sm-layer-routes sm-stops sm-day-layer" data-layer="routes" data-day="{d}" style="--dc:{dc}">{"".join(dots)}</g>')
        g.extend(route_g)

        # 가게 → 그 날 가장 가까운 일정 장소까지 걷는 길 (점선). 핀을 고르면 '약 N분'이 같이 보인다
        near_g = []
        if v:
            for k, x in selected:
                l = next((l for l in x["links"] if l["day"] == v), None)
                if not l or not l.get("xy") or l["at"] == ctx["region"] or km(x["shop"]["xy"], l["xy"]) < 0.03:
                    continue
                leg = walks.get(leg_key(x["shop"]["xy"], l["xy"]))
                line = [P(q) for q in (leg["line"] if leg else [x["shop"]["xy"], l["xy"]])]
                dpath = "M" + " L".join(f"{a},{b}" for a, b in line)
                mx, my = line[len(line) // 2]
                dist = f' · {l["m"]}m' if l.get("m") else ""
                near_g.append(f'<g class="sm-near" data-near="shop-{x["n"]}"><path d="{dpath}"/>'
                              f'<g class="sm-near-tag" transform="translate({mx} {my})"><rect x="-34" y="-9" width="68" height="18" rx="9"/><text y="4">약 {l["walk"]}분</text></g>'
                              f'<title>{e(x["shop"]["name"])} → {e(l["at"])} 걸어서 약 {l["walk"]}분{dist}</title></g>')
        if near_g:
            g.append(f'<g class="sm-layer sm-layer-near" data-layer="near">{"".join(near_g)}</g>')

        # Layer 04 prep: Interactive Pins
        pins = []
        pin_els = []
        reserved = [P(p["xy"]) for p in features]
        for k, x in selected:
            q = P(x["shop"]["xy"])
            choices = [(0,0)] + [(r*math.cos(a*math.pi/4),r*math.sin(a*math.pi/4)) for r in (24, 40, 56, 72, 88, 104) for a in range(8)]
            cand = [(round(q[0]+dx,1),round(q[1]+dy,1)) for dx,dy in choices]
            loc = next((pt for pt in cand if 17 <= pt[0] <= vw - 17 and 30 <= pt[1] <= vh - 20 and all(((pt[0]-a)/25)**2 + ((pt[1]-b)/34)**2 >= 1 for a,b in pins) and all(math.hypot(pt[0]-a,pt[1]-b)>=20 for a,b in reserved)), q)
            pins.append(loc)
            if loc != q:
                pin_els.append(f'<g class="sm-pin-connector" data-shop-connector="shop-{x["n"]}"><path class="sm-leader" d="M{q[0]},{q[1]} L{loc[0]},{loc[1]}"/><circle class="sm-anchor-dot" cx="{q[0]}" cy="{q[1]}" r="2.5"/></g>')
            pin_els.append(f'<g class="sm-pin {"sm-essential" if x["shop"].get("required") else "sm-extra"}" style="--i:{k}" data-open="shop-{x["n"]}" role="button" tabindex="-1" aria-label="{k}. {e(x["shop"]["name"])}">'
                           f'<g class="sm-pin-art" transform="translate({loc[0]} {loc[1]})"><g class="sm-pin-motion"><ellipse class="sm-pin-halo" cy="-8" rx="17" ry="18"/><path class="sm-tag" d="M0 1 C-3 -4 -12 -10 -12 -18 A12 12 0 0 1 12 -18 C12 -10 3 -4 0 1 Z"/><text class="sm-pin-number" y="-14.4">{k}</text></g></g><title>{e(x["shop"]["name"])}</title></g>')

        # Layer 03: Landmarks
        used = [(x-13,y-31,x+13,y+3) for x,y in pins]
        # 일정 장소 라벨 (하루 보기): 핀·역 라벨과 안 겹치는 자리에만
        stop_labels = []
        for x, y, text in stop_cands:
            w = 10 + len(text) * 8.2
            for a, b in ((x + 10, y - 8), (x - w - 10, y - 8), (x - w / 2, y + 10), (x - w / 2, y - 26), (x + 10, y + 6), (x + 10, y - 22), (x - w - 10, y + 6), (x - w - 10, y - 22), (x - w / 2, y + 26), (x - w / 2, y - 42)):
                bx = (a, b, a + w, b + 16)
                if a >= 4 and b >= 4 and a + w <= vw - 4 and b + 16 <= vh - 4 and all(bx[2] < c or bx[0] > dd or bx[3] < z or bx[1] > h for c, z, dd, h in used):
                    used.append(bx)
                    stop_labels.append(f'<g class="sm-stop-label"><path class="sm-leader" d="M{x},{y} L{a + w / 2 if b > y + 4 or b + 16 < y - 4 else (a if a > x else a + w)},{b + 8}"/><rect x="{a}" y="{b}" width="{w}" height="16" rx="8"/><text x="{a + 5}" y="{b + 11.5}">{e(text)}</text></g>')
                    break
        if stop_labels:
            g.append(f'<g class="sm-layer sm-layer-routes sm-stop-labels" data-layer="routes" style="--dc:{DAY_COLORS[(v - 1) % len(DAY_COLORS)]}">{"".join(stop_labels)}</g>')

        marks, captions = [], []
        icons = {
            "hotel": '<path d="M-4 3V-4M-4 0H4V3M-4 -1H-1V-3H-4M-1 0H3V-2H-1"/>',
            "station": '<rect x="-3.5" y="-4" width="7" height="6" rx="1.5"/><path d="M-2 2L-3 4M2 2L3 4M-3 -1H3"/>',
            "landmark": '<path d="M-4 3H4M-3 3V-1M3 3V-1M-5 -1L0 -5L5 -1ZM0 -1V3"/>',
            "park": '<path d="M0 4V1M-4 1L0 -5L4 1Z"/>'
        }
        for p in sorted(features, key=lambda p: {"hotel":0,"station":1,"landmark":2,"park":3}.get(p["kind"],4)):
            x,y = P(p["xy"])
            kind = p["kind"]
            name = p["label"]
            w = max(37, len(name)*10+10)
            candidates = [(x+12,y-12),(x-w-12,y-12),(x-w/2,y-27),(x-w/2,y+13),(x+12,y+13),(x-w-12,y+13),(x-w/2,y-44),(x-w/2,y+30)]
            box = next(((a,b,a+w,b+16) for a,b in candidates if a>=4 and b>=4 and a+w<=vw-4 and b+16<=vh-4 and all(a+w<c or a>d or b+16<z or b>h for c,z,d,h in used)),None)
            q = B.gmap(p.get("query") or name)
            marks.append(f'<a href="{e(q)}" target="_blank" rel="noopener" aria-label="{e(name)} 지도" class="sm-place-link"><g transform="translate({x} {y})"><rect x="-8" y="-8" width="16" height="16" rx="5" class="sm-marker sm-{e(kind)}"/><g class="sm-marker-glyph">{icons.get(kind,"")}</g></g><title>{e(name)}</title></a>')
            if box:
                a,b,d,h = box
                used.append(box)
                captions.append(f'<path class="sm-leader" d="M{x},{y} L{(a+d)/2},{(b+h)/2}"/><rect class="sm-label-bg" x="{a}" y="{b}" width="{d-a}" height="{h-b}" rx="4"/><text class="sm-context-label" x="{a+4}" y="{b+11}">{e(name)}</text>')

        g.append(f'<g class="sm-layer sm-layer-landmarks" data-layer="landmarks">{"".join(captions + marks)}</g>')

        # 걷는 시간 꼬리표: 핀·라벨과 겹치지 않는 길 위 자리에. 자리가 없으면 지도 아래 글로 적는다
        tag_els = []
        names = {tuple(p["xy"]): p["label"] for d, ps in anchors(t, S) if d == v for p in ps}
        for seg, label, leg, far, (a, b), mins in tag_cands:
            w = 16 + len(label) * 8.5
            cum = [0]
            for p0, p1 in zip(seg, seg[1:]):
                cum.append(cum[-1] + math.hypot(p1[0] - p0[0], p1[1] - p0[1]))
            spot = None
            for off in (0, 13, -13):
                for frac in (.5, .4, .6, .3, .7, .2, .8):
                    k = next((n for n, c in enumerate(cum) if c >= cum[-1] * frac), len(seg) - 1)
                    x, y = seg[k][0], seg[k][1] + off
                    bx = (x - w / 2, y - 9, x + w / 2, y + 9)
                    if bx[0] >= 4 and bx[2] <= vw - 4 and bx[1] >= 4 and bx[3] <= vh - 4 and all(bx[2] < c or bx[0] > d or bx[3] < z or bx[1] > h for c, z, d, h in used):
                        spot = (x, y, bx)
                        break
                if spot:
                    break
            if not spot:
                continue
            x, y, bx = spot
            used.append(bx)
            tag_els.append(f'<g class="sm-walk-tag{"" if leg else " is-guess"}{" is-far" if far else ""}" transform="translate({x} {y})"><rect x="{-w/2}" y="-9" width="{w}" height="18" rx="9"/>'
                           f'<path class="sm-walk-glyph" d="M{-w/2+9},-3.5 a1.6 1.6 0 1 0 .01 0 M{-w/2+9},-1.5 l-1.6 4.5 M{-w/2+9},-1.5 l1.6 4.5"/>'
                           f'<text x="{-w/2+14}" y="4">{label}</text><title>걸어서 약 {mins}분</title></g>')
        if tag_els:
            g.append(f'<g class="sm-layer sm-layer-routes sm-walk-tags" data-layer="routes" style="--dc:{DAY_COLORS[(v - 1) % len(DAY_COLORS)]}">{"".join(tag_els)}</g>')
        g.append(f'<g class="sm-layer sm-layer-pins" data-layer="pins">{"".join(pin_els)}</g>')

        unit = f"{scale_m/1000:g} km" if scale_m >= 1000 else f"{scale_m} m"
        g.append(f'<g class="sm-map-chrome" aria-hidden="true"><g class="sm-compass" transform="translate({vw - 32} 25)"><circle r="14"/><path d="M0 -8L4 5L0 2L-4 5Z"/><text y="-17" text-anchor="middle">N</text></g><g class="sm-scale" transform="translate(16 {vh - 22})"><rect x="-6" y="-13" width="{scale_px+12}" height="30" rx="5"/><path d="M0 0V4H{scale_px}V0"/><text x="{scale_px/2}" y="-3" text-anchor="middle">{unit}</text></g></g>')
        title = e(ctx["region"])
        chain = []
        for n, (a, b) in enumerate(legs):
            leg = walks.get(leg_key(a, b))
            mins = leg_min(leg) if leg else max(1, round(km(a, b) * DETOUR / WALK_KMH * 60))
            if n == 0:
                chain.append(f'<li class="sm-wc-place">{e(names.get(tuple(a), ""))}</li>')
            far = mins > WALK_FAR_MIN
            chain.append(f'<li class="sm-wc-leg{" is-far" if far else ""}">{"걸으면 " if far else ""}약 {mins}분</li><li class="sm-wc-place">{e(names.get(tuple(b), ""))}</li>')
        walk_more = (f'<ol class="sm-walk-chain sm-layer-routes" style="--dc:{DAY_COLORS[(v - 1) % len(DAY_COLORS)]}" aria-label="일정 순서대로 걷는 시간">{"".join(chain)}</ol>' if chain else "")
        legend = '<div class="sm-legend"><span class="sm-leg-hotel">숙소</span><span class="sm-leg-station">역</span><span class="sm-leg-landmark">주요 일정</span><span class="sm-leg-park">공원·호수</span><span class="sm-leg-required">필수 소품샵</span><span class="sm-leg-extra">추가 소품샵</span></div>'
        panel_cls = "sm-panel is-layered" if is_layered else "sm-panel"
        panels.append(f'<div class="{panel_cls}"><div class="sm-panel-title"><b>{title}</b><small>북쪽 ↑ · {"그림 지도 / 일정 동선" if is_layered else "지도 / 일정 동선"}</small></div>'
                      f'{layer_toggles}'
                      f'<div class="sm-canvas"><svg class="sm-svg sm-illustrated{" sm-layered-16x9" if is_layered else ""}" viewBox="0 0 {vw} {vh}" role="group" aria-label="{title} 여행 안내도">{"".join(g)}</svg></div>{meta_html}{walk_more}<div class="sm-hoverline" aria-hidden="true">번호를 선택하면 매장 상세가 열려요.</div>'
                      f'{legend}<p class="sm-context-note">{e(ctx.get("note",""))}</p></div>')
    return "".join(panels)


def svg_map(t, S, L, v, order, slug=""):
    """v=0 전체, v>=1 그 날. order: 핀 번호를 붙일 가게 번호 순서."""
    if S.get("map_context"):
        return illustrated_map(t, S, L, v, order, slug=slug)
    e = B.e
    geo = (t.get("geo") or {})
    center = (geo.get("lat"), geo.get("lon"))
    city = lambda xy: center[0] is None or km(center, xy) < 8
    shops = [L[n - 1] for n in order]
    route, labels = [], []
    if v:
        for i, pts in anchors(t, S):
            if i != v:
                continue
            for p in pts:
                if city(p["xy"]) and (not route or route[-1]["xy"] != p["xy"]):
                    route.append(p)
    else:
        used = []
        for d in t["days"]:
            for b in d["blocks"]:
                a = b.get("area")
                if a in t.get("areas", {}) and a not in used and city(t["areas"][a]):
                    used.append(a)
        sx = [x["shop"]["xy"] for x in shops]
        labels = [(a, t["areas"][a]) for a in used if any(km(t["areas"][a], q) < 1.5 for q in sx)]
    sxy = [x["shop"]["xy"] for x in shops]
    # 화면 범위: 가게와, 가게에서 1.5km 안의 일정 장소만. 먼 일정(예: 하카타역)으로 가는 선은 가장자리 밖으로 나간다
    keep = [p["xy"] for p in route if not sxy or min(km(p["xy"], q) for q in sxy) < 1.5]
    pts = keep + sxy + [xy for _, xy in labels]
    if len(pts) < 2:
        return ""
    P, sc = _proj(pts)
    g, placed = [], []

    def label(q, text, dx=7, dy=-7):
        # 겹치는 이름은 건너뛴다 (먼저 놓은 이름과 가로 60px·세로 14px 안이면)
        if any(abs(q[0] - a) < 60 and abs(q[1] - b) < 14 for a, b in placed):
            return ""
        placed.append(q)
        return f'<text class="sm-lab" x="{q[0] + dx}" y="{q[1] + dy}">{e(text)}</text>'
    if route:
        xy = [P(p["xy"]) for p in route]
        g.append(f'<path class="sm-route" d="{_smooth(xy)}" pathLength="1"/>')
        seen = set()
        for p, q in zip(route, xy):
            g.append(f'<circle class="sm-stop" cx="{q[0]}" cy="{q[1]}" r="4"/>')
            if p["label"] not in seen:
                seen.add(p["label"])
                g.append(label(q, p["label"]))
    for a, xy in labels:
        q = P(xy)
        g.append(f'<circle class="sm-stop" cx="{q[0]}" cy="{q[1]}" r="3.5"/>' + label(q, a, 6, -6))
    pins = []
    for k, x in enumerate(shops, 1):
        q = P(x["shop"]["xy"])
        while any(abs(q[0] - a) < 16 and abs(q[1] - b) < 18 for a, b in pins):  # 겹치는 핀은 옆으로 조금 비켜 꽂는다
            q = (round(q[0] + 15, 1), q[1])
        pins.append(q)
        g.append(f'<g class="sm-pin" style="--i:{k}" data-open="shop-{x["n"]}" role="button" tabindex="-1" aria-label="{k}. {e(x["shop"]["name"])}">'
                 f'<path class="sm-tag" d="M{q[0]},{q[1] + 2} l-9,-11 a11,11 0 1 1 18,0 z"/><text class="sm-no" x="{q[0]}" y="{q[1] - 12.5}">{k}</text></g>')
    cap = f'{v}일차 동선과 근처 소품샵' if v else '전체 소품샵과 일정 권역'
    return f'<svg class="sm-svg" viewBox="0 0 600 250" role="group" aria-label="{cap}">{"".join(g)}</svg>'


# ---------------------------------------------------------------- 화면
def _stars(n):
    return f'<span class="sh-stars" aria-label="AI 별점 {n}점">' + "★" * n + f'<i>{"★" * (5 - n)}</i></span>'


def _ai(s):
    return f'AI 별점 {s["stars"]} · {s["pick"]}' if s.get("stars", 0) >= 4 else ""


def section(slug, t, S, L):
    """장소 탭 '소품샵' 섹션: 날짜 고르기 + 동선 지도 + 가게 목록 + 가게 팝업."""
    if not S or not L:
        return ""
    e, rich = B.e, B.rich
    nd = len(t["days"])
    views = [(0, "전체")] + [(i, f"{i}일차") for i in range(1, nd + 1)]
    counts = {i: sum(1 for x in L if any(l["day"] == i for l in x["links"])) for i in range(1, nd + 1)}
    seg = "".join(f'<button type="button" role="tab" data-shv="{v}" aria-selected="{str(v == 0).lower()}">{lab}'
                  + (f'<small>{counts[v]}</small>' if v else f'<small>{len(L)}</small>') + '</button>' for v, lab in views)
    maps, orders = [], {}
    for v, _ in views:
        if v:
            order = [x["n"] for x in sorted((x for x in L if any(l["day"] == v for l in x["links"])), key=lambda x: next(l["km"] for l in x["links"] if l["day"] == v))]
        else:
            order = [x["n"] for x in sorted(L, key=lambda x: (min([l["day"] for l in x["links"]] or [99]), x["best"]["km"] if x["best"] else 99))]
        orders[v] = order
        m = svg_map(t, S, L, v, order, slug=slug)
        theme = e(t["days"][v - 1]["theme"]) if v else ""
        empty = ('<p class="sm-empty">이 날은 동선 근처(걸어서 약 20분 안)에 소품샵이 없어요.'
                 + (f' {theme} 날이에요.' if theme else "") + '</p>') if v and not order else ""
        maps.append(f'<figure class="sm" data-shm="{v}"{"" if v == 0 else " hidden"}>{m}{empty}'
                    f'<figcaption>{"번호 핀은 소품샵 상세, 역·숙소·관광지는 구글 지도에서 열려요. 색 선은 그 날 일정 순서대로 걷는 길, 보라 점선은 가게에서 동선까지 걷는 길이에요." if v else "번호는 목록 순서예요. 날짜 칩으로 날짜별 동선을 겹쳐 보거나 끌 수 있고, 날짜를 고르면 그 날 일정과 걷는 시간을 보여 줘요."}</figcaption></figure>')
    rows, dlgs = [], []
    for x in L:
        s, n = x["shop"], x["n"]
        ctx = []
        for v, _ in views:
            if v == 0:
                if x["links"]:
                    days = ", ".join(f'{l["day"]}일차' for l in sorted(x["links"], key=lambda l: l["day"]))
                    tag, line = f'{min(l["day"] for l in x["links"])}일차', f'{days} 동선 근처'
                else:
                    b = x["best"]
                    tag, line = "멀어요", f'가장 가까운 일정: {b["day"]}일차 {b["at"]} · 걸어서 약 {b["walk"]}분' + (f' ({_dist(b["m"])})' if b.get("m") else "")
                warn = ""
            else:
                l = next((l for l in x["links"] if l["day"] == v), None)
                if not l:
                    continue
                tag, line, warn = f'{l["walk"]}분', f'동선({l["at"]})까지 걸어서 약 {l["walk"]}분' + (f' · {_dist(l["m"])}' if l.get("m") else ""), l.get("warn", "")
            pos = orders[v].index(n) + 1 if n in orders[v] else 0
            bid_attr = f' data-bid="{e(l["bid"])}" data-at="{e(l["at"])}"' if v else ""
            ctx.append(f'<span class="sh-ctx" data-v="{v}" data-pos="{pos}"{bid_attr}{"" if v == 0 else " hidden"}><b class="sh-tag"><i>{pos}</i>{e(tag)}</b>'
                       f'<span class="sh-at">{e(line)}</span>' + (f'<span class="sh-warn">{e(warn)}</span>' if warn else "") + '</span>')
        vs = " ".join(str(v) for v, _ in views if v == 0 or any(l["day"] == v for l in x["links"]))
        off = "".join(f' <em class="sh-off">{c["day"]}일차({c["wd"]}) 휴무</em>' for c in x["closed"])
        rows.append(f'<li class="sh-row" data-shop="{n}" data-vs="{vs}" data-required="{int(bool(s.get("required")))}" style="order:{orders[0].index(n)}">'
                    f'<button type="button" class="sh-open" data-open="shop-{n}">{"".join(ctx)}'
                    f'<span class="sh-main"><b class="sh-nm">{e(s["name"])} <span class="sh-priority">{"필수" if s.get("required") else "추가"}</span></b><small>{e(s["kind"])} · {e(s["area"])}</small>'
                    f'<span class="sh-hr">{rich(re.sub(r"\s*\([^)]*\)", "", s["hours"]))}{off}</span></span>{_stars(s.get("stars", 0))}</button>'
                    f'{B.pick_bar(s["name"], _ai(s))}</li>')
        # 가게 팝업
        near_html = "".join(
            f'<li><button type="button" class="linkbtn" data-goto="day{l["day"]}">{l["day"]}일차({l["wd"]})</button> {e(l["at"])} 근처 · 걸어서 약 {l["walk"]}분'
            + (f'<small class="sh-warn">{e(l["warn"])}</small>' if l.get("warn") else "") + '</li>' for l in sorted(x["links"], key=lambda l: l["day"]))
        near_html += "".join(f'<li class="off">{c["day"]}일차({c["wd"]}) {e(c["at"])} 근처지만 쉬는 날이에요</li>' for c in x["closed"])
        if not near_html and x["best"]:
            b = x["best"]
            near_html = f'<li>일정 근처는 아니에요. 가장 가까운 곳은 {b["day"]}일차 {e(b["at"])} · 걸어서 약 {b["walk"]}분</li>'
        src = " · ".join(f'<a href="{e(u)}" target="_blank" rel="noopener">{e(lab)}</a>' for lab, u in s.get("sources", []))
        day0 = x["links"][0]["day"] if x["links"] else 0
        inner = (f'<div class="sh-head"><b class="sh-priority">{"필수 추천" if s.get("required") else "추가 후보"}</b>{_stars(s.get("stars", 0))}<span>{e(s.get("pick", ""))}</span></div>'
                 f'<h4 class="sh-h4">어느 날 동선 근처인가요</h4><ul class="sh-near">{near_html}</ul>'
                 f'<p class="sh-note">시간은 비워 뒀어요. 마음에 들면 아래 \'일정에 넣기\'로 직접 넣어요.</p>'
                 f'<dl class="kv"><dt>주소</dt><dd>{rich(s["address"])}</dd><dt>영업시간</dt><dd>{rich(s["hours"])}</dd><dt>정기휴일</dt><dd>{rich(s["closed"])}</dd>'
                 f'<dt>특징</dt><dd>{rich(s["feature"])}</dd>' + (f'<dt>팁</dt><dd>{rich(s["tip"])}</dd>' if s.get("tip") else "")
                 + f'<dt>확인</dt><dd>{e(S.get("checked", ""))} · {src}</dd></dl>'
                 f'<div class="row"><a class="btn primary" href="{B.gmap(s.get("query") or s["name"])}" target="_blank" rel="noopener">{B.MAP["name"]}에서 보기</a>'
                 + B.ed_btn(s["name"], s.get("query"), "쇼핑 · " + s["kind"], B.plain(s["hours"]), day0, area=s["area"], group="소품샵")
                 + (f'<button type="button" class="btn" data-route-day="day{day0}" data-route-query="{e(s.get("query") or s["name"])}" data-route-label="{e(s["name"])}" data-route-href="{e(B.gmap(s.get("query") or s["name"]))}">일정 지도에서 보기</button>' if day0 else "")
                 + '</div>')
        dlgs.append(B.sheet(f"shop-{n}", e(s["name"]), e(s.get("local", "")) + " · " + e(s["kind"]), inner))
    excl = S.get("excluded", [])
    ex_html = (f'<details class="sh-ex"><summary>가이드에 있었지만 뺀 곳 {len(excl)}</summary><ul>'
               + "".join(f'<li><b>{e(a)}</b><span>{e(b)}</span></li>' for a, b in excl) + '</ul></details>') if excl else ""
    near_m = walk_min(float(S.get("near_km", 1.2)))
    required = sum(bool(x["shop"].get("required")) for x in L)
    return (f'<section id="shops" class="shops-sec"><h2>{e(S.get("title", "소품샵"))}</h2>'
            f'<details class="card sh-fold"><summary><b>소품샵 {len(L)}곳</b><small>필수 {required} · 추가 {len(L)-required} · 목록 보기</small></summary>'
            '<p class="sh-foot">필수는 우선 확인할 추천 목록이며 확정 일정은 아니에요. 거리·영업시간은 추정이며 방문 전 확인하세요.</p>'
            f'<div class="seg sh-seg" role="tablist" aria-label="날짜별 소품샵">{seg}</div>'
            '<div class="sh-filters"><label>구분 <select data-shfilter><option value="all">전체</option><option value="1">필수 추천</option><option value="0">추가 후보</option></select></label><input type="search" data-shsearch placeholder="매장·지역·종류 검색" aria-label="소품샵 검색"><small data-shcount role="status"></small></div>'
            f'<details class="sh-map" open><summary>지역 안내 지도</summary>{"".join(maps)}</details>'
            f'<ul class="sh-list" aria-live="polite">{"".join(rows)}</ul>{ex_html}'
            f'<p class="sh-foot">{rich(S.get("note", ""))}</p></details></section>' + "".join(dlgs))


def block_near(L, i, bid, place, block_id=None):
    """기본 일정 블록의 근거리 소품샵. 편집 보드에서는 동일 장소일 때만 표시.
    link()의 bid는 trip.json 블록 id(있으면), 화면·보드는 'blk-i-j' 라 둘 다 맞춰 본다."""
    if not L:
        return ""
    ids = {bid, block_id} - {None}
    xs = sorted(((x, l) for x in L for l in x["links"] if l["day"] == i and l.get("bid") in ids),
                key=lambda p: (not p[0]["shop"].get("required"), p[1]["km"]))
    if not xs:
        return ""
    e = B.e
    n = len(xs)
    first = xs[0][0]["shop"]["name"]
    return (f'<button type="button" class="sh-block-near" data-shblock="{e(bid)}" data-shbids="{e(" ".join(sorted(ids)))}" data-shplace="{e(place)}" '
            f'data-goto="shops" data-shday="{i}">근거리 소품샵 {n}곳 · {e(first)}'
            f'{" 외" if n > 1 else ""} ›</button>')



def day_strip(t, L, i):
    """일정 탭 날짜 칸: 그 날 근처 소품샵 칩 (시간 없음). 일정 보드 '대안·근처에서 고르기'에도 잡히게 단추를 숨겨 둔다."""
    if not L:
        return ""
    e = B.e
    xs = sorted(((x, l) for x in L for l in x["links"] if l["day"] == i), key=lambda p: p[1]["km"])
    if not xs:
        return ""
    chips = "".join(
        f'<button type="button" class="pchip shchip" data-open="shop-{x["n"]}"><span class="nm">{"필수 · " if x["shop"].get("required") else "추가 · "}{e(x["shop"]["name"])}</span>'
        f'<span class="cost">{e(l["at"])} · 걸어서 {l["walk"]}분{" · 시간 확인" if l.get("warn") else ""}</span></button>' for x, l in xs)
    hidden = "".join(B.ed_btn(x["shop"]["name"], x["shop"].get("query"), "쇼핑 · " + x["shop"]["kind"], B.plain(x["shop"]["hours"]), i, area=x["shop"]["area"], group="근처 소품샵") for x, _ in xs)
    return (f'<details class="card sh-strip"><summary>근거리 소품샵 {len(xs)}곳 · 필수 {sum(bool(x["shop"].get("required")) for x, _ in xs)}곳</summary><div class="pchips">{chips}</div>'
            f'<div hidden>{hidden}</div><button type="button" class="linkbtn" data-goto="shops" data-shday="{i}">목록·지도 보기 ›</button></details>')


def home_btn(L, i):
    n = sum(1 for x in L or [] if any(l["day"] == i for l in x["links"]))
    return f'<button type="button" class="day-go sh-go" data-goto="shops" data-shday="{i}">근처 소품샵 {n}곳</button>' if n else ""
