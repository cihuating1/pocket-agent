<div align="center">

# PocketAgent · 掌中智台

**把你的云端 AI 编程助手装进口袋 — 零依赖、免构建、30MB 内存的移动优先多 CLI 云端工作台**

*Put Claude Code, OpenAI Codex, Google Antigravity & Gemini CLIs in your pocket — a zero-dependency, ~30MB RAM, mobile-first cloud workbench with on-demand WebRTC/H.264 live browser takeover.*

[![CI](https://github.com/cihuating1/pocket-agent/actions/workflows/ci.yml/badge.svg)](https://github.com/cihuating1/pocket-agent/actions/workflows/ci.yml)
[![Node.js >= 22](https://img.shields.io/badge/Node.js-%3E%3D22-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Dependencies: 0](https://img.shields.io/badge/Dependencies-0-0ea5e9)](./package.json)
[![License: MIT](https://img.shields.io/badge/License-MIT-f59e0b.svg)](./LICENSE)
[![CLIs: 4](https://img.shields.io/badge/Adapters-Antigravity%20%7C%20Claude%20%7C%20Codex%20%7C%20Gemini-8b5cf6)](#-multi-cli-adapters--多-cli-适配)

[中文文档](#-为什么做-pocketagent掌中智台) · [English Overview](#-english-overview) · [界面预览](#-界面预览--screenshots) · [30 秒快速上手](#-30-秒快速上手) · [实时浏览器接管](#-按需-webrtch264-实时浏览器接管) · [对比同类方案](#-与同类项目对比)

<br/>

<img src="./docs/screenshots/desktop-workbench.png" alt="PocketAgent Desktop Split-Pane Workbench" width="100%" />

</div>

---

## 🖼️ 界面预览 · Screenshots

<table>
  <tr>
    <td width="64%" align="center">
      <img src="./docs/screenshots/desktop-cmdk.png" alt="Command Palette Cmd+K" width="100%" /><br/>
      <sub><b>⌘K 全局命令面板</b>：一键切换会话、模型、快捷指令与工作台</sub>
    </td>
    <td width="36%" align="center">
      <img src="./docs/screenshots/mobile-view.png" alt="Mobile-First UI" width="100%" /><br/>
      <sub><b>移动优先竖屏界面</b>：悬浮胶囊输入栏、任务计划卡与弱网优化</sub>
    </td>
  </tr>
</table>

---

## 💡 为什么做 PocketAgent（掌中智台）？

你花钱买了 **Claude Code**、**OpenAI Codex**、**Antigravity CLI** 或 **Gemini CLI**，把它们跑在 2C4G 云服务器或家里常开的主机上。可一旦离开电脑——通勤路上、躺床上、手机收到告警——想让 Agent 帮查个日志、改个 Bug、甚至替它过一下网页 2FA 登录，你往往会撞上三堵墙：

1. **SSH 终端在手机上极难操作**：屏幕太小、复制代码块崩溃、断网就断流、没法预览 Markdown/图片/产物文件；
2. **传统 Web UI 太重**：动辄 React + Vite + Express + Docker 全家桶，光编译和常驻就吃掉 500MB–2GB 内存，且不少是强传染的 AGPL 协议；
3. **Agent 卡在登录/验证码页面干瞪眼**：普通 Web 聊天壳看不到服务端浏览器，装 VNC 又卡又吃资源。

**PocketAgent（掌中智台）** 就是为解决这三件事而生的：

- 🪶 **极致轻量，零依赖免构建**：仅需 **Node.js ≥ 22**，0 个 npm 第三方包，单文件后端 + 单文件前端，常驻内存 **~30MB**，在 1C2G / 2C4G 轻量 VPS 上也能丝滑如飞。
- 🔌 **一套界面，通吃 4 大 Agent CLI**：内置统一适配器层，一行配置无缝切换 **Antigravity (`agy`)**、**Claude Code (`claude`)**、**OpenAI Codex (`codex`)**、**Google Gemini (`gemini`)**。
- 🖥️ **按需 WebRTC / MSE H.264 浏览器接管**：
  - **旁观模式**：3 秒定时轻刷新，**0 编码器进程、0 额外 CPU/内存**；
  - **接管模式**：一键唤起按需 H.264 实时视频流（25–30fps）+ 零依赖双向 WebSocket 键鼠操控 + **隐藏 IME 代理输入框**（手机弹出原生键盘 / 桌面直接打中文拼音，像远程桌面一样丝滑，随时帮 Agent 过登录与人机验证）。
- 📱 **专为手机弱网打磨的交互细节**：
  - **64KB 分片上传**：完美绕过 iOS Safari 与 Cloudflare Tunnel 代理限制，支持拍照/文件附件直传；
  - **后台续跑与断线重连**：切微信、锁屏不丢流，回到页面自动同步进度并推送任务完成提醒；
  - **运行中消息队列**：Agent 正在干活时照样可以继续排队发下一条指令；
  - **类 Claude 无气泡沉浸式排版** + 悬浮胶囊输入栏 + `Cmd/Ctrl + K` 全局命令面板 + 拖拽式分栏工作台（计划清单 / 产物与代码预览 / 实时浏览器）。

---

## 🏗 架构一览

```mermaid
flowchart LR
    Phone["📱 手机 / 桌面浏览器<br/>Single-File Mobile-First UI"]
    subgraph Server["☁️ 你的服务器 / VPS (~30MB RAM)"]
        Srv["PocketAgent server.mjs<br/>Node.js >= 22 · 0 npm deps"]
        Adp["Adapter Registry<br/>agy · claude · codex · gemini"]
        CLI["Agent CLI 子进程<br/>stream-json / JSONL"]
        Chrome["Chromium + Xvfb (可选)<br/>CDP :9222"]
        Go2["go2rtc (可选·按需编码)<br/>WebRTC WHEP / MSE H.264"]
    end

    Phone <-->|"SSE 流 / 64KB 分片上传 / REST"| Srv
    Phone <-->|"零依赖 WS: 键鼠控制 & H.264 流"| Srv
    Srv --> Adp --> CLI
    Srv <-->|"CDP 控制 & 定时截图"| Chrome
    Srv <-->|"按需拉流"| Go2
    Chrome -.->|"接管时才启动 x11grab"| Go2
```

---

## 🔌 Multi-CLI Adapters · 多 CLI 适配

只需设置环境变量 `AGY_ADAPTER` 或修改 `config.local.json` 中的 `"adapter"` 字段即可切换底层引擎：

| `adapter` 值 | 对应工具 | 默认命令 | 支持能力 |
| :--- | :--- | :--- | :--- |
| `agy` *(默认)* | **Google Antigravity CLI** | `agy` | 会话续聊、思考过程、计划清单、工具调用流、动态拉取可用模型 |
| `claude` | **Anthropic Claude Code** | `claude` | `stream-json` 实时流式增量、`--resume` 续聊、`TodoWrite` 计划映射、工具执行卡片 |
| `codex` | **OpenAI Codex CLI** | `codex` | `codex exec --json` / `resume`、`command_execution` / `file_change` / `todo_list` 事件解析 |
| `gemini` | **Google Gemini CLI** | `gemini` | `stream-json` 实时输出、`--resume`、工具调用与 token 统计 |

> **扩展新 CLI 仅需 < 100 行代码**：在 [`adapters/`](./adapters/) 下新建适配器模块并注册到 [`adapters/index.mjs`](./adapters/index.mjs)，实现 `buildArgs` 与 `parseEvent` 即可接入任意支持 JSON 流输出的 Agent CLI。

---

## ⚡ 30 秒快速上手

### 1. 克隆与配置

```bash
git clone https://github.com/cihuating1/pocket-agent.git
cd pocket-agent
cp config.example.json config.local.json
```

编辑 `config.local.json`（至少修改 `consoleToken` 和 `workdir`，并按需选择 `adapter`）：

```json
{
  "port": 3296,
  "host": "127.0.0.1",
  "appTitle": "PocketAgent · 掌中智台",
  "adapter": "claude",
  "workdir": "/path/to/your/workspace",
  "consoleToken": "replace-with-a-strong-random-token"
}
```

### 2. 一键启动（无需 `npm install`）

```bash
# 直接启动（读取 config.local.json）
npm start

# 或通过环境变量临时指定任意 CLI 引擎
AGY_ADAPTER=claude AGY_CONSOLE_TOKEN=my-secret npm start
AGY_ADAPTER=codex  AGY_CONSOLE_TOKEN=my-secret npm start
AGY_ADAPTER=gemini AGY_CONSOLE_TOKEN=my-secret npm start
AGY_ADAPTER=agy    AGY_CONSOLE_TOKEN=my-secret npm start
```

打开浏览器访问 `http://127.0.0.1:3296/`，输入你的 `consoleToken` 即可开始使用（支持手机浏览器「添加到主屏幕」作为类 PWA 应用使用）。

### 3. 运行语法校验与单元测试

```bash
npm run check   # 校验 server.mjs 及全部 4 个适配器语法
npm test        # 使用 Node 原生 node:test 运行多 CLI 适配器单测
```

---

## 🖥️ 按需 WebRTC/H.264 实时浏览器接管

当你的 Agent 搭配 Headless/Xvfb Chromium（例如通过 Chrome DevTools MCP 逛网页、操作后台）时，在 `config.local.json` 配置 `cdpUrl`（如 `http://127.0.0.1:9222`）即可开启右侧「实时浏览器」面板：

1. **仅配 `cdpUrl`（零额外组件）**：
   - 旁观模式自动 3 秒轻刷新；
   - 点击「接管」切换为 CDP 实时画面流 + 零依赖 WebSocket 键鼠控制 + 隐藏 IME 直打输入。
2. **进阶加配 `go2rtcUrl`（如 `http://127.0.0.1:1984`，极致丝滑远程桌面体验）**：
   - 使用 [`deploy/go2rtc.example.yaml`](./deploy/go2rtc.example.yaml) 启动 [go2rtc](https://github.com/AlexxIT/go2rtc)；
   - 闲时 **0 ffmpeg 进程、0% 编码 CPU**；点击「接管」后自动按需启动 `x11grab -> libx264 Baseline` 推流，优先建立低延迟 **WebRTC (WHEP)** 连接，隧道/防火墙环境自动降级 **MSE H.264 WebSocket**，手机端 25–30fps 丝滑操控！

---

## 🛡️ 生产部署与安全模型

仓库已内置开箱即用的生产模板：

- **Systemd 常驻服务**：[`deploy/agy-workbench.service.example`](./deploy/agy-workbench.service.example)
- **Nginx 反向代理（含 SSE 防缓冲 + `/ws/` WebSocket 升级）**：[`deploy/nginx.conf.example`](./deploy/nginx.conf.example)
- **按需视频推流配置**：[`deploy/go2rtc.example.yaml`](./deploy/go2rtc.example.yaml)

**默认安全护栏**：
- 默认仅监听 `127.0.0.1`，推荐搭配 **Tailscale 内网直连** 或 **Nginx + Cloudflare Access / mTLS** 公网暴露；
- 强制要求配置 `consoleToken`（`X-Console-Token` 校验 + 独立登录遮罩）；
- 文件浏览器严格受 `fileRoots` 白名单 + `realpathSync` 约束，防止路径穿越；
- 上传目录响应强制 `X-Content-Type-Options: nosniff` + 沙箱 CSP，阻断 XSS。

---

## 📊 与同类项目对比

| 特性 | CloudCLI (`claudecodeui`) | OpenClaw / OpenFuse | **PocketAgent（掌中智台）** |
| :--- | :---: | :---: | :---: |
| 多 CLI 适配（Claude / Codex / Gemini / Antigravity） | ✅ | 绑定自有框架 | ✅ **插件化单文件适配器** |
| 零依赖 / 免构建 / ~30MB 内存 | ❌ (React + Vite + Express) | ❌ (重型容器栈) | ✅ **纯 Node ≥ 22 + 单 HTML** |
| 开源协议 | AGPL-3.0 | 各异 / 部分商业化 | ✅ **MIT（商用友好）** |
| 内置实时浏览器接管（WebRTC/H.264 + IME 键盘） | ❌ | 需完整桌面容器 | ✅ **按需推流，闲时 0 开销** |
| 弱网移动端体验（64KB 分片上传 / 断线续流 / 队列） | 一般 | 偏桌面端 | ✅ **原生移动优先打磨** |

---

## 🌍 English Overview

**PocketAgent** is a zero-dependency, single-process (~30MB RAM), mobile-first web workbench that wraps your favorite terminal AI coding agents — **Antigravity CLI**, **Claude Code**, **OpenAI Codex CLI**, and **Gemini CLI** — into a unified, sleek browser UI you can operate comfortably from your phone or desktop.

### Key Highlights
- **Zero Dependencies & Zero Build Step**: Powered purely by Node.js ≥ 22 (`node:http`, `node:crypto`, `node:test`) and a single vanilla HTML/CSS/JS frontend.
- **4-in-1 CLI Adapter Registry**: Switch seamlessly between `agy`, `claude`, `codex`, and `gemini` via `AGY_ADAPTER` or `config.local.json`.
- **On-Demand WebRTC / MSE H.264 Live Browser Takeover**: Watch-mode uses lightweight timed snapshots (0 encoder CPU/RAM); Takeover-mode spins up on-demand H.264 streaming via `go2rtc` paired with a zero-dep RFC6455 WebSocket for mouse/scroll/touch and a hidden-IME proxy `<textarea>` for native mobile keyboards & CJK IMEs.
- **Built for Real-World Mobile Networks**: 64KB chunked uploads (Cloudflare Tunnel & iOS Safari safe), background-resilient SSE streams with completion notifications, message queueing while running, draggable split-pane workbench, and `Cmd/Ctrl + K` command palette.
- **MIT Licensed**: Hack it, self-host it, or integrate it freely.

---

## 📄 License

[MIT](./LICENSE) © Contributors
