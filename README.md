# Video-make-money · 视频vlog小助手

> 用 AI 帮你一键生成**口播文案、配音、字幕、配乐**，在浏览器里拼成约 **30 秒竖屏短视频**，快速发到抖音、视频号、小红书等平台做内容变现。

[![MIT License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D20-green)](package.json)
[![在线演示](https://img.shields.io/badge/demo-在线体验-orange)](https://aiganhuole.com/vlog/)

**[English summary](#english-summary)** · [快速开始](#快速开始) · [功能](#你能用它做什么) · [配置](#配置) · [部署](#部署)

---

## 这是什么？

**Video-make-money**（产品名：**视频vlog小助手**）是一套可自部署的 **AI 短视频生产线**：

1. **写** — AI 生成口播文案（五种情绪类型，或输入**自定义主题**）
2. **找** — 内置竖屏素材库 / Pexels 搜索 / 本地上传
3. **说** — 多音色 AI 配音，字幕自动对齐
4. **配** — 库内 BGM 或 AI 生成纯音乐
5. **出** — 浏览器内 FFmpeg 合成 MP4，下载即发

不用安装剪映/Premiere，打开网页就能出片，适合日更、起号、口播类副业。

**在线演示（无需克隆）：** https://aiganhuole.com/vlog/

---

## 你能用它做什么？

| 场景 | 说明 |
|------|------|
| 情感 / 治愈 / 励志口播 | 预设文案类型 + 氛围 BGM |
| 生活 Vlog / 日常记录 | 自定义主题写文案，多段素材拼接 |
| 节日祝福 / 热点跟风 | 输入主题，AI 按主题写 30 秒口播 |
| 批量起号 | 自建部署 + 自己的 API Key，成本可控 |

> 变现取决于平台规则与内容质量；本工具解决的是**制作效率**，不提供流量或收益保证。

---

## 功能一览

| 模块 | 能力 |
|------|------|
| AI 写文案 | 治愈 / 励志 / 思念等类型；**自定义主题**（阿里云 DashScope） |
| 素材 | 内置竖屏 B-roll、Pexels/Pixabay 搜索、本地上传 |
| 配音 | 火山豆包 TTS、阿里云 CosyVoice、本地预生成音色 |
| 字幕 | 多种竖版 / 横版样式，随配音时间轴 |
| 配乐 | 内置 BGM；可选 Mureka AI 纯音乐 |
| 成片 | 浏览器端合成，约 30 秒竖屏 MP4 |

---

## 快速开始

### 环境

- Node.js **20+**
- **ffmpeg**（服务端部分能力；成片主要在浏览器合成）
- 可选：阿里云 / 火山 / Pexels 等 API Key（见 [配置](#配置)）

### 克隆与运行

```bash
git clone git@github.com:eddie19822/Video-make-money.git
cd Video-make-money

cp .env.example .env
# 编辑 .env，建议至少配置 DASHSCOPE_API_KEY（AI 文案 / 自定义主题）

npm install
npm run dev:split
```

| 服务 | 地址 |
|------|------|
| 前端 | http://127.0.0.1:5178/ |
| API | http://127.0.0.1:3847/ |

生产环境：`npm run build` → `npm start`（详见 [部署](#部署)）。

仓库已含**演示用素材与语录库**，克隆即可体验基础流程，无需先跑素材脚本。

---

## 配置

复制 `.env.example` 为 `.env`：

| 变量 | 用途 |
|------|------|
| `DASHSCOPE_API_KEY` | AI 写文案（含自定义主题）、CosyVoice |
| `VOLC_TTS_*` | 火山引擎豆包语音 2.0 |
| `PEXELS_API_KEY` | 在线搜索竖屏视频素材 |
| `MUREKA_API_KEY` | AI 生成纯音乐 BGM |
| `PORT` | 服务端口，默认 `3847` |
| `PUBLIC_PATH` | 子路径部署，如 `/vlog` |
| `AI_MATCH_HUB_URL` | 可选：外部登录 / 积分系统 |

未配置的项会自动降级（例如先用内置语录库，再按需接 AI）。

### 扩充素材（可选）

```bash
npm run fetch-stock      # 需 PEXELS_API_KEY
npm run fetch-bgm
npm run seed-quote-library
```

---

## 部署

### Docker

```bash
cp .env.example .env
docker compose up -d --build
```

默认 `PUBLIC_PATH=/vlog`，访问 `http://你的域名:3847/vlog/`。

### 手动 / Nginx

```bash
npm ci
VITE_PUBLIC_PATH=/ npm run build
NODE_ENV=production PUBLIC_PATH=/ node server/index.mjs
```

`deploy/` 目录提供 Nginx 与云服务器示例，可按环境修改。**切勿将 `.env` 提交到 Git。**

---

## 项目结构

```
├── src/          # React 前端（Vite）
├── server/       # Express API、TTS、素材、AI 文案
├── shared/       # 前后端共享逻辑
├── public/       # 静态资源
└── deploy/       # 部署示例
```

---

## 登录与积分（可选）

默认可通过 `AI_MATCH_HUB_URL` 对接外部账号系统。不配置时，多数编辑与合成功能仍可在本地使用；部分 AI 能力需自行配置 API Key。

自建品牌与 SEO：修改 `src/seo/siteSeo.js`、`index.html`。

---

## English summary

**Video-make-money** is an open-source, self-hostable pipeline for ~30s vertical short videos: AI copywriting (presets or custom topics), stock/local footage, TTS with synced subtitles, BGM, and in-browser FFmpeg export to MP4. Built for creators targeting Douyin, Channels, Xiaohongshu, etc. Live demo: https://aiganhuole.com/vlog/

---

## 许可证与素材

- 代码：[MIT](LICENSE)
- 第三方素材（Pexels、Mixkit 等）：见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)

## 参与贡献

欢迎提交 Issue / PR：功能建议、Bug、部署文档、英文 README 改进。

如果这个项目对你有帮助，欢迎 **Star** ⭐
