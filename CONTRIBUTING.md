# Contributing to PocketAgent

Thank you for considering contributing to **PocketAgent**! We aim to keep this project **zero-dependency, zero-build, lightweight (~30MB RAM), and mobile-first**.

## Core Design Principles
1. **Zero Runtime Dependencies**: Keep `dependencies: {}` in `package.json`. Use Node.js ≥ 22 built-in modules (`node:http`, `node:crypto`, `node:child_process`, `node:test`, etc.).
2. **No Frontend Build Pipeline**: Keep `public/index.html` self-contained vanilla HTML/CSS/JS so anyone can clone and run `node server.mjs` or `node cli.mjs` immediately.
3. **Cross-Platform First**: Always support Linux, macOS, and Windows (including `.cmd` CLI spawns on `win32`).
4. **Security by Default**: Bind to `127.0.0.1` by default, validate paths with `realpathSync`, and never log tokens or credentials.

## Adding a New CLI Adapter
1. Create `adapters/<name>.mjs` exporting an adapter object with:
   - `id`, `name`, `defaultBin`, `defaultModel`, `defaultModels`
   - `buildEnv(config)`
   - `buildArgs({ prompt, config, uploadsDir, modelId, conversationId })`
   - `parseEvent(obj)` returning normalized events (`session_id`, `text_delta`, `plan`, `tool`, `usage`, `result`)
   - `syncModels(config)`
2. Register it in `adapters/index.mjs`.
3. Add unit tests in `tests/adapters.test.mjs`.

## Local Verification Before Opening a PR
```bash
npm run check
npm test
```
