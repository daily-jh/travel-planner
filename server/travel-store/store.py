"""여행 플래너 기기 기록 저장소 (파이썬 표준 라이브러리만).

여행 플래너 사이트가 휴대폰 localStorage 에 두던 기록(tp-…: 공금·지출·체크·픽·고친 일정 등)을
지훈 님 서버 한 곳에 모아, 어느 기기에서 열어도 같은 값이 보이게 한다.

- 127.0.0.1 에만 열고, 밖에서는 `tailscale serve`(내 tailnet 기기만)로만 닿는다.
- 모든 /api/state, /api/push 요청은 저장 키(Authorization: Bearer …)가 맞아야 한다.
  서버에는 키 자체가 아니라 SHA-256 값만 둔다 (TRAVEL_KEY_SHA256).
- TRAVEL_ALLOWED_LOGIN 을 정하면 tailscale serve 가 붙이는 Tailscale-User-Login 도 같아야 한다.
- TRAVEL_LOGIN_ONLY=1 이면 그 Tailscale 계정만 맞아도 키 없이 받는다 (대시보드와 같은 방식).
  키를 기기마다 옮겨 적지 않아도 된다. 키를 함께 보내면 키도 맞아야 한다.
- 일행(Tailscale 없음)은 tailscale funnel 로 들어온다. 이때는 여행 플래너 공용 비밀번호로 만든
  사이트 토큰(X-Site-Token)이 맞아야 한다. 서버에는 토큰의 SHA-256 만 두고(site-token.json),
  토큰은 허용 Tailscale 계정의 요청만 등록·교체할 수 있다. 사이트 비밀번호를 바꾸면 토큰도 바뀐다.
- funnel 로 들어온 요청(Tailscale-Funnel-Request)은 Tailscale 계정 머리를 믿지 않는다.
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
# 기기마다 달라야 하는 값(나는 누구·테마 등). 예전 사이트가 올린 것도 지우고, 새로 와도 받지 않는다 (sync.js 의 SKIP 과 같게)
DEVICE_ONLY = re.compile(r"^tp-(?:me|theme|slow|phfav|hidden-trips|shop-sort)$|^tp-(?:ask-|adjust-)")
MAX_BODY = 2 * 1024 * 1024          # 한 번에 받는 요청
MAX_VALUE = 512 * 1024              # 항목 하나
MAX_TOTAL = 8 * 1024 * 1024         # 저장소 전체
MAX_ITEMS = 2000
SKEW_MS = 5 * 60 * 1000             # 기기 시계가 이만큼 앞서 있으면 서버 시각으로 맞춘다
FAIL_WINDOW = 600                   # 같은 곳에서 틀린 값이 10분에 20번이면 그곳은 10분 동안 거부
FAIL_LIMIT = 20
FAIL_LIMIT_ALL = 300                # 모든 곳을 합쳐 10분에 300번이면 바깥(funnel) 요청을 잠시 모두 거부
BACKUP_KEEP = 14


def now_ms() -> int:
    return int(time.time() * 1000)


class Store:
    def __init__(self, folder: str):
        self.folder = folder
        self.path = os.path.join(folder, "state.json")
        self.lock = threading.Lock()
        self.items: dict[str, dict] = {}
        self.seq = 0
        if os.path.exists(self.path):
            with open(self.path, encoding="utf-8") as f:
                data = json.load(f)
            self.seq = int(data.get("seq") or 0)
            for k, it in (data.get("items") or {}).items():
                if isinstance(it, dict) and valid_item(k, {"v": it.get("v"), "t": it.get("t")}) and not DEVICE_ONLY.match(k):
                    self.items[k] = {"v": it["v"], "t": int(it["t"]), "s": int(it.get("s") or 0)}

    def snapshot(self, since: int = 0) -> tuple[dict, int]:
        """since 보다 나중에 바뀐 항목만 (0 이면 전부). 바뀔 때마다 늘어나는 번호(seq)도 함께."""
        with self.lock:
            return {k: dict(v) for k, v in self.items.items() if v.get("s", 0) > since}, self.seq

    def merge(self, incoming: dict) -> tuple[int, dict]:
        """더 늦게 고친 항목만 받아들인다. (받아들인 개수, 합친 뒤 전체)"""
        with self.lock:
            nxt = {k: dict(v) for k, v in self.items.items()}
            took, cap, seq = 0, now_ms() + SKEW_MS, self.seq
            for k, it in incoming.items():
                if DEVICE_ONLY.match(k):
                    continue
                t = min(int(it["t"]), cap)
                old = nxt.get(k)
                if old is None or t > old["t"] or (t == old["t"] and it["v"] != old["v"] and str(it["v"]) > str(old["v"])):
                    seq += 1
                    nxt[k] = {"v": it["v"], "t": t, "s": seq}
                    took += 1
            if len(nxt) > MAX_ITEMS:
                raise ValueError("too many items")
            if sum(len(k) + len(v["v"] or "") for k, v in nxt.items()) > MAX_TOTAL:
                raise ValueError("store full")
            if took:
                self._write(nxt, seq)
                self.items, self.seq = nxt, seq
            return took, {k: dict(v) for k, v in nxt.items()}

    def _write(self, items: dict, seq: int) -> None:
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
            json.dump({"v": 1, "saved": now_ms(), "seq": seq, "items": items}, f, ensure_ascii=False, separators=(",", ":"))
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


HEX64 = re.compile(r"[0-9a-f]{64}")


class Guard:
    """저장 키·Tailscale 계정·사이트 토큰 확인과 틀린 값 반복 차단."""

    def __init__(self, key_sha256: str, login: str = "", login_only: bool = False, site_file: str | None = None):
        self.digest = (key_sha256 or "").strip().lower()
        self.login = (login or "").strip().lower()
        self.login_only = bool(login_only and self.login)
        self.site_file = site_file
        self.site = ""
        if site_file and os.path.exists(site_file):
            try:
                with open(site_file, encoding="utf-8") as f:
                    v = str(json.load(f).get("sha256", "")).lower()
                self.site = v if HEX64.fullmatch(v) else ""
            except (OSError, ValueError):
                self.site = ""
        self.fails: dict[str, list[float]] = {}
        self.lock = threading.Lock()

    def ready(self) -> bool:
        return self.login_only or bool(HEX64.fullmatch(self.digest)) or bool(self.site)

    def login_ok(self, headers) -> bool:
        if not self.login or headers.get("Tailscale-Funnel-Request"):
            return False
        return (headers.get("Tailscale-User-Login") or "").strip().lower() == self.login

    @staticmethod
    def place(headers) -> str:
        # tailscale serve/funnel 이 붙이는 접속 주소. 서버는 127.0.0.1 에만 열려 있어 이 머리는 tailscale 이 쓴 것
        return ((headers.get("X-Forwarded-For") or "").split(",")[0].strip() or "local")[:64]

    def fail(self, why: str, headers=None) -> tuple[bool, str]:
        with self.lock:
            self.fails.setdefault(self.place(headers or {}), []).append(time.time())
        return False, why

    def locked(self, headers) -> bool:
        with self.lock:
            cut = time.time() - FAIL_WINDOW
            for k in list(self.fails):
                self.fails[k] = [x for x in self.fails[k] if x > cut]
                if not self.fails[k]:
                    del self.fails[k]
            mine = len(self.fails.get(self.place(headers), []))
            total = sum(len(v) for v in self.fails.values())
            return mine >= FAIL_LIMIT or total >= FAIL_LIMIT_ALL

    def check(self, headers) -> tuple[bool, str]:
        if not self.ready():
            return False, "not configured"
        mine = self.login_ok(headers)
        if not mine and self.locked(headers):   # 내 Tailscale 기기는 남이 틀린 값을 보내 생긴 잠금에 걸리지 않는다
            return False, "locked"
        auth = headers.get("Authorization") or ""
        if auth:   # 저장 키를 보냈으면 키가 맞아야 한다 (계정 확인이 켜져 있으면 계정도)
            tok = auth[7:].strip() if auth.startswith("Bearer ") else ""
            if self.login and not mine:
                return False, "login"
            if tok and HEX64.fullmatch(self.digest) and hmac.compare_digest(hashlib.sha256(tok.encode()).hexdigest(), self.digest):
                return True, "key"
            return self.fail("key", headers)
        if mine and self.login_only:
            return True, "login"
        site = (headers.get("X-Site-Token") or "").strip()
        if site and self.site:
            if hmac.compare_digest(hashlib.sha256(site.encode()).hexdigest(), self.site):
                return True, "site"
            return self.fail("site", headers)
        if self.login and not mine and not self.site:
            return False, "login"
        return self.fail("site" if self.site else "key", headers)

    def register_site(self, headers) -> None:
        """내 Tailscale 기기가 보낸 사이트 토큰을 일행용으로 등록(바뀌었으면 교체)한다."""
        site = (headers.get("X-Site-Token") or "").strip()
        if not (self.site_file and self.login_ok(headers) and re.fullmatch(r"[0-9a-f]{64}", site)):
            return
        digest = hashlib.sha256(site.encode()).hexdigest()
        with self.lock:
            if digest == self.site:
                return
            tmp = self.site_file + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump({"sha256": digest, "set": now_ms()}, f)
            os.replace(tmp, self.site_file)
            self.site = digest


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
                self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type, X-Site-Token")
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
                if why in ("key", "site"):
                    time.sleep(0.5)
                self.reply(403 if why in ("not configured", "login", "locked") else 401, {"error": why})
                return False
            guard.register_site(self.headers)
            return True

        def do_GET(self):
            if self.path == "/api/health":
                return self.reply(200, {"ok": True, "ready": guard.ready()})
            path, _, query = self.path.partition("?")
            if path != "/api/state":
                return self.reply(404, {"error": "not found"})
            since = 0
            m = re.fullmatch(r"since=(\d{1,15})", query)
            if query and not m:
                return self.reply(400, {"error": "query"})
            if m:
                since = int(m.group(1))
            if self.allowed():
                items, seq = store.snapshot(since)
                self.reply(200, {"items": items, "seq": seq, "since": since, "now": now_ms()})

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
                  os.environ.get("TRAVEL_LOGIN_ONLY", "") == "1", os.path.join(a.data, "site-token.json"))
    origin = os.environ.get("TRAVEL_ORIGIN", "https://daily-jh.github.io").rstrip("/")
    if not guard.ready():
        print("travel-store: 저장 키도 Tailscale 계정 확인도 없어서 모든 요청을 거부합니다.", file=sys.stderr)
    srv = ThreadingHTTPServer((a.host, a.port), make_handler(Store(a.data), guard, origin))
    srv.serve_forever()


if __name__ == "__main__":
    main()
