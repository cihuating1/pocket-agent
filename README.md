# Antigravity Workbench (`agy-workbench`)

> **Zero-dependency, mobile-first web workbench for cloud AI CLIs** — featuring a **Live Chrome CDP Browser Panel**, **Artifacts & Workspace File Explorer**, **Message Queueing**, **`⌘K` Command Palette**, and **Bubble-Free Streaming Markdown**.

[English](#features) · [简体中文](#核心特性)

---

## 核心特性 / Features

- **零依赖、零构建（Zero-Dep & Zero-Build）**：纯原生 Node.js（`>= 22`，使用原生 `WebSocket` 与 `fetch`）+ 单文件前端 HTML/CSS/JS，常驻内存 ~30MB，`node server.mjs` 即开即用。
- **商业级暗色阅读体验**：AI 回复采用去气泡全宽流式排版、统一 1.5px 线性 SVG 图标、悬浮胶囊输入框与智能回底按钮（流式输出不抢滚动条）。
- **Agent 实时工作台（桌面可拖拽分屏 + 手机抽屉 + 一键全屏）**：
  - **🌐 Live Browser（Chrome CDP 观望 + 实时远程桌面接管）**：直连本地或容器化的 Headless Chromium（`:9222`），**观望模式**自动低功耗定时刷新防误触，点击 **「接管操控」** 即开启基于 `Page.startScreencast` 的免 VNC 实时流与低延迟鼠标/滚轮/键盘/粘贴操控。
  - **📁 Artifacts & Workspace Files**：自动聚合本会话产物、Agent 读改文件与上传附件，支持 Markdown 渲染/源码切换、代码预览、图片灯箱、一键引用路径与下载。
- **高效交互与稳定性**：
  - **运行中消息排队（Queue）**：AI 执行长任务时可继续输入并排入队列，当前回合结束自动接力。
  - **`/` 快捷指令 & `⌘K` 全局命令面板**：快速切换会话、热切模型、从 CLI 实时同步模型（`agy models`）或打开工作台。
  - **弱网/移动优化**：64KB 分片上传（支持客户端自动图片压缩，最高 80MB）、iOS Safari 后台切回自动续传 SSE、长任务后台完成提醒。
- **默认安全（Secure by Default）**：
  - 仅监听 `127.0.0.1`，内置 **Token 登录弹层（`HttpOnly` Cookie + `timingSafeEqual`）**，同时兼容 Cloudflare Access / Nginx mTLS 免密接入；
  - 文件浏览器强制根目录白名单与 `realpath` 越界校验，自动 403 拦截 `.env`、`*.key`、`*.pem`、`config.local.json` 等敏感凭据。

---

## 快速上手 / Quick Start

### 1. 环境要求
- Node.js **v22.0+**（推荐 v22 / v24 LTS）
- 已安装并登录 [Antigravity CLI](https://antigravity.google) (`agy`)
- *(可选)* 常驻 Headless Chromium（监听 `127.0.0.1:9222`）用于实时浏览器工作台

### 2. 配置并启动
```bash
git clone https://github.com/<your-username>/agy-workbench.git
cd agy-workbench

cp config.example.json config.local.json
chmod 600 config.local.json
# 编辑 config.local.json，务必修改 consoleToken 为强随机口令
```

启动服务：
```bash
npm start
# Listening on http://127.0.0.1:3296
```

打开浏览器访问 `http://127.0.0.1:3296`，输入你设置的 `consoleToken` 即可解锁使用。

---

## 生产部署 / Deployment

仓库 `deploy/` 目录提供开箱即用的生产模板：
- `deploy/agy-workbench.service`：Linux `systemd` 常驻服务配置
- `deploy/nginx.conf.example`：Nginx 反向代理（已关 SSE 缓冲，支持长连接与大文件上传）
- `deploy/docker-compose.yml`：容器化部署模板（附带可选 `chromedp/headless-shell` 实时浏览器容器）

---

## 架构与扩展 / Architecture

```text
agy-workbench/
├── server.mjs           # 零依赖 HTTP / SSE / CDP / File Workbench 服务端
├── adapters/
│   └── agy.mjs          # CLI 适配层（可按同接口扩展 Claude Code / Codex CLI）
├── public/
│   └── index.html       # 零构建响应式暗色前端与实时工作台
├── scripts/
│   └── fetch-quota.py   # 可选官方 CLI 额度查询脚本
└── deploy/              # systemd / Nginx / Docker Compose 部署模板
```

---

## 安全建议 / Security Notes

1. **切勿直接将未加鉴权的端口暴露到公网**：保持监听 `127.0.0.1`，通过 **Cloudflare Access / Tailscale / Nginx HTTPS + mTLS** 或内置强随机 `consoleToken` 访问。
2. `config.local.json` 与 `data/` 已列入 `.gitignore`，请勿提交至公共仓库。

## License

[MIT](./LICENSE)
