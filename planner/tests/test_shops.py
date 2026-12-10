import copy
import json
import sys
import unittest
from pathlib import Path

PLANNER = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PLANNER))
import build  # noqa: E402,F401  (shops 가 build 를 쓴다)
import shops  # noqa: E402

SLUG = "2027-03-fukuoka"


class ShopsTest(unittest.TestCase):
    def setUp(self):
        self.t = json.load(open(PLANNER.parent / "trips" / SLUG / "trip.json", encoding="utf-8"))
        self.S = shops.load(SLUG)

    def links(self, S=None):
        return {x["shop"]["name"]: x for x in shops.link(self.t, S or self.S)}

    def test_trip_is_not_changed(self):
        before = copy.deepcopy(self.t)
        shops.link(self.t, self.S)
        self.assertEqual(before, self.t)

    def test_links_follow_route(self):
        L = self.links()
        self.assertEqual([l["day"] for l in L["LAKOLE 캐널시티 하카타점"]["links"]], [1])
        self.assertEqual([l["day"] for l in L["텐진 로프트"]["links"]], [3])
        self.assertTrue(all(l["walk"] <= shops.walk_min(self.S["near_km"]) for x in L.values() for l in x["links"]))

    def test_required_and_block_links(self):
        L = shops.link(self.t, self.S)
        self.assertEqual(sum(bool(x["shop"].get("required")) for x in L), 16)
        self.assertEqual(len(L), 24)
        self.assertTrue(all(l.get("bid") for x in L for l in x["links"]))
        self.assertIn("sh-fold", shops.section(SLUG, self.t, self.S, L))

    def test_illustrated_map_splits_regions(self):
        L = shops.link(self.t, self.S)
        html = shops.svg_map(self.t, self.S, L, 0, [x["n"] for x in L])
        self.assertIn("후쿠오카 시내 여행 안내도", html)
        self.assertNotIn("유후인 여행 안내도", html)  # 전체 보기엔 유후인 지도를 띄우지 않는다
        html2 = shops.svg_map(self.t, self.S, L, 2, [x["n"] for x in L if any(l["day"] == 2 for l in x["links"])])
        self.assertIn("유후인 여행 안내도", html2)
        self.assertIn("크룸 하카타", html)
        self.assertIn("하카타역", html)
        self.assertEqual(html.count('data-open="shop-'), 23)

    def test_real_basemap_projection_and_pins(self):
        P, tiles, scale_m, scale_px = shops._basemap([[33.59,130.39],[33.60,130.42]])
        a, b = P([33.59,130.39]), P([33.60,130.42])
        self.assertLess(a[0], b[0])
        self.assertGreater(a[1], b[1])
        self.assertIn("https://cyberjapandata.gsi.go.jp/xyz/pale/", tiles)
        self.assertIn("data-gsi-src=", tiles)
        self.assertNotIn(' href=', tiles)
        self.assertGreater(scale_m, 0)
        self.assertGreater(scale_px, 0)
        L = shops.link(self.t, self.S)
        order = [x["n"] for x in L]
        html = shops.svg_map(self.t, self.S, L, 0, order, slug=SLUG)
        self.assertEqual(html.count('class="sm-pin-motion"'), 23)
        # 전체 보기: 소품샵 중심, 유후인은 2일차를 골랐을 때만, 지도 위 날짜 칩으로 그 날 지도로
        self.assertNotIn("yufuin-basemap.webp", html)
        self.assertIn('class="sm-day-chips"', html)
        self.assertIn("yufuin-basemap.webp", shops.svg_map(self.t, self.S, L, 2, [x["n"] for x in L if any(l["day"] == 2 for l in x["links"])], slug=SLUG))
        self.assertIn('class="sm-layer sm-layer-routes sm-stops sm-day-layer"', html)
        order3 = [x["n"] for x in L if any(l["day"] == 3 for l in x["links"])]
        html3 = shops.svg_map(self.t, self.S, L, 3, order3, slug=SLUG)
        self.assertIn("sm-route-flow", html3)
        self.assertIn('viewBox="0 0 720 405"', html3)
        self.assertIn("fukuoka-city-basemap.webp", html3)
        self.assertIn("data-art-src=", html3)
        self.assertIn('data-layer="base"', html3)
        self.assertIn('data-layer="routes"', html3)
        self.assertIn('data-layer="landmarks"', html3)
        self.assertIn('data-layer="pins"', html3)
        self.assertIn('data-smlayer="routes"', html3)
        self.assertIn('data-smlayer="landmarks"', html3)
        self.assertIn('data-smlayer="required-only"', html3)

    def test_art_basemap_calibration(self):
        ctx = self.S["map_context"][0]
        F, m_per_px, resid = shops._fit_affine(ctx["basemap_control"]["points"])
        self.assertLess(resid, 200)
        self.assertGreater(m_per_px, 1)
        x, y = F([33.5897, 130.4207])
        self.assertLess(abs(x - 2280), 40)
        self.assertLess(abs(y - 720), 40)

    def test_art_basemap_day_pins_inside_canvas(self):
        import re
        L = shops.link(self.t, self.S)
        for d in (1, 2, 3, 4):
            order = [x["n"] for x in L if any(l["day"] == d for l in x["links"])]
            if not order:
                continue
            html = shops.svg_map(self.t, self.S, L, d, order, slug=SLUG)
            for tx, ty in re.findall(r'class="sm-pin[^"]*"[^>]*transform="translate\(([-\d.]+)[ ,]([-\d.]+)\)', html):
                self.assertTrue(0 <= float(tx) <= 720 and 0 <= float(ty) <= 405, (d, tx, ty))

    def test_walk_routes_follow_roads_with_times(self):
        walks = shops.load_walks(SLUG).get("legs", {})
        legs = [ab for d, pairs in shops.route_legs(self.t, self.S) if d == 3 for ab in pairs]
        self.assertTrue(legs)
        for a, b in legs:
            leg = walks.get(shops.leg_key(a, b))
            self.assertIsNotNone(leg, "planner/walk_routes.py 를 다시 돌려 주세요")
            self.assertGreater(len(leg["line"]), 2)
        L = shops.link(self.t, self.S)
        order3 = [x["n"] for x in L if any(l["day"] == 3 for l in x["links"])]
        html3 = shops.svg_map(self.t, self.S, L, 3, order3, slug=SLUG)
        self.assertIn('class="sm-walk-tag', html3)
        self.assertIn("sm-walk-chain", html3)
        self.assertIn("약 ", html3)
        self.assertIn("OpenStreetMap", html3)

    def test_day_view_shows_stops_and_distance_to_route(self):
        L = shops.link(self.t, self.S)
        order3 = [x["n"] for x in L if any(l["day"] == 3 for l in x["links"])]
        html3 = shops.svg_map(self.t, self.S, L, 3, order3, slug=SLUG)
        self.assertIn('class="sm-stop"', html3)
        self.assertIn('class="sm-near"', html3)
        self.assertIn('data-smlayer="near"', html3)
        sec = shops.section(SLUG, self.t, self.S, L)
        self.assertIn("동선(", sec)
        self.assertIn('data-bid="', sec)

    def test_block_near_matches_trip_block_ids(self):
        # link()는 trip.json 블록 id, 일정 표·보드는 blk-i-j 를 쓴다: 둘 다 맞아야 보드 카드에 '근거리 소품샵'이 뜬다
        L = shops.link(self.t, self.S)
        hits = 0
        for i, d in enumerate(self.t["days"], 1):
            for j, b in enumerate(d["blocks"], 1):
                if shops.block_near(L, i, f"blk-{i}-{j}", "", b.get("id")):
                    hits += 1
        self.assertGreaterEqual(hits, 10)

    def test_shop_map_focus_excludes_distant_landmarks(self):
        L = shops.link(self.t, self.S)
        order = [x["n"] for x in L]
        html = shops.svg_map(self.t, self.S, L, 0, order)
        self.assertNotIn("후쿠오카 타워", html)
        self.assertNotIn("오호리공원역", html)
        self.assertIn("하카타역", html)
        self.assertIn("텐진역", html)
        self.assertIn("야쿠인역", html)
        self.assertEqual(html.count('data-open="shop-'), 23)
        order4 = [x["n"] for x in L if any(l["day"] == 4 for l in x["links"])]
        html4 = shops.svg_map(self.t, self.S, L, 4, order4)
        self.assertNotIn("후쿠오카 타워", html4)
        self.assertIn("하카타역", html4)

    def test_closed_weekday_is_not_linked(self):
        S = copy.deepcopy(self.S)
        loft = next(s for s in S["shops"] if s["name"] == "텐진 로프트")
        loft["closed_wd"] = [0]  # 3일차 3/1 은 월요일
        x = self.links(S)["텐진 로프트"]
        self.assertNotIn(3, [l["day"] for l in x["links"]])
        self.assertIn(3, [c["day"] for c in x["closed"]])

    def test_section_renders_without_times(self):
        L = shops.link(self.t, self.S)
        html = shops.section(SLUG, self.t, self.S, L)
        self.assertIn('id="shops"', html)
        self.assertEqual(html.count('class="sh-row"'), len(self.S["shops"]))


if __name__ == "__main__":
    unittest.main()
