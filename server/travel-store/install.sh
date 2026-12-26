#!/usr/bin/env bash
# 여행 플래너 기록 저장소 설치 (토스 서버). 자동매매·관찰·대시보드 서비스와 그 설정은 건드리지 않는다.
#   - 웹 서버: 별도 시스템 사용자 travelstore, 127.0.0.1:8766 에만 열림, 홈 폴더 접근 차단
#   - 밖에서는 tailscale serve 의 8443 포트로만 닿는다 (대시보드의 443 설정은 그대로)
#   - --public: Tailscale 이 없는 일행도 쓰도록 8443 을 tailscale funnel(인터넷)로 연다.
#     이때 일행은 여행 플래너 공용 비밀번호에서 나온 사이트 토큰으로만 들어온다. --private 로 되돌린다.
#   - 저장 키는 처음 설치할 때 한 번만 화면에 보여 준다. 서버에는 SHA-256 값만 남는다
# 사용: bash ~/travel-planner/server/travel-store/install.sh            (설치·업데이트)
#       bash ~/travel-planner/server/travel-store/install.sh --new-key  (키를 새로 만들기: 기기마다 다시 연결)
#       bash ~/travel-planner/server/travel-store/install.sh --public   (일행용 인터넷 공개) / --private (내 기기만)
set -euo pipefail
REPO="$HOME/travel-planner"
OPT=/opt/travel-store
VAR=/var/lib/travel-store
ETC=/etc/travel-store
PORT=8766
TS_PORT=8443
NEWKEY=0; MODE=""
for a in "$@"; do case "$a" in --new-key) NEWKEY=1;; --public) MODE=public;; --private) MODE=private;; esac; done

if [ -z "${TRAVEL_INSTALL_PULLED:-}" ]; then
  # 받은 새 코드의 install.sh 로 처음부터 다시 실행한다 (실행 중에 이 파일이 바뀌어 꼬이지 않게)
  echo "== 1/6 코드 (travel-planner main)"
  if [ -d "$REPO/.git" ]; then git -C "$REPO" pull -q --ff-only origin main
  else git clone -q https://github.com/daily-jh/travel-planner "$REPO"; fi
  export TRAVEL_INSTALL_PULLED=1
  exec bash "$REPO/server/travel-store/install.sh" "$@"
fi
(cd "$REPO" && python3 -m unittest discover -s server/travel-store 2>&1 | tail -1)

echo "== 2/6 전용 사용자 travelstore (로그인 불가, 홈 없음)"
id travelstore >/dev/null 2>&1 || sudo useradd --system --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin travelstore

echo "== 3/6 코드와 폴더"
if ss -lntpH 2>/dev/null | awk '{print $4}' | grep -qE ":$PORT\$" && ! systemctl is-active --quiet travel-store; then
  echo "[중단] 포트 $PORT 를 다른 프로그램이 쓰고 있어요."; exit 1
fi
sudo install -d -m 755 -o root -g root "$OPT"
sudo install -m 644 -o root -g root "$REPO/server/travel-store/store.py" "$OPT/store.py"
sudo install -d -m 700 -o travelstore -g travelstore "$VAR"
sudo install -d -m 750 -o root -g travelstore "$ETC"

echo "== 4/6 저장 키와 접속 계정"
KEY=""
if [ "$NEWKEY" = 1 ] || ! sudo test -s "$ETC/store.env" || ! sudo grep -qE '^TRAVEL_KEY_SHA256=[0-9a-f]{64}$' "$ETC/store.env"; then
  KEY=$(python3 -c 'import secrets; print(secrets.token_urlsafe(32))')
  HASH=$(printf '%s' "$KEY" | sha256sum | cut -d' ' -f1)
  LOGIN=""
  if command -v tailscale >/dev/null && tailscale status >/dev/null 2>&1; then
    LOGIN=$(tailscale status --json | python3 -c 'import json,sys; d=json.load(sys.stdin); print(d["User"][str(d["Self"]["UserID"])]["LoginName"])')
  fi
  printf 'TRAVEL_KEY_SHA256=%s\nTRAVEL_ALLOWED_LOGIN=%s\nTRAVEL_ORIGIN=https://daily-jh.github.io\n' "$HASH" "$LOGIN" \
    | sudo tee "$ETC/store.env" >/dev/null
  sudo chown root:travelstore "$ETC/store.env"; sudo chmod 640 "$ETC/store.env"
  echo "   Tailscale 계정: ${LOGIN:-(없음: 저장 키만 확인)}"
else
  echo "   기존 키를 그대로 씁니다. (새 키: --new-key)"
fi
# Tailscale 계정 확인이 있으면 키 없이도 그 계정 기기에서는 연결된다 (끄려면 TRAVEL_LOGIN_ONLY=0)
if sudo grep -qE '^TRAVEL_ALLOWED_LOGIN=.+' "$ETC/store.env" && ! sudo grep -q '^TRAVEL_LOGIN_ONLY=' "$ETC/store.env"; then
  echo 'TRAVEL_LOGIN_ONLY=1' | sudo tee -a "$ETC/store.env" >/dev/null
fi
sudo grep -q '^TRAVEL_LOGIN_ONLY=1' "$ETC/store.env" && echo "   Tailscale 계정만으로 연결: 켜짐 (저장 키 없이 서버 주소만 넣으면 돼요)"
# 공개 여부는 설정 파일에 남겨 다음 설치 때도 그대로 쓴다
if [ -n "$MODE" ]; then
  sudo sed -i '/^TRAVEL_PUBLIC=/d' "$ETC/store.env"
  [ "$MODE" = public ] && echo 'TRAVEL_PUBLIC=1' | sudo tee -a "$ETC/store.env" >/dev/null
fi
PUBLIC=0; sudo grep -q '^TRAVEL_PUBLIC=1' "$ETC/store.env" && PUBLIC=1

echo "== 5/6 systemd 서비스"
sudo tee /etc/systemd/system/travel-store.service >/dev/null <<UNIT
[Unit]
Description=travel-planner device records store (127.0.0.1:$PORT)
After=network-online.target
Wants=network-online.target
# 자동매매·대시보드 서비스와 의존 관계를 두지 않는다

[Service]
User=travelstore
Group=travelstore
EnvironmentFile=$ETC/store.env
Environment=PYTHONDONTWRITEBYTECODE=1
ExecStart=/usr/bin/python3 $OPT/store.py --data $VAR --host 127.0.0.1 --port $PORT
Restart=on-failure
RestartSec=5
NoNewPrivileges=true
ProtectSystem=strict
ReadWritePaths=$VAR
ProtectHome=true
PrivateTmp=true
PrivateDevices=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectKernelLogs=true
ProtectControlGroups=true
ProtectClock=true
ProtectHostname=true
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
RestrictNamespaces=true
RestrictRealtime=true
RestrictSUIDSGID=true
LockPersonality=true
MemoryDenyWriteExecute=true
SystemCallArchitectures=native
CapabilityBoundingSet=
AmbientCapabilities=
UMask=0077
MemoryMax=80M
CPUQuota=20%
TasksMax=32

[Install]
WantedBy=multi-user.target
UNIT
sudo systemctl daemon-reload
sudo systemctl enable travel-store.service >/dev/null
sudo systemctl restart travel-store.service

if [ "$PUBLIC" = 1 ]; then echo "== 6/6 HTTPS:$TS_PORT 를 인터넷(tailscale funnel)에 열기 (일행은 사이트 비밀번호로)"
else echo "== 6/6 tailnet 안에서만 HTTPS:$TS_PORT 로 열기"; fi
URL=""
if command -v tailscale >/dev/null && tailscale status >/dev/null 2>&1; then
  busy=$(sudo tailscale serve status --json 2>/dev/null | python3 -c '
import json,sys
try: d=json.load(sys.stdin)
except Exception: d={}
for host,w in (d.get("Web") or {}).items():
    if host.endswith(":'"$TS_PORT"'"):
        for h in (w.get("Handlers") or {}).values():
            if h.get("Proxy","").rstrip("/") != "http://127.0.0.1:'"$PORT"'": print("busy")
' || true)
  if [ -n "$busy" ]; then
    echo "[중단] tailscale serve 의 $TS_PORT 포트를 다른 곳이 쓰고 있어요: sudo tailscale serve status 확인"; exit 1
  fi
  if [ "$PUBLIC" = 1 ]; then
    if ! sudo tailscale funnel --bg --https=$TS_PORT "http://127.0.0.1:$PORT"; then
      echo "[중단] funnel 을 켜지 못했어요. 위에 나온 Tailscale 주소에서 Funnel 을 허용한 뒤 다시 실행해 주세요."; exit 1
    fi
  else
    sudo tailscale funnel --https=$TS_PORT off >/dev/null 2>&1 || true
    sudo tailscale serve --bg --https=$TS_PORT "http://127.0.0.1:$PORT" >/dev/null
  fi
  NAME=$(tailscale status --json | python3 -c 'import json,sys; print(json.load(sys.stdin)["Self"]["DNSName"].rstrip("."))')
  URL="https://$NAME:$TS_PORT"
else
  echo "   Tailscale 이 꺼져 있어 밖에서 열 수 없어요. 대시보드 설정(setup_tailscale.sh)부터 확인해 주세요."
fi

sleep 2
echo
systemctl is-active travel-store.service | sed 's/^/웹 서비스: /'
code=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/state" || true)
echo "키 없는 요청 → $code (401이어야 정상)"
[ -n "$URL" ] && echo "서버 주소: $URL"
if [ -n "$KEY" ]; then
  echo
  echo "저장 키 (지금 한 번만 보여요. Tailscale 계정만으로 연결되면 쓸 일이 없어요):"
  echo "  $KEY"
fi
echo
echo "끄기: bash $REPO/server/travel-store/uninstall.sh"
