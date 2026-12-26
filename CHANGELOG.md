# Changelog

All notable changes to **PocketAgent** are documented in this file.

## [1.4.0] - 2026-12-27
### Added
- **Persistent ACP Daemon & Interactive Permission Broker**:
  - Added a persistent JSON-RPC 2.0 ACP daemon (`AcpDaemon`) for Antigravity (`executionMode: "acp"`, with automatic seamless fallback to CLI spawn if unavailable) and connected the universal ACP adapter (`adapters/acp.mjs`) to the same interactive permission broker.
  - Added **Auto (`⚡`) / Supervised (`🛡️`)** permission mode toggle (`POST /api/permission/mode`) and floating approval / agent-question dock (`POST /api/permission/respond`) supporting **Allow Once**, **Allow Session**, **Deny**, and interactive choice prompts.
  - Added `POST /api/acp/restart` and `⌘K` actions to manage permission mode and restart the persistent ACP engine.
- **Hidden Git Ref Checkpoints, Diff Viewer & One-Click Restore**:
  - Automatically captures zero-branch-pollution hidden Git ref snapshots (`refs/pocket-agent-checkpoints/<runId>/{pre,post}`) around every agent turn inside Git repositories (auto-cleaned when no files changed).
  - Added `GET /api/checkpoint/diff` and `POST /api/checkpoint/restore` (automatically saving a `before-restore-*` safety snapshot before reverting only files modified in that turn), plus a syntax-colored Turn Diff modal in the UI.
- **On-Demand Tool Output Offloading**:
  - Large tool outputs (>1.6 KB, up to 512 KB) are automatically offloaded to `data/tool-outputs/` with LRU pruning (max 300 files) and loaded on demand via `GET /api/tool-output?key=...` to keep `sessions.json` and DOM lean.
- **Incremental SSE Resume, Optimistic Queue & Draft/Helper Enhancements**:
  - Added `id: <bootId>:<runId>:<seq>` event IDs, 600-event replay buffer (`GET /api/stream?after=...` / `Last-Event-ID`), 20s SSE heartbeats, client-side deduplication, `online` auto-reconnect, and `requestAnimationFrame` DOM batching.
  - Added 0ms optimistic message queuing with **Recall to Edit** (preserving attachments), Composer Draft Stash (`⌘S / Ctrl+S`), optional Helper LLM auto-titling & 3-pill quick follow-up suggestions, and accurate context usage & manual/auto compaction tracking.

## [1.3.1] - 2026-12-17
### Security & Bug Fixes
- **Security hardening**: Gated `X-Agy-Mtls: verified` header trust behind explicit opt-in `trustMtlsHeader: false` (default `false`) to prevent auth bypass when deployed without a sanitizing reverse proxy.
- **Crash prevention**: Added `child.on('error')` handling in `startCliRun` so selecting an uninstalled CLI binary (`ENOENT`) returns a clear inline error instead of crashing the Node.js server.
- **Multi-CLI session fixes**: Fixed fresh-session `adapter` passthrough in `/api/chat` and `/api/queue`, auto-renaming of `"New Chat"` sessions, Windows `agy.cmd models` spawn support, and code block copy/wrap edge cases.
- **Docs & templates**: Fixed broken systemd link in `README.md`, updated `deploy/pocket-agent.service.example`, and added end-to-end security & crash-guard regression tests (`tests/server-security.test.mjs`).

## [1.3.0] - 2026-12-17
### Added
- **Universal ACP (Agent Client Protocol) Adapter (`adapters/acp.mjs`)**: Full JSON-RPC 2.0 stdio driver supporting `initialize`, `session/new`, `session/load`, `session/prompt`, `session/update` (`agent_message_chunk`, `plan`, `tool_call`, `tool_call_update`), `session/cancel`, and configurable `session/request_permission` handling — compatible with OpenCode, Goose, Zed/JetBrains ACP bridges, and any custom ACP agent.
### Fixed
- **Mobile Markdown table layout**: Replaced cramped `white-space: nowrap` headers with balanced column widths (`min-width` / `max-width` + smooth horizontal scrolling inside `.table-wrap`) so wide tables remain readable on phone screens.

## [1.2.0] - 2026-12-17
### Added
- **Per-session CLI engine switcher** in the composer & `⌘K` palette — switch seamlessly between `agy`, `claude`, `codex`, and `gemini` without restarting the server.
- **Zero-config interactive launcher (`cli.mjs` / `npm run quickstart`)**: auto-detects installed CLI agents, generates a strong Console Token, and supports `--tunnel` (Cloudflare Quick Tunnel) and `--lan` for instant phone access even on a personal PC without a VPS.
- **Configurable `iceServers` (STUN/TURN)** + multi-region STUN fallback and lower-latency MSE & drag WebSocket flushing for smoother mobile WebRTC browser takeover.
- **Cross-platform Windows `.cmd` spawn support** (`shell: process.platform === 'win32'`).
- Open-source governance files (`CONTRIBUTING.md`, `SECURITY.md`, `CHANGELOG.md`, GitHub issue/PR templates) and optional `Dockerfile` / `docker-compose.yml`.

## [1.1.0] - 2026-12-17
### Added
- Built-in **English / 简体中文 i18n** with automatic browser locale detection and topbar `EN / 中` toggle.
- Split English-first `README.md` and `README.zh-CN.md` with native screenshots for both languages.
- Mobile browser takeover upgrades: horizontal-swipe smart mouse drag, locked single-finger drag mode, 2-finger smooth scroll, `1x / 1.75x / 2.4x` local canvas zoom, `visualViewport` keyboard-aware fullscreen HUD, and zero-flicker seamless tab switching.

## [1.0.0] - 2026-12-17
### Added
- Initial public release of PocketAgent: zero-dependency Node.js (≥22) server, mobile-first single-file UI, 4-CLI adapter registry (`agy`, `claude`, `codex`, `gemini`), on-demand WebRTC/MSE H.264 live browser takeover, 64KB chunked uploads, SSE background resume, message queueing, `⌘K` palette, and GitHub Actions CI.
