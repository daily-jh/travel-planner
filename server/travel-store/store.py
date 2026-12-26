"""여행 플래너 기기 기록 저장소 (파이썬 표준 라이브러리만).

여행 플래너 사이트가 휴대폰 localStorage 에 두던 기록(tp-…: 공금·지출·체크·픽·고친 일정 등)을
지훈 님 서버 한 곳에 모아, 어느 기기에서 열어도 같은 값이 보이게 한다.

- 127.0.0.1 에만 열고, 밖에서는 `tailscale serve`(내 tailnet 기기만)로만 닿는다.
- 모든 /api/state, /api/push 요청은 저장 키(Authorization: Bearer …)가 맞아야 한다.
  서버에는 키 자체가 아니라 SHA-256 값만 둔다 (TRAVEL_KEY_SHA256).
- TRAVEL_ALLOWED_LOGIN 을 정하면 tailscale serve 가 붙이는 Tailscale-User-Login 도 같아야 한다.
- TRAVEL_LOGIN_ONLY=1 이면 그 Tailscale 계정만 맞아도 키 없이 받는다 (대시보드와 같은 방식).
  키를 기기마다 옮겨 적지 않아도 된다. 키를 함께 보내면 키도 맞아야 한다.
- CORS 는 여행 플래너 주소(TRAVEL_ORIGIN, 기본 https://daily-jh.github.io) 하나만 허용한다.
- 항목마다 마지막으로 고친 시각(t, 밀리초)을 두고, 더 늦게 고친 쪽이 남는다. 지운 항목은 v=null 로 남긴다.

자동매매·대시보드 코드와 설정은 읽지도 쓰지도 않는다.
사용: python3 store.py --data /var/lib/travel-store --host 127.0.0.1 --port 8766
"""
from __future__ import annotations

import argparse
import hashlib
import hmac
import json
import os
import re
import shutil
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

KEY_RE = re.compile(r"^tp-[A-Za-z0-9_.:/%@+=-]{1,200}$")
MAX_BODY = 2 * 1024 * 1024          # 한 번에 받는 요청
MAX_VALUE = 512 * 1024              # 항목 하나
MAX_TOTAL = 8 * 1024 * 1024         # 저장소 전체
MAX_ITEMS = 2000
SKEW_MS = 5 * 60 * 1000             # 기기 시계가 이만큼 앞서 있으면 서버 시각으로 맞춘다
FAIL_WINDOW = 600                   # 키가 틀린 요청이 10분에 20번이면 10분 동안 모두 거부
FAIL_LIMIT = 20
BACKUP_KEEP = 14


def now_ms() -> int:
    return int(time.time() * 1000)


class Store:
    def __init__(self, folder: str):
        self.folder = folder
        self.path = os.path.join(folder, "state.json")
        self.lock = threading.Lock()
        self.items: dict[str, dict] = {}
        if os.path.exists(self.path):
            with open(self.path, encoding="utf-8") as f:
                data = json.load(f)
            for k, it in (data.get("items") or {}).items():
                if valid_item(k, it):
                    self.items[k] = {"v": it["v"], "t": int(it["t"])}

    def snapshot(self) -> dict:
        with self.lock:
            return {k: dict(v) for k, v in self.items.items()}

    def merge(self, incoming: dict) -> tuple[int, dict]:
        """더 늦게 고친 항목만 받아들인다. (받아들인 개수, 합친 뒤 전체)"""
        with self.lock:
            nxt = {k: dict(v) for k, v in self.items.items()}
            took, cap = 0, now_ms() + SKEW_MS
            for k, it in incoming.items():
                t = min(int(it["t"]), cap)
                old = nxt.get(k)
                if old is None or t > old["t"] or (t == old["t"] and it["v"] != old["v"] and str(it["v"]) > str(old["v"])):
                    nxt[k] = {"v": it["v"], "t": t}
                    took += 1
            if len(nxt) > MAX_ITEMS:
                raise ValueError("too many items")
            if sum(len(k) + len(v["v"] or "") for k, v in nxt.items()) > MAX_TOTAL:
                raise ValueError("store full")
            if took:
                self._write(nxt)
                self.items = nxt
            return took, {k: dict(v) for k, v in nxt.items()}

    def _write(self, items: dict) -> None:
        os.makedirs(self.folder, exist_ok=True)
        # 하루 한 번 이전 상태를 backups/ 에 남긴다 (14개까지)
        if os.path.exists(self.path):
            bdir = os.path.join(self.folder, "backups")
            os.makedirs(bdir, exist_ok=True)
            day = time.strftime("%Y%m%d")
            dst = os.path.join(bdir, f"state-{day}.json")
            if not os.path.exists(dst):
                shutil.copy2(self.path, dst)
                olds = sorted(n for n in os.listdir(bdir) if n.startswith("state-"))
                for n in olds[:-BACKUP_KEEP]:
                    os.remove(os.path.join(bdir, n))
        tmp = self.path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump({"v": 1, "saved": now_ms(), "items": items}, f, ensure_ascii=False, separators=(",", ":"))
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, self.path)


def valid_item(k, it) -> bool:
    if not isinstance(k, str) or not KEY_RE.match(k) or k.startswith("tp-sync-") or k == "tp-site-key":
        return False
    if not isinstance(it, dict) or set(it) - {"v", "t"}:
        return False
    v, t = it.get("v"), it.get("t")
    if v is not None and (not isinstance(v, str) or len(v) > MAX_VALUE):
        return False
    return isinstance(t, int) and not isinstance(t, bool) and 0 < t < 10 ** 14


class Guard:
    """저장 키·Tailscale 계정 확인과 틀린 키 반복 차단."""

    def __init__(self, key_sha256: str, login: str = "", login_only: bool = False):
        self.digest = (key_sha256 or "").strip().lower()
        self.login = (login or "").strip().lower()
        self.login_only = bool(login_only and self.login)
        self.fails: list[float] = []
        self.lock = threading.Lock()

    def ready(self) -> bool:
        return self.login_only or bool(re.fullmatch(r"[0-9a-f]{64}", self.digest))

    def check(self, headers) -> tuple[bool, str]:
        if not self.ready():
            return False, "not configured"
        with self.lock:
            cut = time.time() - FAIL_WINDOW
            self.fails = [x for x in self.fails if x > cut]
            if len(self.fails) >= FAIL_LIMIT:
                return False, "locked"
        if self.login and (headers.get("Tailscale-User-Login") or "").strip().lower() != self.login:
            return False, "login"
        auth = headers.get("Authorization") or ""
        tok = auth[7:].strip() if auth.startswith("Bearer ") else ""
        if self.login_only and not auth:
            return True, "ok"
        if not re.fullmatch(r"[0-9a-f]{64}", self.digest):
            return False, "key"
        got = hashlib.sha256(tok.encode()).hexdigest()
        if tok and hmac.compare_digest(got, self.digest):
            return True, "ok"
        with self.lock:
            self.fails.append(time.time())
        return False, "key"


def make_handler(store: Store, guard: Guard, origin: str):
    class H(BaseHTTPRequestHandler):
        server_version = "travel-store"
        sys_version = ""

        def log_message(self, fmt, *args):   # 경로·결과만 남긴다 (키·내용 없음)
            sys.stderr.write("%s %s\n" % (self.command, fmt % args))

        def cors(self):
            if (self.headers.get("Origin") or "") == origin:
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Vary", "Origin")

        def reply(self, code: int, body: dict):
            raw = json.dumps(body, ensure_ascii=False, separators=(",", ":")).encode()
            self.send_response(code)
            self.cors()
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def do_OPTIONS(self):
            self.send_response(204)
            if (self.headers.get("Origin") or "") == origin:
                self.cors()
                self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
                self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type")
                self.send_header("Access-Control-Max-Age", "600")
                if self.headers.get("Access-Control-Request-Private-Network"):
                    self.send_header("Access-Control-Allow-Private-Network", "true")
            self.send_header("Content-Length", "0")
            self.end_headers()

        def allowed(self) -> bool:
            o = self.headers.get("Origin")
            if o is not None and o != origin:
                self.reply(403, {"error": "origin"})
                return False
            ok, why = guard.check(self.headers)
            if not ok:
                if why == "key":
                    time.sleep(0.5)
                self.reply(403 if why in ("not configured", "login", "locked") else 401, {"error": why})
                return False
            return True

        def do_GET(self):
            if self.path == "/api/health":
                return self.reply(200, {"ok": True, "ready": guard.ready()})
            if self.path != "/api/state":
                return self.reply(404, {"error": "not found"})
            if self.allowed():
                self.reply(200, {"items": store.snapshot(), "now": now_ms()})

        def do_POST(self):
            if self.path != "/api/push":
                return self.reply(404, {"error": "not found"})
            if not self.allowed():
                return
            if "application/json" not in (self.headers.get("Content-Type") or ""):
                return self.reply(415, {"error": "json only"})
            try:
                n = int(self.headers.get("Content-Length") or "0")
            except ValueError:
                n = -1
            if n <= 0 or n > MAX_BODY:
                return self.reply(413, {"error": "size"})
            try:
                data = json.loads(self.rfile.read(n).decode("utf-8"))
                items = data.get("items")
                if not isinstance(items, dict) or len(items) > MAX_ITEMS or not all(valid_item(k, v) for k, v in items.items()):
                    raise ValueError("items")
                took, merged = store.merge(items)
            except (ValueError, UnicodeDecodeError, AttributeError) as e:
                return self.reply(400, {"error": str(e)[:40] or "bad request"})
            self.reply(200, {"took": took, "items": merged, "now": now_ms()})

    return H


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default="/var/lib/travel-store")
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8766)
    a = ap.parse_args(argv)
    guard = Guard(os.environ.get("TRAVEL_KEY_SHA256", ""), os.environ.get("TRAVEL_ALLOWED_LOGIN", ""),
                  os.environ.get("TRAVEL_LOGIN_ONLY", "") == "1")
    origin = os.environ.get("TRAVEL_ORIGIN", "https://daily-jh.github.io").rstrip("/")
    if not guard.ready():
        print("travel-store: 저장 키도 Tailscale 계정 확인도 없어서 모든 요청을 거부합니다.", file=sys.stderr)
    srv = ThreadingHTTPServer((a.host, a.port), make_handler(Store(a.data), guard, origin))
    srv.serve_forever()


if __name__ == "__main__":
    main()
