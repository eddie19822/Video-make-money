#!/usr/bin/env bash
# 将本机 .env 中的 DASHSCOPE_* 写入服务器 .env（不覆盖 POINTS_GRANT_SECRET 等其它项）
# 用法：./deploy/sync-dashscope-env.sh

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SERVER="${DEPLOY_SERVER:-match-hub}"
REMOTE="${DEPLOY_PATH:-/opt/feel-quote-studio}"
ENV_FILE="$ROOT/.env"

if [ ! -f "$ENV_FILE" ]; then
  echo "缺少 $ENV_FILE"
  exit 1
fi

DS_KEY="$(grep -m1 '^DASHSCOPE_API_KEY=' "$ENV_FILE" | cut -d= -f2- | tr -d '\r' || true)"
DS_MODEL="$(grep -m1 '^DASHSCOPE_MODEL=' "$ENV_FILE" | cut -d= -f2- | tr -d '\r' || true)"

if [ -z "$DS_KEY" ]; then
  echo "本机 .env 未设置 DASHSCOPE_API_KEY"
  exit 1
fi

[ -n "$DS_MODEL" ] || DS_MODEL=qwen-plus

echo ">>> 写入 ${SERVER}:${REMOTE}/.env（DASHSCOPE_API_KEY、DASHSCOPE_MODEL）"

ssh -o BatchMode=yes "$SERVER" "DS_KEY=$(printf '%q' "$DS_KEY") DS_MODEL=$(printf '%q' "$DS_MODEL") REMOTE=$(printf '%q' "$REMOTE") bash -s" <<'REMOTE'
set -euo pipefail
ENV_PATH="$REMOTE/.env"
touch "$ENV_PATH"
python3 - "$ENV_PATH" <<'PY'
import os, sys, re
path = sys.argv[1]
updates = {
    "DASHSCOPE_API_KEY": os.environ["DS_KEY"].strip(),
    "DASHSCOPE_MODEL": os.environ.get("DS_MODEL", "qwen-plus").strip() or "qwen-plus",
}
text = open(path, encoding="utf-8").read() if os.path.isfile(path) else ""
lines = text.splitlines()
keys = set(updates)
out = []
seen = set()
for line in lines:
    m = re.match(r"^([A-Za-z_][A-Za-z0-9_]*)=", line)
    if m and m.group(1) in keys:
        k = m.group(1)
        out.append(f"{k}={updates[k]}")
        seen.add(k)
    else:
        out.append(line)
for k, v in updates.items():
    if k not in seen:
        out.append(f"{k}={v}")
open(path, "w", encoding="utf-8").write("\n".join(out).rstrip() + "\n")
PY
REMOTE

echo ">>> 重启 feel-quote 容器以加载环境变量"
ssh -o BatchMode=yes "$SERVER" "cd '$REMOTE' && podman-compose up -d --force-recreate feel-quote 2>/dev/null || podman-compose up -d"

echo ">>> 校验 CosyVoice 试听"
ssh -o BatchMode=yes "$SERVER" "curl -s -m 25 -o /dev/null -w '%{http_code}' -X POST http://127.0.0.1:3847/vlog/api/voices/preview -H 'Content-Type: application/json' -d '{\"resourceId\":\"seed-icl-2.0\",\"speaker\":\"S_FEPPcqw12\"}'"
echo ""
echo ">>> 完成（HTTP 200 表示潮汕话 TTS 可用）"
