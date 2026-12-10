"""소품샵 지도의 일정 연결선을 실제 걷는 길로 바꾸기 위한 도보 경로를 미리 받아 저장한다.

    python3 planner/walk_routes.py 2027-03-fukuoka      # 없는 구간만 받기
    python3 planner/walk_routes.py 2027-03-fukuoka --all  # 전부 다시 받기

- 길찾기: routing.openstreetmap.de 의 도보(foot) OSRM (오픈스트리트맵 자료, 키 없음). 한 구간씩 1초 간격으로 묻는다.
- 결과: trips/<폴더>/walk_routes.json. 빌드는 이 파일만 읽으므로 빌드·배포 때는 인터넷이 필요 없다.
- 일정(trip.json)을 바꿔 구간이 달라지면 다시 돌린다. 없는 구간은 지도에서 점선 직선 + 추정 시간으로 남는다.
"""
import json
import math
import os
import sys
import time
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build as B  # noqa: E402
import shops  # noqa: E402

API = "https://routing.openstreetmap.de/routed-foot/route/v1/foot/{a};{b}?overview=full&geometries=geojson"
SOURCE = "도보 경로: OSRM(routing.openstreetmap.de) · © OpenStreetMap 기여자"


def _simplify(pts, tol_m=4.0):
    """Douglas–Peucker. pts: [[lat, lon], ...]"""
    if len(pts) < 3:
        return pts
    lat0 = math.radians(pts[0][0])
    xy = [(p[1] * 111320 * math.cos(lat0), p[0] * 110540) for p in pts]

    def dist(p, a, b):
        (x, y), (x1, y1), (x2, y2) = p, a, b
        dx, dy = x2 - x1, y2 - y1
        if dx == dy == 0:
            return math.hypot(x - x1, y - y1)
        t = max(0, min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)))
        return math.hypot(x - x1 - t * dx, y - y1 - t * dy)
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        i, j = stack.pop()
        k, dmax = None, tol_m
        for m in range(i + 1, j):
            d = dist(xy[m], xy[i], xy[j])
            if d > dmax:
                k, dmax = m, d
        if k is not None:
            keep[k] = True
            stack += [(i, k), (k, j)]
    return [p for p, f in zip(pts, keep) if f]


def fetch(a, b):
    url = API.format(a=f"{a[1]},{a[0]}", b=f"{b[1]},{b[0]}")
    req = urllib.request.Request(url, headers={"User-Agent": "travel-planner-static-build"})
    with urllib.request.urlopen(req, timeout=30) as r:
        d = json.load(r)
    if d.get("code") != "Ok" or not d.get("routes"):
        raise RuntimeError(d.get("code"))
    rt = d["routes"][0]
    line = [[round(lat, 5), round(lon, 5)] for lon, lat in rt["geometry"]["coordinates"]]
    return {"m": round(rt["distance"]), "s": round(rt["duration"]), "line": _simplify(line)}


def main(slug, refresh=False):
    t = json.load(open(os.path.join(B.ROOT, "trips", slug, "trip.json"), encoding="utf-8"))
    S = shops.load(slug)
    if not S:
        sys.exit(f"{slug}: shops.json 없음")
    path = os.path.join(B.ROOT, "trips", slug, "walk_routes.json")
    old = json.load(open(path, encoding="utf-8")) if os.path.isfile(path) and not refresh else {}
    legs, keys = {}, []
    for _, pairs in shops.route_legs(t, S):
        for a, b in pairs:
            keys.append(shops.leg_key(a, b))
    # 가게 → 그 날 가장 가까운 일정 장소 (지도 '동선까지' 점선과 목록의 걸어서 약 N분)
    for x in shops.link(t, S):
        for l in x["links"] + ([x["best"]] if x["best"] else []):
            keys.append(shops.leg_key(x["shop"]["xy"], l["xy"]))
    for k in dict.fromkeys(keys):
        if k in old.get("legs", {}):
            legs[k] = old["legs"][k]
            continue
        a, b = (list(map(float, s.split(","))) for s in k.split(">"))
        try:
            legs[k] = fetch(a, b)
            print(f"  {k}: {legs[k]['m']}m, 약 {shops.leg_min(legs[k])}분")
        except Exception as ex:  # 받지 못한 구간은 빌드에서 직선으로 남는다
            print(f"  {k}: 실패 {ex}")
        time.sleep(1)
    out = {"source": SOURCE, "legs": legs}
    open(path, "w", encoding="utf-8").write(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(f"{slug}: 도보 구간 {len(legs)}개 → {os.path.relpath(path, B.ROOT)}")


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    for s in args or ["2027-03-fukuoka"]:
        main(s, refresh="--all" in sys.argv)
