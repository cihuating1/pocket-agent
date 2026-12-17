# Changelog

All notable changes to **PocketAgent** are documented in this file.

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
