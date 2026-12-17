# Antigravity Workbench (`agy-workbench`)

> **Zero-dependency, mobile-first web workbench for terminal AI agents** (`agy` · `claude` · `codex` · `gemini`) — featuring **On-Demand WebRTC / H.264 Live Browser Takeover**, **Artifacts & Workspace File Explorer**, **Message Queueing**, **`⌘K` Command Palette**, and **Bubble-Free Streaming Markdown**.

---

## 为什么做它？与 CloudCLI / OpenClaw / OpenFuse 的差异

| 维度 | `agy-workbench`（本项目） | CloudCLI (`claudecodeui`) | OpenClaw / OpenFuse |
| :--- | :--- | :--- | :--- |
| **依赖与体积** | **0 npm 依赖、0 前端构建**（原生 Node ≥22 + 单文件 HTML），常驻 ~30MB | React + Vite + Express + 多依赖构建 | 重型生态（多容器/框架构建） |
| **协议** | **MIT**（商用/魔改完全自由） | AGPL-3.0 | MIT |
| **多 CLI 驱动** | 统一轻适配层支持 **Antigravity / Claude Code / Codex / Gemini CLI** | 支持多 CLI，偏 Web IDE 形态 | 绑定自家 Agent 运行时 |
| **实时浏览器接管** | **观望 0 编码消耗 + 按需 WebRTC/H.264 30fps 视频流 + 双向 WebSocket + 隐藏 IME 代理键盘** | 无内置实时浏览器流 | OpenFuse 需重型容器栈 |
| **移动端弱网优化** | 64KB 分片抗断流上传 + iOS 后台自动续传 SSE + 手机接管自动全屏 | 偏桌面分屏体验 | 偏桌面/原生 App |

---

## 核心特性 / Features

- **多 Agent CLI 统一接入**：一行配置切换 `agy`（Antigravity CLI）、`claude`（Claude Code）、`codex`（OpenAI Codex CLI）、`gemini`（Gemini CLI），均支持流式输出、会话续接、工具调用轨迹、任务计划卡片与上下文 Token 统计。
- **零依赖、零构建**：仅需 Node.js `>= 22`（原生 `WebSocket` + `fetch` + 手写零依赖 RFC6455 WS 服务端），`node server.mjs` 直接跑。
- **商业级暗色阅读体验**：AI 回复采用去气泡全宽流式排版、统一 1.5px 线性 SVG 图标、悬浮双行胶囊输入框与智能回底按钮（上翻阅读时不抢滚动条）。
- **Agent 实时工作台（桌面可拖拽分屏 + 手机抽屉 + 一键全屏）**：
  - **🌐 Live Browser（观望 + 按需 WebRTC / H.264 远程接管）**：
    - 观望模式：低功耗 3s 定时抓帧（0 视频编码 CPU/内存）；
    - 接管模式：可选配 `go2rtc`（单静态二进制，仅 ~25MB 内存）开启 **WebRTC UDP / MSE H.264 25-30fps 视频流**，并自动降级兼容 Cloudflare Tunnel 与无视频流环境的 CDP Screencast；
    - 操控通道：单条双向 WebSocket 直连 CDP + **隐藏代理 `<textarea>` 键盘**（支持桌面中文 IME、macOS `Cmd→Ctrl` 映射、手机原生软键盘与粘贴）。
  - **📁 Artifacts & Workspace Files**：自动聚合本会话产物、Agent 读改文件与上传附件，支持 Markdown 排版/源码切换、代码预览、图片灯箱、一键引用路径与下载。
- **运行中排队 & 高效指令**：AI 干活时可继续输入加入队列自动接力；内置 `/` 快捷指令、全局 `⌘K / Ctrl+K` 命令面板、长任务后台通知。
- **安全默认**：仅监听 `127.0.0.1`、内置 Token 登录屏（`HttpOnly` Cookie + `timingSafeEqual`）、兼容 Cloudflare Access / mTLS / Tailscale，文件浏览强制白名单 + 敏感凭据（`.env` / `*.key` / `*.pem` / `config.local.json`）自动 403 拦截。

---

## 快速上手 / Quick Start

### 1. 环境要求
- Node.js **v22.0+**
- 任一受支持的 CLI：`agy` / `claude` / `codex` / `gemini`
- *(可选)* `Xvfb` + Chromium（`--remote-debugging-port=9222`）+ `go2rtc` 用于实时浏览器视频流工作台

### 2. 配置并启动
```bash
git clone https://github.com/<your-username>/agy-workbench.git
cd agy-workbench

cp config.example.json config.local.json
chmod 600 config.local.json
```

编辑 `config.local.json`，修改 `consoleToken` 与你使用的 `adapter`（`agy` / `claude` / `codex` / `gemini`）：
```json
{
  "adapter": "agy",
  "cliBin": "agy",
  "consoleToken": "your-strong-random-token",
  "cdpUrl": "http://127.0.0.1:9222",
  "go2rtcUrl": "http://127.0.0.1:1984"
}
```

启动服务：
```bash
npm start
# [agy-workbench] listening on http://127.0.0.1:3296
```

运行语法检查与多 CLI 适配器测试：
```bash
npm run check && npm test
```

---

## 目录结构 / Project Layout

```text
agy-workbench/
├── server.mjs                 # 零依赖 HTTP / SSE / WS / CDP / WHEP 服务端
├── adapters/
│   ├── index.mjs              # 统一适配器注册表
│   ├── agy.mjs                # Antigravity CLI 驱动
│   ├── claude.mjs             # Claude Code CLI 驱动
│   ├── codex.mjs              # OpenAI Codex CLI 驱动
│   └── gemini.mjs             # Google Gemini CLI 驱动
├── public/
│   └── index.html             # 零构建响应式暗色前端 + 实时工作台
├── tests/
│   └── adapters.test.mjs      # Node 原生单测 (node --test)
├── scripts/
│   └── fetch-quota.py         # 可选 Antigravity 官方 CLI 额度脚本
└── deploy/
    ├── agy-workbench.service  # systemd 服务模板
    ├── nginx.conf.example     # Nginx SSE + WebSocket 反代示例
    ├── go2rtc.example.yaml    # 按需 WebRTC/H.264 视频流配置模板
    └── docker-compose.yml     # 容器化部署示例
```

## License

[MIT](./LICENSE)
