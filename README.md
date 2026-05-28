# 视频vlog小助手

浏览器内制作约 **30 秒竖屏短视频 Vlog** 的开源工具：AI 写口播文案（预设类型或**自定义主题**）、多音色配音、字幕、BGM、多段素材拼接，在本地用 FFmpeg.wasm 合成导出 MP4。

在线演示：[https://aiganhuole.com/vlog/](https://aiganhuole.com/vlog/)（由 [AI干活网](https://aiganhuole.com/) 托管）

## 功能概览

| 能力 | 说明 |
|------|------|
| AI 写文案 | 五种口播类型，或输入自定义主题（阿里云 DashScope） |
| 素材 | 内置竖屏 B-roll 库、Pexels/Pixabay 在线搜索、本地上传 |
| 配音 | 火山引擎豆包 TTS、阿里云 CosyVoice、本地预生成音色 |
| 字幕 | 多种竖/横版样式，随配音时间轴 |
| 配乐 | 内置 BGM 库，可选 Mureka AI 纯音乐（需 API Key） |
| 成片 | 浏览器端 FFmpeg 合成，约 30 秒 MP4 |

## 环境要求

- **Node.js** 20+
- **ffmpeg**（服务端预览/部分处理；成片主要在浏览器合成）
- 可选 API Key：见下方 [配置](#配置)

## 快速开始（本地开发）

```bash
# 独立仓库（推荐，创建空仓库 video-vlog-assistant 后）：
# git clone git@github.com:eddie19822/video-vlog-assistant.git

# 或从 AIganhuole 仓库的专用分支克隆：
git clone -b video-vlog-assistant --single-branch git@github.com:eddie19822/AIganhuole.git video-vlog-assistant
cd video-vlog-assistant

cp .env.example .env
# 编辑 .env，至少配置 DASHSCOPE_API_KEY（自定义主题 / 部分 AI 文案）

npm install
npm run dev:split
```

- 前端：<http://127.0.0.1:5178/>
- 后端 API：<http://127.0.0.1:3847/>

仅启动 API：`npm run dev`  
生产构建：`npm run build` 后 `npm start`（需设置 `PUBLIC_PATH`，见 [部署](#部署)）

## 配置

复制 `.env.example` 为 `.env`。常用项：

| 变量 | 用途 |
|------|------|
| `DASHSCOPE_API_KEY` | AI 写文案（分类 / 自定义主题）、CosyVoice |
| `VOLC_TTS_*` | 豆包语音合成 2.0 |
| `PEXELS_API_KEY` | 在线搜索竖屏素材 |
| `MUREKA_API_KEY` | AI 生成纯音乐 BGM |
| `PORT` | 服务端口，默认 `3847` |
| `PUBLIC_PATH` | 子路径部署，如 `/vlog`；根路径留空或 `/` |
| `AI_MATCH_HUB_URL` | 可选：对接外部账号/积分系统（默认不配置也可本地试用多数功能） |

未配置某项时，对应功能会禁用或回退（例如文案可先用内置语录库）。

### 素材与语录库（可选）

```bash
npm run fetch-stock      # 需 PEXELS_API_KEY，拉取竖屏素材到 server/stock/videos
npm run fetch-bgm        # 拉取 BGM 到 server/stock/bgm
npm run seed-quote-library
npm run generate-voice-previews   # 需 TTS 配置
```

仓库已包含部分内置素材与语录，克隆后可直接体验基础流程。

## 部署

### Docker（推荐）

```bash
cp .env.example .env
# 填写密钥后：
docker compose up -d --build
```

默认 `PUBLIC_PATH=/vlog`，访问 `http://主机:3847/vlog/`。

### 手动

```bash
npm ci
VITE_PUBLIC_PATH=/ npm run build   # 根路径；子路径示例：VITE_PUBLIC_PATH=/vlog/
NODE_ENV=production PUBLIC_PATH=/ node server/index.mjs
```

`deploy/` 目录含 Nginx 与阿里云服务器示例脚本，可按需修改，勿提交真实 `.env`。

## 项目结构

```
├── src/                 # React 前端（Vite）
├── server/              # Express API、合成与 AI 服务
├── shared/              # 前后端共享逻辑
├── public/              # 静态资源
└── deploy/              # 部署示例（可选）
```

## 登录与积分（可选）

默认实现通过 `AI_MATCH_HUB_URL` 代理到 [ai-match-hub](https://github.com/YOUR_USERNAME/ai-match-hub) 类系统。若自建：

1. 部署账号/积分 API，或 fork 后修改 `server/services/aiMatchHubProxy.mjs`
2. 在 `.env` 设置 `AI_MATCH_HUB_URL`

不配置时，仍可使用文案编辑、素材选择与浏览器合成等能力（与线上一致，部分 AI 能力需 Key）。

## 品牌与 SEO

站点名称、canonical 等见 `src/seo/siteSeo.js`、`index.html`。自建请改为你自己的域名。

## 许可证

[MIT](LICENSE) — 详见仓库内第三方素材说明（Pexels、Mixkit 等请遵守各自授权）。

## 致谢

- 演示站由 [AI干活网](https://aiganhuole.com/) 提供
- 欢迎 Issue / PR：功能建议、文档翻译、部署经验分享
