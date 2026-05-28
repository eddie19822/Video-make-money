#!/usr/bin/env bash
# 本机项目根目录执行（需能 ssh match-hub）：
#   chmod +x deploy/deploy-from-local.sh
#   ./deploy/deploy-from-local.sh
#
# 首次部署前在服务器创建 /opt/feel-quote-studio/.env（可复制 .env.production.example）

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SERVER="${DEPLOY_SERVER:-match-hub}"
REMOTE="${DEPLOY_PATH:-/opt/feel-quote-studio}"
SSH_OPTS=(
  -o BatchMode=yes
  -o ConnectTimeout=60
  -o ServerAliveInterval=15
  -o ServerAliveCountMax=3
)
RSYNC_SSH="ssh ${SSH_OPTS[*]}"

echo ">>> 同步代码到 ${SERVER}:${REMOTE}"
ssh "${SSH_OPTS[@]}" "$SERVER" "mkdir -p '$REMOTE/server/output' '$REMOTE/server/uploads' && dnf install -y rsync >/dev/null 2>&1 || true"

rsync -avz -e "$RSYNC_SSH" \
  --delete \
  --exclude node_modules \
  --exclude dist \
  --exclude .git \
  --exclude .env \
  --exclude .cursor \
  --exclude preview \
  --exclude server/stock/bgm-candidates \
  --exclude server/stock/bgm-aigei-candidates \
  --exclude server/.secrets/aigei-browser-profile \
  --exclude server/data/library-usage-stats.json \
  --exclude server/data/generated-bgm-by-user.json \
  "$ROOT/" "$SERVER:$REMOTE/"

if [ -f "$ROOT/.env" ] && grep -qE '^POINTS_GRANT_SECRET=' "$ROOT/.env"; then
  echo ">>> 上传本机 .env（覆盖服务器环境变量，含 POINTS_GRANT_SECRET）"
  scp "$ROOT/.env" "$SERVER:$REMOTE/.env"
elif [ -f "$ROOT/.env" ]; then
  echo ">>> 跳过上传本机 .env（缺少 POINTS_GRANT_SECRET，避免覆盖服务器统计/积分配置）"
  echo "    请在服务器 $REMOTE/.env 保留与 ai-match-hub 一致的 POINTS_GRANT_SECRET"
elif ! ssh "${SSH_OPTS[@]}" "$SERVER" "test -f '$REMOTE/.env'"; then
  echo ">>> 警告：服务器尚无 .env，请 SSH 登录后复制 deploy/.env.production.example 为 .env 并填写密钥"
fi

echo ">>> 构建并启动（Podman: podman-compose，host 网络 + 端口 3847）"
ssh "${SSH_OPTS[@]}" "$SERVER" "cd '$REMOTE' && set -a && [ -f .env ] && . ./.env && set +a && podman-compose build && podman-compose down && podman-compose up -d"

if [ -f "$ROOT/.env" ] && grep -qE '^DASHSCOPE_API_KEY=' "$ROOT/.env"; then
  echo ">>> 同步 DASHSCOPE_API_KEY（阿里云 CosyVoice / 写文案，不覆盖整份 .env）"
  bash "$ROOT/deploy/sync-dashscope-env.sh"
else
  echo ">>> 提示：本机 .env 无 DASHSCOPE_API_KEY，潮汕话配音需在服务器 $REMOTE/.env 手动配置"
fi

echo ">>> 清理 Podman 悬空镜像（避免反复 build 占满磁盘）"
ssh "${SSH_OPTS[@]}" "$SERVER" "echo \"清理前: \$(df -h / | awk 'NR==2 {print \$3\"/\"\$2\" (\"\$5\")\"}')\" && podman image prune -f && echo \"清理后: \$(df -h / | awk 'NR==2 {print \$3\"/\"\$2\" (\"\$5\")\"}')\" && podman system df 2>/dev/null | head -4 || true"

echo ">>> 配置主站 Nginx 子路径 /vlog/"
ssh "${SSH_OPTS[@]}" "$SERVER" "bash '$REMOTE/deploy/setup-nginx-vlog-on-main.sh' '$REMOTE/deploy/nginx-aiganhuole-vlog-snippet.conf'"

echo ">>> 完成"
echo "    推荐: https://aiganhuole.com/vlog/"
echo "    直连: http://47.86.2.133:3847 （需云安全组放行 TCP 3847）"
echo "    子域: https://vlog.aiganhuole.com （需 DNS A 记录 + deploy/setup-nginx-vlog.sh）"
echo "    日志: ssh $SERVER 'cd $REMOTE && podman-compose logs -f --tail=100'"
