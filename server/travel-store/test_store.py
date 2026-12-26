import hashlib
import http.client
import json
import os
import sys
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer

sys.path.insert(0, os.path.dirname(__file__))
import store  # noqa: E402

KEY = "test-key-0123456789"
ORIGIN = "https://daily-jh.github.io"


class StoreServer(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.login = ""
        self.start()

    def start(self, login=""):
        self.guard = store.Guard(hashlib.sha256(KEY.encode()).hexdigest(), login)
        self.srv = ThreadingHTTPServer(("127.0.0.1", 0), store.make_handler(store.Store(self.dir), self.guard, ORIGIN))
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()

    def tearDown(self):
        self.srv.shutdown()
        self.srv.server_close()

    def call(self, method, path, body=None, key=KEY, headers=None):
        c = http.client.HTTPConnection("127.0.0.1", self.srv.server_address[1], timeout=5)
        h = {"Origin": ORIGIN}
        if key:
            h["Authorization"] = "Bearer " + key
        if body is not None:
            h["Content-Type"] = "application/json"
        h.update(headers or {})
        c.request(method, path, body=None if body is None else json.dumps(body), headers=h)
        r = c.getresponse()
        raw = r.read()
        return r.status, dict(r.getheaders()), (json.loads(raw) if raw else None)

    def test_rejects_without_key_and_with_wrong_key(self):
        self.assertEqual(self.call("GET", "/api/state", key=None)[0], 401)
        self.assertEqual(self.call("GET", "/api/state", key="nope")[0], 401)
        self.assertEqual(self.call("GET", "/api/health", key=None)[0], 200)

    def test_fails_closed_without_configured_key(self):
        self.tearDown()
        self.srv = ThreadingHTTPServer(("127.0.0.1", 0), store.make_handler(store.Store(self.dir), store.Guard(""), ORIGIN))
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.assertEqual(self.call("GET", "/api/state")[0], 403)

    def test_other_origin_is_refused(self):
        self.assertEqual(self.call("GET", "/api/state", headers={"Origin": "https://evil.example"})[0], 403)

    def test_tailscale_login_must_match_when_set(self):
        self.tearDown()
        self.start(login="me@example.com")
        self.assertEqual(self.call("GET", "/api/state")[0], 403)
        self.assertEqual(self.call("GET", "/api/state", headers={"Tailscale-User-Login": "Me@Example.com"})[0], 200)

    def test_push_keeps_newer_values_and_tombstones_and_survives_restart(self):
        s, _, b = self.call("POST", "/api/push", {"items": {"tp-pool-a": {"v": '{"card":300000}', "t": 100}, "tp-exp-a": {"v": "[]", "t": 100}}})
        self.assertEqual((s, b["took"]), (200, 2))
        s, _, b = self.call("POST", "/api/push", {"items": {"tp-pool-a": {"v": '{"card":1}', "t": 50}, "tp-exp-a": {"v": None, "t": 200}}})
        self.assertEqual(b["took"], 1)
        self.assertEqual(b["items"]["tp-pool-a"]["v"], '{"card":300000}')
        self.assertIsNone(b["items"]["tp-exp-a"]["v"])
        self.tearDown()
        self.start()
        s, h, b = self.call("GET", "/api/state")
        self.assertEqual(b["items"]["tp-pool-a"], {"v": '{"card":300000}', "t": 100})
        self.assertEqual(h.get("Access-Control-Allow-Origin"), ORIGIN)

    def test_bad_items_are_refused(self):
        for items in ({"other": {"v": "x", "t": 1}}, {"tp-site-key": {"v": "x", "t": 1}}, {"tp-sync-cfg": {"v": "x", "t": 1}},
                      {"tp-a": {"v": 3, "t": 1}}, {"tp-a": {"v": "x", "t": "1"}}, {"tp-a": {"v": "x", "t": 1, "z": 1}}):
            self.assertEqual(self.call("POST", "/api/push", {"items": items})[0], 400, items)

    def test_clock_far_ahead_is_capped(self):
        _, _, b = self.call("POST", "/api/push", {"items": {"tp-a": {"v": "x", "t": 99999999999999 - 1}}})
        self.assertLess(b["items"]["tp-a"]["t"], store.now_ms() + store.SKEW_MS + 1000)

    def test_preflight_allows_private_network(self):
        s, h, _ = self.call("OPTIONS", "/api/push", key=None, headers={"Access-Control-Request-Method": "POST", "Access-Control-Request-Private-Network": "true"})
        self.assertEqual(s, 204)
        self.assertEqual(h.get("Access-Control-Allow-Private-Network"), "true")
        self.assertIn("Authorization", h.get("Access-Control-Allow-Headers", ""))

    def test_login_only_mode_needs_no_key_but_still_needs_the_account(self):
        self.tearDown()
        self.guard = store.Guard("", "me@example.com", login_only=True)
        self.srv = ThreadingHTTPServer(("127.0.0.1", 0), store.make_handler(store.Store(self.dir), self.guard, ORIGIN))
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.assertEqual(self.call("GET", "/api/state", key=None)[0], 403)
        self.assertEqual(self.call("GET", "/api/state", key=None, headers={"Tailscale-User-Login": "other@example.com"})[0], 403)
        self.assertEqual(self.call("GET", "/api/state", key=None, headers={"Tailscale-User-Login": "me@example.com"})[0], 200)
        self.assertEqual(self.call("GET", "/api/state", key="wrong-key", headers={"Tailscale-User-Login": "me@example.com"})[0], 401)

    def test_login_only_without_login_fails_closed(self):
        self.assertFalse(store.Guard("", "", login_only=True).ready())

    def test_site_token_lets_companions_in_once_my_device_registered_it(self):
        self.tearDown()
        site_file = os.path.join(self.dir, "site-token.json")
        self.guard = store.Guard("", "me@example.com", login_only=True, site_file=site_file)
        self.srv = ThreadingHTTPServer(("127.0.0.1", 0), store.make_handler(store.Store(self.dir), self.guard, ORIGIN))
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        tok = "a" * 64
        funnel = {"Tailscale-Funnel-Request": "?1", "X-Site-Token": tok}
        # 등록 전에는 일행이 못 들어온다
        self.assertEqual(self.call("GET", "/api/state", key=None, headers=funnel)[0], 403)
        # 일행이 스스로 등록할 수는 없다 (funnel 로 온 계정 머리는 믿지 않음)
        self.call("GET", "/api/state", key=None, headers={**funnel, "Tailscale-User-Login": "me@example.com"})
        self.assertFalse(os.path.exists(site_file))
        # 내 기기가 연결하면 등록된다
        self.assertEqual(self.call("GET", "/api/state", key=None, headers={"Tailscale-User-Login": "me@example.com", "X-Site-Token": tok})[0], 200)
        self.assertTrue(os.path.exists(site_file))
        self.assertEqual(self.call("POST", "/api/push", {"items": {"tp-pool-x": {"v": "1", "t": 5}}}, key=None, headers=funnel)[0], 200)
        self.assertEqual(self.call("GET", "/api/state", key=None, headers={**funnel, "X-Site-Token": "b" * 64})[0], 401)
        self.assertEqual(self.call("GET", "/api/state", key=None, headers={"Tailscale-Funnel-Request": "?1"})[0], 401)
        # 서버를 다시 켜도 등록은 남고, 사이트 비밀번호가 바뀌면 내 기기가 새 토큰으로 바꾼다
        g2 = store.Guard("", "me@example.com", login_only=True, site_file=site_file)
        self.assertEqual(g2.check({"Tailscale-Funnel-Request": "?1", "X-Site-Token": tok})[0], True)
        g2.register_site({"Tailscale-User-Login": "me@example.com", "X-Site-Token": "c" * 64})
        self.assertEqual(g2.check({"Tailscale-Funnel-Request": "?1", "X-Site-Token": tok})[0], False)
        self.assertEqual(g2.check({"Tailscale-Funnel-Request": "?1", "X-Site-Token": "c" * 64})[0], True)

    def test_strangers_cannot_lock_out_my_own_devices(self):
        g = store.Guard("", "me@example.com", login_only=True)
        g.fails = [__import__("time").time()] * store.FAIL_LIMIT
        self.assertEqual(g.check({"Tailscale-User-Login": "me@example.com"}), (True, "login"))
        self.assertEqual(g.check({"Tailscale-Funnel-Request": "?1", "X-Site-Token": "a" * 64})[1], "locked")

    def test_repeated_wrong_keys_lock_out(self):
        self.guard.fails = [__import__("time").time()] * store.FAIL_LIMIT
        self.assertEqual(self.call("GET", "/api/state")[0], 403)


if __name__ == "__main__":
    unittest.main()
