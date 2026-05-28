#!/usr/bin/env bash
# 在服务器上执行（需 vlog.aiganhuole.com 已解析到本机）
set -euo pipefail

CONF_SRC="${1:-/opt/feel-quote-studio/deploy/nginx-vlog.aiganhuole.conf}"
CONF_DST=/etc/nginx/conf.d/feel-quote-vlog.conf

cp "$CONF_SRC" "$CONF_DST"
nginx -t
systemctl reload nginx

if command -v certbot >/dev/null 2>&1; then
  certbot --nginx -d vlog.aiganhuole.com --non-interactive --agree-tos -m admin@aiganhuole.com || true
fi

echo "若 certbot 成功，请用 https://vlog.aiganhuole.com 访问"
