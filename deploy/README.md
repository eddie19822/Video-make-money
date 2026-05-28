# 云端部署（与 AI 需求撮合同一台服务器）

服务器：`match-hub`（`47.86.2.133`），AI 需求撮合在 `/opt/ai-match-hub`（端口 3000，域名 https://aiganhuole.com）。

本站在 `/opt/feel-quote-studio`，端口 **3847**，推荐域名 **https://vlog.aiganhuole.com**。

## 首次部署

1. 云安全组放行 **TCP 3847**（直连 IP 访问时需要）。
2. 本机配置 `ssh match-hub`（与 ai-match-hub 相同）。
3. 本机 `feel-quote-studio` 目录已配置好 `.env`（含 `VOLC_TTS_API_KEY` 等）。
4. 执行：

```bash
chmod +x deploy/deploy-from-local.sh
./deploy/deploy-from-local.sh
```

5. （可选）域名：在 DNS 添加 `vlog.aiganhuole.com` → `47.86.2.133`，SSH 登录后：

```bash
bash /opt/feel-quote-studio/deploy/setup-nginx-vlog.sh
```

## 访问地址

| 方式 | 地址 |
|------|------|
| IP + 端口 | http://47.86.2.133:3847 |
| 域名（需 DNS + Nginx） | https://vlog.aiganhuole.com |

## 与 AI 需求撮合的关系

- 容器使用 **host 网络**，`AI_MATCH_HUB_URL=http://127.0.0.1:3000` 访问同机撮合站。
- 登录/积分与撮合站账号互通（Bearer 令牌经本站代理）。

## 更新发布

改代码后在本机再执行 `./deploy/deploy-from-local.sh` 即可。

## 日志

```bash
ssh match-hub 'cd /opt/feel-quote-studio && podman-compose logs -f --tail=100'
```
