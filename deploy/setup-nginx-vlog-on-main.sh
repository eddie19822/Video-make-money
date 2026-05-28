#!/usr/bin/env bash
# 在服务器上执行：把 /vlog/ 反代挂到 aiganhuole.com（无需子域名 DNS）
set -euo pipefail

CONF=/etc/nginx/conf.d/aiganhuole.conf
SNIPPET_SRC="${1:-/opt/feel-quote-studio/deploy/nginx-aiganhuole-vlog-snippet.conf}"

if [ ! -f "$CONF" ]; then
  echo "未找到 $CONF"
  exit 1
fi
if [ ! -f "$SNIPPET_SRC" ]; then
  echo "未找到 $SNIPPET_SRC"
  exit 1
fi

if grep -qE 'location[[:space:]]+(\^~[[:space:]]+)?/vlog/' "$CONF"; then
  echo ">>> aiganhuole.conf 已包含 /vlog/，跳过"
else
  echo ">>> 写入 /vlog/ 反代到 $CONF"
  cp -a "$CONF" "${CONF}.bak.$(date +%Y%m%d%H%M%S)"
  awk -v snippet="$SNIPPET_SRC" '
    /location \/ \{/ && !done {
      while ((getline line < snippet) > 0) print line
      close(snippet)
      done = 1
    }
    { print }
  ' "$CONF" > "${CONF}.new"
  mv "${CONF}.new" "$CONF"
fi

nginx -t
systemctl reload nginx
echo ">>> 公网地址: https://aiganhuole.com/vlog/"
