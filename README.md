<div align="center">

# PocketAgent

**Put Claude Code, OpenAI Codex, Antigravity, Gemini & any ACP (Agent Client Protocol) agent in your pocket — a zero-dependency, ~30MB RAM, mobile-first cloud workbench with on-demand WebRTC/H.264 live browser takeover.**

[![CI](https://github.com/cihuating1/pocket-agent/actions/workflows/ci.yml/badge.svg)](https://github.com/cihuating1/pocket-agent/actions/workflows/ci.yml)
[![Node.js >= 22](https://img.shields.io/badge/Node.js-%3E%3D22-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Dependencies: 0](https://img.shields.io/badge/Dependencies-0-0ea5e9)](./package.json)
[![License: MIT](https://img.shields.io/badge/License-MIT-f59e0b.svg)](./LICENSE)
[![ACP Ready](https://img.shields.io/badge/Protocol-Universal%20ACP%20%2B%204%20CLIs-8b5cf6)](#-multi-cli--universal-acp-adapters)
[![i18n: EN / 中文](https://img.shields.io/badge/i18n-English%20%7C%20%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87-6366f1)](#-why-pocketagent)

**English** | [简体中文](./README.zh-CN.md)

[Why PocketAgent?](#-why-pocketagent) · [Screenshots](#-screenshots) · [30s Quick Start](#-30-second-quick-start) · [Multi-CLI & ACP](#-multi-cli--universal-acp-adapters) · [Live Browser Takeover](#-on-demand-webrtch264-live-browser-takeover) · [Comparison](#-comparison)

<br/>

<img src="./docs/screenshots/demo.gif" alt="PocketAgent Live Demo — Multi-CLI, Universal ACP, Split-Pane Preview, Cmd+K & i18n" width="100%" />

</div>

---

## 💡 Why PocketAgent?

You run **Claude Code**, **OpenAI Codex CLI**, **Google Antigravity CLI**, or **Gemini CLI** on a 2C4G VPS or home server. The moment you step away from your desk — commuting, on your phone, or answering an alert — controlling your terminal coding agents hits three walls:

1. **Mobile SSH is painful**: tiny viewports, broken code copy, dropped connections, and zero Markdown/image/file preview.
2. **Existing Web UIs are heavy**: React + Vite + Express + Docker stacks consume 500MB–2GB RAM just to sit idle, and many ship under copyleft AGPL-3.0.
3. **Agents get stuck on browser logins / 2FA**: chat-only wrappers can't show or control your server's headless browser, while VNC is laggy and bloated.

**PocketAgent** solves all three in a single zero-dependency Node.js process:

- 🪶 **Zero Dependencies, Zero Build Step (~30MB RAM)**: Pure **Node.js ≥ 22** (`node:http`, `node:crypto`, `node:test`) + a single vanilla HTML/CSS/JS frontend. Runs effortlessly on a $3/mo VPS.
- 🔌 **4-in-1 Pluggable CLI Adapter Layer**: Switch between **Antigravity (`agy`)**, **Claude Code (`claude`)**, **OpenAI Codex (`codex`)**, and **Gemini CLI (`gemini`)** with a single env var.
- 🖥️ **On-Demand WebRTC / MSE H.264 Live Browser Takeover**:
  - **Watch Mode**: lightweight timed screenshots — **0 encoder processes, 0% extra CPU/RAM**;
  - **Takeover Mode**: spins up on-demand H.264 video (25–30fps) via `go2rtc` + zero-dep WebSocket control + **hidden-IME proxy keyboard** (native mobile keyboards & CJK IMEs), **seamless tab switching without dropping video**, **mobile smart drag / 2-finger scroll / 1x–2.4x zoom**, and an immersive mobile fullscreen HUD.
- 🌍 **Built-in English / 简体中文 i18n**: Auto-detects browser locale with an instant `EN / 中` topbar toggle.
- 🛡️ **Persistent ACP Engine, Interactive Approvals & Hidden Git Checkpoints**:
  - **Auto (`⚡`) / Supervised (`🛡️`) permission control**: review and approve write/exec tool calls or answer interactive agent questions right from your phone;
  - **Zero-pollution per-turn Git Checkpoints**: inspect syntax-highlighted turn diffs and one-click restore modified files (with automatic safety snapshots) without creating noisy branches or commits;
  - **On-demand tool output offloading**: keeps `sessions.json` and mobile DOM fast even on 500KB command logs.
- 📱 **Engineered for Real Mobile Networks**: 64KB chunked uploads (Cloudflare Tunnel & iOS Safari safe), incremental SSE resume (`Last-Event-ID`) with completion alerts, optimistic message queueing with recall-to-edit, `⌘S` draft stash, draggable split-pane workbench, and Raycast-style `⌘K / Ctrl+K` command palette.

---

## 🖼️ Screenshots

<table>
  <tr>
    <td width="64%" align="center">
      <img src="./docs/screenshots/desktop-cmdk-en.png" alt="Command Palette Cmd+K" width="100%" /><br/>
      <sub><b>⌘K Command Palette</b> — jump across sessions, models, slash commands & workbench</sub>
    </td>
    <td width="36%" align="center">
      <img src="./docs/screenshots/mobile-view-en.png" alt="Mobile-First UI" width="100%" /><br/>
      <sub><b>Mobile-First UI</b> — floating capsule composer, task plan checklist & weak-network resilience</sub>
    </td>
  </tr>
</table>

---

## 🏗 Architecture

```mermaid
flowchart LR
    Phone["📱 Phone / Desktop Browser<br/>Single-File Mobile-First UI (EN / 中文)"]
    subgraph Server["☁️ Your VPS / Host (~30MB RAM)"]
        Srv["PocketAgent server.mjs<br/>Node.js >= 22 · 0 npm deps"]
        Adp["Adapter Registry<br/>agy · claude · codex · gemini"]
        CLI["Agent CLI Subprocess<br/>stream-json / JSONL"]
        Chrome["Chromium + Xvfb (optional)<br/>CDP :9222"]
        Go2["go2rtc (optional · lazy)<br/>WebRTC WHEP / MSE H.264"]
    end

    Phone <-->|"SSE / 64KB Chunked Upload / REST"| Srv
    Phone <-->|"Zero-Dep WS: Input & H.264 Stream"| Srv
    Srv --> Adp --> CLI
    Srv <-->|"CDP Control & Timed Snapshots"| Chrome
    Srv <-->|"On-Demand Stream"| Go2
    Chrome -.->|"x11grab spawns only on Takeover"| Go2
```

---

## 🔌 Multi-CLI & Universal ACP Adapters

Switch engines per session directly in the UI composer or `⌘K` palette (or via `AGY_ADAPTER` / `config.local.json`):

| `adapter` | CLI / Protocol | Default Binary | Capabilities |
| :--- | :--- | :--- | :--- |
| `agy` *(default)* | **Google Antigravity CLI** | `agy` | Session resume, reasoning steps, plan checklists, tool stream, live model sync |
| `claude` | **Anthropic Claude Code** | `claude` | `stream-json` partial deltas, `--resume`, `TodoWrite` plan mapping, tool execution cards |
| `codex` | **OpenAI Codex CLI** | `codex` | `codex exec --json` / `exec resume`, `command_execution`, `file_change`, `todo_list` |
| `gemini` | **Google Gemini CLI** | `gemini` | `stream-json` live output, `--resume`, tool calls & token stats |
| `acp` | **Universal ACP (Agent Client Protocol)** | `opencode` (`acp`) | Full JSON-RPC 2.0 stdio handshake (`initialize`, `session/new\|load`, `session/prompt`, `session/update`, `session/request_permission`) — works with **OpenCode, Goose, Zed/JetBrains ACP bridges & any custom ACP agent** |

> **Configure any ACP agent** in `config.local.json` (or `AGY_ACP_COMMAND` / `AGY_ACP_ARGS`):
> ```json
> { "adapter": "acp", "acpCommand": "opencode", "acpArgs": ["acp"], "acpAutoApprove": true }
> ```

> **Add any new CLI in <100 lines**: drop a module in [`adapters/`](./adapters/), implement `buildArgs` + `parseEvent`, and register it in [`adapters/index.mjs`](./adapters/index.mjs).

---

## ⚡ 30-Second Quick Start

### 1. Zero-Config Quick Start (1 Command — No `git clone` or `npm install` Needed)

```bash
# Run directly from GitHub via npx (auto-detects installed CLIs & generates a strong token):
npx github:cihuating1/pocket-agent

# On a personal PC with no VPS? Add --tunnel for an instant mobile HTTPS URL via cloudflared:
npx github:cihuating1/pocket-agent --tunnel
```

Or clone locally:

```bash
git clone https://github.com/cihuating1/pocket-agent.git
cd pocket-agent
npm run quickstart   # or: npm run tunnel
```

Or configure manually (`cp config.example.json config.local.json`) and switch engines live from the UI composer or `⌘K` palette — **each session can run a different CLI engine without restarting the server**.

### 2. Optional Environment Overrides / Docker

```bash
# Override default adapter on startup
AGY_ADAPTER=codex  AGY_CONSOLE_TOKEN=my-secret npm start
AGY_ADAPTER=claude AGY_CONSOLE_TOKEN=my-secret npm start

# Or run via Docker Compose
docker compose up -d
```

Open `http://127.0.0.1:3296/` in your browser (or add to your phone's home screen).

### 3. Works on a Personal PC (Windows / macOS / Linux) Without a VPS

- **95% of features work natively on any PC**: all 4 CLI adapters (including Windows `.cmd` binaries), per-session engine switching, workspace file preview, `⌘K` palette, message queueing, and Chrome CDP live takeover (just start local Chrome/Edge with `--remote-debugging-port=9222`).
- **Phone access without a VPS**: run `npm run tunnel` (Cloudflare Quick Tunnel) or `node cli.mjs --lan` (Wi-Fi / Tailscale).
- Only the optional Linux `x11grab` command in `deploy/go2rtc.example.yaml` is Linux-specific (macOS/Windows can use CDP mode directly, or `avfoundation`/`gdigrab` with `go2rtc`).

### 4. Verify & Run Unit Tests

```bash
npm run check   # Syntax-check server.mjs and all 4 adapters
npm test        # Native Node.js node:test suite for all CLI adapters
```

---

## 🖥️ On-Demand WebRTC/H.264 Live Browser Takeover

Point `cdpUrl` in `config.local.json` to your persistent Chromium instance (e.g. `http://127.0.0.1:9222`) to unlock the side **Live Browser** panel:

1. **CDP-only (`cdpUrl`)**: 3-second Watch Mode + live CDP screencast on Takeover + zero-dep WebSocket mouse/touch/keyboard.
2. **Pro Mode (`cdpUrl` + `go2rtcUrl`)**:
   - Use [`deploy/go2rtc.example.yaml`](./deploy/go2rtc.example.yaml) with [go2rtc](https://github.com/AlexxIT/go2rtc);
   - **0 `ffmpeg` processes while idle**; clicking **Take Over** lazily spawns `x11grab -> libx264 Baseline`, preferring low-latency **WebRTC (WHEP)** with automatic **MSE H.264 WebSocket** fallback behind tunnels/firewalls;
   - **Mobile-first controls**: smart horizontal-swipe mouse drag (great for sliders), locked single-finger drag mode, 2-finger scroll, `1x / 1.75x / 2.4x` local zoom, `visualViewport` keyboard-aware HUD, and seamless tab switching with zero stream drops.

---

## 🛡️ Production Deployment & Security

Ready-to-use templates in [`deploy/`](./deploy/):
- **Systemd service**: [`deploy/pocket-agent.service.example`](./deploy/pocket-agent.service.example)
- **Nginx reverse proxy (SSE + `/ws/` WebSocket upgrade)**: [`deploy/nginx.conf.example`](./deploy/nginx.conf.example)
- **Lazy go2rtc H.264 config**: [`deploy/go2rtc.example.yaml`](./deploy/go2rtc.example.yaml)

Security defaults:
- Binds to `127.0.0.1` only (pair with **Tailscale** or **Nginx + Cloudflare Access / mTLS**);
- Token authentication gate (`X-Console-Token` + HttpOnly cookie);
- Strict `fileRoots` allowlist + `realpathSync` traversal guard;
- `X-Content-Type-Options: nosniff` + sandboxed CSP on uploaded files.

---

## 📊 Comparison

| Feature | CloudCLI (`claudecodeui`) | OpenClaw / OpenFuse | **PocketAgent** |
| :--- | :---: | :---: | :---: |
| Multi-CLI (Claude / Codex / Gemini / Antigravity) | ✅ | Bound to own runtime | ✅ **Pluggable single-file adapters** |
| Zero Dependencies / No Build / ~30MB RAM | ❌ (React + Vite + Express) | ❌ (Heavy containers) | ✅ **Pure Node ≥ 22 + single HTML** |
| License | AGPL-3.0 | Mixed / Commercial | ✅ **MIT** |
| Built-in Live Browser Takeover (WebRTC + Mobile Drag) | ❌ | Full desktop container | ✅ **Lazy H.264 (0% idle CPU)** |
| Mobile Weak-Network Polish (64KB chunks / Queue / i18n) | Basic | Desktop-focused | ✅ **Mobile-first from day one** |

---

## 📄 License

[MIT](./LICENSE) © Contributors
