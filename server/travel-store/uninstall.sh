#!/usr/bin/env bash
# 여행 플래너 기록 저장소 끄기. 저장된 기록(/var/lib/travel-store)은 남긴다. 지우려면 --purge.
# 자동매매·대시보드 서비스와 tailscale serve 의 443 설정은 건드리지 않는다.
set -euo pipefail
sudo systemctl disable --now travel-store.service 2>/dev/null || true
command -v tailscale >/dev/null && { sudo tailscale funnel --https=8443 off 2>/dev/null; sudo tailscale serve --https=8443 off 2>/dev/null; } || true
sudo rm -f /etc/systemd/system/travel-store.service && sudo systemctl daemon-reload
if [ "${1:-}" = "--purge" ]; then sudo rm -rf /var/lib/travel-store /etc/travel-store /opt/travel-store; echo "기록까지 지웠어요."
else echo "서비스를 껐어요. 기록은 /var/lib/travel-store 에 남아 있어요."; fi
