import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

async function startTempServer(extraEnv = {}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pocket-agent-test-'));
  const port = 3300 + Math.floor(Math.random() * 500);
  const token = 'test-secret-token-123';
  const child = spawn(process.execPath, [path.join(ROOT, 'server.mjs')], {
    cwd: ROOT,
    env: {
      ...process.env,
      AGY_WEB_PORT: String(port),
      AGY_WEB_HOST: '127.0.0.1',
      AGY_CONSOLE_TOKEN: token,
      AGY_DATA_DIR: path.join(tmpDir, 'data'),
      AGY_WORKDIR: tmpDir,
      AGY_CDP_URL: '',
      AGY_GO2RTC_URL: '',
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`${base}/api/auth/status`);
      if (r.ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }

  return {
    base,
    token,
    stop: async () => {
      try { child.kill('SIGTERM'); } catch {}
      await new Promise((r) => setTimeout(r, 150));
      fs.rmSync(tmpDir, { recursive: true, force: true });
    },
  };
}

test('security: spoofed x-agy-mtls header is rejected by default (401)', async () => {
  const srv = await startTempServer();
  try {
    const r = await fetch(`${srv.base}/api/init`, {
      headers: { 'x-agy-mtls': 'verified' },
    });
    assert.equal(r.status, 401);

    const rOk = await fetch(`${srv.base}/api/init`, {
      headers: { 'x-console-token': srv.token },
    });
    assert.equal(rOk.status, 200);
  } finally {
    await srv.stop();
  }
});

test('stability: missing CLI binary (ENOENT) returns error SSE without crashing server & auto-names New Chat', async () => {
  const srv = await startTempServer({
    AGY_ADAPTER: 'codex',
    AGY_BIN: 'definitely-nonexistent-cli-binary-xyz',
  });
  try {
    const chatResp = await fetch(`${srv.base}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-console-token': srv.token },
      body: JSON.stringify({ adapter: 'codex', model: 'gpt-5-codex', text: 'Hello crash guard test' }),
    });
    assert.equal(chatResp.status, 200);
    const sseText = await chatResp.text();
    assert.ok(sseText.includes('"type":"started"'));
    assert.ok(sseText.includes('"type":"done"'));
    assert.ok(sseText.includes('Failed to launch CLI'));

    // Server MUST still be alive and healthy after spawn ENOENT!
    const initResp = await fetch(`${srv.base}/api/init`, {
      headers: { 'x-console-token': srv.token },
    });
    assert.equal(initResp.status, 200);
    const initData = await initResp.json();
    assert.equal(initData.ok, true);
    assert.equal(initData.sessions.length, 1);
    assert.equal(initData.sessions[0].adapter, 'codex');
    assert.equal(initData.sessions[0].title, 'Hello crash guard test');
  } finally {
    await srv.stop();
  }
});
