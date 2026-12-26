<div align="center">

# PocketAgent · 掌中智台

**把你的云端 AI 编程助手装进口袋 — 零依赖、免构建、30MB 内存的移动优先多 CLI 云端工作台**

[![CI](https://github.com/cihuating1/pocket-agent/actions/workflows/ci.yml/badge.svg)](https://github.com/cihuating1/pocket-agent/actions/workflows/ci.yml)
[![Node.js >= 22](https://img.shields.io/badge/Node.js-%3E%3D22-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Dependencies: 0](https://img.shields.io/badge/Dependencies-0-0ea5e9)](./package.json)
[![License: MIT](https://img.shields.io/badge/License-MIT-f59e0b.svg)](./LICENSE)
[![i18n: EN / 中文](https://img.shields.io/badge/i18n-English%20%7C%20%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87-6366f1)](#-为什么做-pocketagent掌中智台)

[English](./README.md) | **简体中文**

[为什么做它](#-为什么做-pocketagent掌中智台) · [界面预览](#-界面预览) · [30 秒快速上手](#-30-秒快速上手支持-vps也支持直接部署在个人-windowsmacoslinux-电脑) · [多 CLI 适配](#-多-cli-适配) · [实时浏览器接管](#-按需-webrtch264-实时浏览器接管) · [对比同类方案](#-与同类项目对比)

<br/>

<img src="./docs/screenshots/demo.gif" alt="PocketAgent 动态演示 — 多 CLI / 通用 ACP 实时切换、代码预览、⌘K 与中英双语" width="100%" />

</div>

---

## 💡 为什么做 PocketAgent（掌中智台）？

你把 **Claude Code**、**OpenAI Codex**、**Antigravity CLI** 或 **Gemini CLI** 部署在 2C4G 云服务器或家里常开的主机上。可一旦离开电脑——通勤路上、躺床上、手机收到告警——想让 Agent 帮查日志、修 Bug、甚至替它过一下网页 2FA 登录，往往会撞上三堵墙：

1. **手机 SSH 终端极难操作**：屏幕太小、复制代码块痛苦、断网就断流、没法预览 Markdown/图片/代码文件；
2. **传统 Web UI 太重**：React + Vite + Express + Docker 全家桶光常驻就吃掉 500MB–2GB 内存，且不少是强传染 AGPL 协议；
3. **Agent 卡在登录/验证页干瞪眼**：普通聊天壳看不到服务端浏览器，装 VNC 又卡又吃资源，手机上更是滑块都拖不动。

**PocketAgent（掌中智台）** 就是为解决这三件事而生的：

- 🪶 **极致轻量，零依赖免构建**：仅需 **Node.js ≥ 22**，0 个 npm 第三方包，单文件后端 + 单文件前端，常驻内存 **~30MB**，在 1C2G / 2C4G 小鸡上也丝滑如飞。
- 🔌 **一套界面，通吃 4 大 Agent CLI**：内置统一适配器层，一行配置无缝切换 **Antigravity (`agy`)**、**Claude Code (`claude`)**、**OpenAI Codex (`codex`)**、**Google Gemini (`gemini`)**。
- 🖥️ **按需 WebRTC / MSE H.264 浏览器接管 + 手机端深度适配**：
  - **观望模式**：3 秒定时轻刷新，**0 编码器进程、0 额外 CPU/内存**；
  - **接管模式**：一键唤起按需 H.264 视频流（25–30fps）+ 零依赖双向 WebSocket 键鼠操控 + **隐藏 IME 代理键盘**（手机原生键盘/桌面中文拼音直打）；
  - **手机端专属体验**：切标签不断流零闪烁、智能横滑拖拽（原生支持滑块拖动）+ 锁定单指拖拽 + 双指滚动 + `1x / 1.75x / 2.4x` 局部放大 + 软键盘自适应全屏 HUD。
- 🌍 **内置中/英双语界面 (`i18n`)**：自动识别浏览器语言，顶栏一键 `EN / 中` 即时切换。
- 🛡️ **常驻 ACP 引擎、交互式权限审批与无痕 Git Checkpoint**：
  - **自动放行 (`⚡`) / 审批把关 (`🛡️`) 双模式**：手机端随时审批写文件/执行命令或回复 Agent 交互式提问，支持「允许本次 / 本会话放行 / 拒绝」；
  - **零分支污染的每轮代码快照**：自动通过隐藏 Git Ref 记录每轮修改，随时查看高亮 Diff 并一键无痕回滚（回滚前自动留存保险快照）；
  - **大工具输出自动落盘按需展开**：超 1.6KB 命令日志自动落盘、按需拉取全文，长对话依然丝滑。
- 📱 **弱网移动优先细节**：64KB 分片上传（过 Cloudflare Tunnel 与 iOS Safari）、`Last-Event-ID` 增量 SSE 断线续传与完成提醒、0ms 乐观排队与撤回编辑、`⌘S` 草稿暂存、拖拽分栏工作台与 `⌘K / Ctrl+K` 命令面板。

---

## 🖼️ 界面预览

<table>
  <tr>
    <td width="64%" align="center">
      <img src="./docs/screenshots/desktop-cmdk.png" alt="⌘K 全局命令面板" width="100%" /><br/>
      <sub><b>⌘K 全局命令面板</b>：一键切换会话、模型、快捷指令与工作台</sub>
    </td>
    <td width="36%" align="center">
      <img src="./docs/screenshots/mobile-view.png" alt="移动优先竖屏界面" width="100%" /><br/>
      <sub><b>移动优先竖屏界面</b>：悬浮胶囊输入栏、任务计划卡与弱网优化</sub>
    </td>
  </tr>
</table>

---

## 🔌 多 CLI 适配

只需设置环境变量 `AGY_ADAPTER` 或修改 `config.local.json` 中的 `"adapter"` 即可切换底层引擎：

| `adapter` | 对应工具 | 默认命令 | 支持能力 |
| :--- | :--- | :--- | :--- |
| `agy` *(默认)* | **Google Antigravity CLI** | `agy` | 会话续聊、思考步骤、计划清单、工具调用流、动态同步模型 |
| `claude` | **Anthropic Claude Code** | `claude` | `stream-json` 增量流、`--resume` 续聊、`TodoWrite` 计划映射、工具卡片 |
| `codex` | **OpenAI Codex CLI** | `codex` | `codex exec --json` / `exec resume`、`command_execution` / `file_change` / `todo_list` |
| `gemini` | **Google Gemini CLI** | `gemini` | `stream-json` 实时输出、`--resume`、工具调用与用量统计 |
| `acp` | **通用 ACP 协议适配器** | `opencode` (`acp`) | 完整 JSON-RPC 2.0 stdio 握手（`initialize`、`session/new\|load`、`session/prompt`、`session/update`、权限自动响应）— 兼容 **OpenCode、Goose 及任意支持 ACP 的 Agent** |

---

## ⚡ 30 秒快速上手（支持 VPS，也支持直接部署在个人 Windows/macOS/Linux 电脑）

```bash
# 免克隆、免安装依赖，一行命令直接跑（自动探测本机 CLI 并生成强随机 Token）：
npx github:cihuating1/pocket-agent

# 没有云服务器、直接跑在自己电脑上？加 --tunnel 自动拉起 Cloudflare 临时隧道供手机直连：
npx github:cihuating1/pocket-agent --tunnel
```

也可以本地克隆运行：

```bash
git clone https://github.com/cihuating1/pocket-agent.git
cd pocket-agent
npm run quickstart   # 或: npm run tunnel
```

启动后即可在输入框左下角或 `⌘K` 面板里**按会话实时切换 4 家 CLI 引擎**（无需重启服务），也可以在 `config.local.json` 中配置 `iceServers`（STUN / Cloudflare Calls TURN / `coturn`）加速移动弱网 WebRTC 连接。

运行语法校验与多 CLI 适配器单测：

```bash
npm run check && npm test
```

---

## 🖥️ 按需 WebRTC/H.264 实时浏览器接管

在 `config.local.json` 配置持久化 Chrome 的 `cdpUrl`（如 `http://127.0.0.1:9222`）即可开启实时浏览器面板；再配可选的 `go2rtcUrl`（见 [`deploy/go2rtc.example.yaml`](./deploy/go2rtc.example.yaml)）即可获得闲时 0% 编码 CPU、接管时 25–30fps WebRTC/MSE H.264 远程桌面体验。

---

## 📊 与同类项目对比

| 特性 | CloudCLI (`claudecodeui`) | OpenClaw / OpenFuse | **PocketAgent（掌中智台）** |
| :--- | :---: | :---: | :---: |
| 多 CLI 适配（Claude / Codex / Gemini / Antigravity） | ✅ | 绑定自有框架 | ✅ **插件化单文件适配器** |
| 零依赖 / 免构建 / ~30MB 内存 | ❌ (React + Vite + Express) | ❌ (重型容器栈) | ✅ **纯 Node ≥ 22 + 单 HTML** |
| 开源协议 | AGPL-3.0 | 各异 / 部分商业化 | ✅ **MIT** |
| 内置实时浏览器接管（WebRTC + 手机拖拽缩放） | ❌ | 需完整桌面容器 | ✅ **按需推流，闲时 0 开销** |
| 中英双语 + 弱网移动体验 | 一般 | 偏桌面端 | ✅ **原生移动优先 + EN/中文** |

---

## 📄 License

[MIT](./LICENSE) © Contributors
