"""새 여행 만들기(AI) 계약이 실제 저장소 검사기와 어긋나지 않는지 본다.

- planner/ai/contract.json 의 열거값 = check_trip.py · themes.json 의 값
- tests/fixtures/ai-draft-v2.json 예시 초안의 trip·guide 가 check_trip.check 를 오류 없이 통과
"""
import json
import os
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
PLANNER = os.path.dirname(HERE)
sys.path.insert(0, PLANNER)
import check_trip  # noqa: E402

CONTRACT = json.load(open(os.path.join(PLANNER, "ai", "contract.json"), encoding="utf-8"))
FIXTURE = json.load(open(os.path.join(HERE, "fixtures", "ai-draft-v2.json"), encoding="utf-8"))


class AiContract(unittest.TestCase):
    def test_enums_match_validator(self):
        en = CONTRACT["enums"]
        self.assertEqual(set(en["block_type"]), check_trip.TYPES)
        self.assertEqual(en["slot"], check_trip.SLOTS)
        self.assertEqual(set(en["day_color"]), check_trip.DAY_COLORS)
        self.assertEqual(set(en["cand_status"]), check_trip.STATUS)
        self.assertEqual(set(en["route_mode"]), check_trip.MODES)
        self.assertEqual(CONTRACT["required_trip"], check_trip.REQUIRED)
        themes = json.load(open(os.path.join(PLANNER, "themes.json"), encoding="utf-8"))
        self.assertEqual(set(en["theme"]), set(themes))

    def test_fixture_passes_check_trip(self):
        self.assertEqual(FIXTURE["schema_version"], CONTRACT["version"])
        with tempfile.TemporaryDirectory() as d:
            folder = os.path.join(d, FIXTURE["slug"])
            os.makedirs(folder)
            json.dump(FIXTURE["trip"], open(os.path.join(folder, "trip.json"), "w", encoding="utf-8"), ensure_ascii=False)
            json.dump(FIXTURE["guide"], open(os.path.join(folder, "guide.json"), "w", encoding="utf-8"), ensure_ascii=False)
            err, _warn, stat = check_trip.check(folder)
        self.assertEqual(err, [])
        self.assertEqual(stat["days"], 2)

    def test_fixture_is_not_a_real_trip(self):
        self.assertFalse(os.path.exists(os.path.join(os.path.dirname(PLANNER), "trips", FIXTURE["slug"])))


if __name__ == "__main__":
    unittest.main()
