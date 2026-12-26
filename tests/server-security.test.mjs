import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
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
    tmpDir,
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

test('v1.4: tool output offload security, hidden Git checkpoint diff & lossless restore, and supervised ACP approval', async () => {
  const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pocket-agent-v14-repo-'));
  const mockAcpPath = path.join(repoDir, 'mock-acp-agent.mjs');
  const targetFile = path.join(repoDir, 'hello.txt');
  const createdFile = path.join(repoDir, 'created.txt');

  try {
    // Initialize a real temporary git repo with one committed file
    execFileSync('git', ['-C', repoDir, 'init'], { stdio: 'ignore' });
    execFileSync('git', ['-C', repoDir, 'config', 'user.email', 'test@example.com'], { stdio: 'ignore' });
    execFileSync('git', ['-C', repoDir, 'config', 'user.name', 'Test User'], { stdio: 'ignore' });
    fs.writeFileSync(targetFile, 'line 1\nline 2\n', 'utf8');
    execFileSync('git', ['-C', repoDir, 'add', 'hello.txt'], { stdio: 'ignore' });
    execFileSync('git', ['-C', repoDir, 'commit', '-m', 'init'], { stdio: 'ignore' });

    // Create a mock ACP stdio agent that:
    // 1) requests permission for a write tool
    // 2) once approved, modifies hello.txt, creates created.txt, emits a 3KB tool output & text chunk
    const mockScript = `#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

const cwd = process.cwd();
const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
let pendingPromptId = null;
let sessionId = 'acp_mock_sess_1';

function send(obj) { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...obj }) + '\\n'); }

rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  const msg = JSON.parse(trimmed);
  if (msg.method === 'initialize') {
    send({ id: msg.id, result: { protocolVersion: 1, agentCapabilities: { loadSession: false } } });
  } else if (msg.method === 'session/new') {
    send({ id: msg.id, result: { sessionId } });
  } else if (msg.method === 'session/prompt') {
    pendingPromptId = msg.id;
    send({
      id: 777,
      method: 'session/request_permission',
      params: {
        toolCall: { toolCallId: 'tc_write_1', name: 'edit_file', kind: 'edit', title: 'Edit hello.txt', rawInput: { path: path.join(cwd, 'hello.txt') } },
        options: [
          { optionId: 'allow_once', name: 'Allow Once', kind: 'allow_once' },
          { optionId: 'reject_once', name: 'Reject', kind: 'reject_once' },
        ],
      },
    });
  } else if (msg.id === 777) {
    const picked = msg.result?.outcome?.optionId || 'cancelled';
    if (picked === 'allow_once') {
      fs.writeFileSync(path.join(cwd, 'hello.txt'), 'line 1\\nline 2 modified\\n', 'utf8');
      fs.writeFileSync(path.join(cwd, 'created.txt'), 'brand new file\\n', 'utf8');
      const bigOut = 'TOOL_OUT_START\\n' + 'X'.repeat(3200) + '\\nTOOL_OUT_END';
      send({
        method: 'session/update',
        params: {
          sessionId,
          update: {
            sessionUpdate: 'tool_call_update',
            toolCallId: 'tc_write_1',
            title: 'Edit hello.txt',
            status: 'completed',
            locations: [{ path: path.join(cwd, 'hello.txt') }],
            rawOutput: bigOut,
          },
        },
      });
      send({
        method: 'session/update',
        params: {
          sessionId,
          update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Updated files after approval.' } },
        },
      });
    }
    send({ id: pendingPromptId, result: { stopReason: 'end_turn' } });
  }
});
`;
    fs.writeFileSync(mockAcpPath, mockScript, { mode: 0o755 });

    const srv = await startTempServer({
      AGY_ADAPTER: 'acp',
      AGY_WORKDIR: repoDir,
      AGY_ACP_COMMAND: process.execPath,
      AGY_ACP_ARGS: mockAcpPath,
      AGY_EXECUTION_MODE: 'cli',
    });

    try {
      const headers = { 'Content-Type': 'application/json', 'x-console-token': srv.token };

      // 1. Verify invalid tool-output key traversal is rejected (400)
      const badKey = await fetch(`${srv.base}/api/tool-output?key=../secret`, { headers: { 'x-console-token': srv.token } });
      assert.equal(badKey.status, 400);

      // 2. Switch permission mode to 'supervised'
      const modeRes = await fetch(`${srv.base}/api/permission/mode`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ mode: 'supervised' }),
      });
      assert.equal(modeRes.status, 200);
      assert.equal((await modeRes.json()).mode, 'supervised');

      // 3. Start chat run -> expect SSE permission_request to pause until approved
      const chatPromise = fetch(`${srv.base}/api/chat`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ adapter: 'acp', model: 'acp-default', text: 'Modify repo files' }),
      });

      // Poll /api/init until the supervised permission request appears
      let pendingPerm = null;
      for (let i = 0; i < 40; i++) {
        const initR = await fetch(`${srv.base}/api/init`, { headers: { 'x-console-token': srv.token } });
        const initD = await initR.json();
        if (Array.isArray(initD.pendingPermissions) && initD.pendingPermissions.length > 0) {
          pendingPerm = initD.pendingPermissions[0];
          break;
        }
        await new Promise((r) => setTimeout(r, 80));
      }
      assert.ok(pendingPerm, 'expected pending supervised permission request');
      assert.equal(pendingPerm.toolName, 'edit_file');

      // 4. Approve the permission request
      const approveRes = await fetch(`${srv.base}/api/permission/respond`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ requestId: pendingPerm.requestId, optionId: 'allow_once' }),
      });
      assert.equal(approveRes.status, 200);
      assert.equal((await approveRes.json()).ok, true);

      // Wait for SSE stream to complete
      const chatResp = await chatPromise;
      const sseBody = await chatResp.text();
      assert.ok(sseBody.includes('id: '), 'SSE stream should emit event IDs for incremental resume');
      assert.ok(sseBody.includes('"type":"permission_request"'));
      assert.ok(sseBody.includes('"type":"permission_resolved"'));
      assert.ok(sseBody.includes('Updated files after approval.'));

      // 5. Inspect saved session: check offloaded tool output & hidden Git checkpoint
      const initAfter = await (await fetch(`${srv.base}/api/init`, { headers: { 'x-console-token': srv.token } })).json();
      const sessId = initAfter.sessions[0].id;
      const sessData = await (await fetch(`${srv.base}/api/session/${encodeURIComponent(sessId)}`, { headers: { 'x-console-token': srv.token } })).json();
      const asstMsg = sessData.session.messages.find((m) => m.role === 'assistant');

      assert.ok(asstMsg.tools.length >= 1);
      const tool = asstMsg.tools[0];
      assert.equal(tool.outputTruncated, true);
      assert.ok(tool.outputKey, 'large tool output should be offloaded with outputKey');

      // Fetch full offloaded output on demand
      const fullOutRes = await (await fetch(`${srv.base}/api/tool-output?key=${encodeURIComponent(tool.outputKey)}`, { headers: { 'x-console-token': srv.token } })).json();
      assert.equal(fullOutRes.ok, true);
      assert.ok(fullOutRes.content.includes('TOOL_OUT_START') && fullOutRes.content.includes('TOOL_OUT_END'));
      assert.ok(fullOutRes.chars > 3200);

      // 6. Verify hidden Git checkpoint diff & lossless restore
      assert.ok(asstMsg.checkpoint, 'checkpoint should be recorded for git repo changes');
      assert.ok(asstMsg.checkpoint.filesChanged >= 2);
      const runId = asstMsg.checkpoint.runId;

      const diffRes = await (await fetch(`${srv.base}/api/checkpoint/diff?runId=${encodeURIComponent(runId)}`, { headers: { 'x-console-token': srv.token } })).json();
      assert.equal(diffRes.ok, true);
      assert.ok(diffRes.diff.includes('line 2 modified'));
      assert.ok(diffRes.diff.includes('brand new file'));

      const restoreRes = await (await fetch(`${srv.base}/api/checkpoint/restore`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ runId }),
      })).json();
      assert.equal(restoreRes.ok, true);
      assert.ok(restoreRes.safetyRef, 'restore should save a safety ref');
      assert.equal(fs.readFileSync(targetFile, 'utf8'), 'line 1\nline 2\n');
      assert.equal(fs.existsSync(createdFile), false, 'newly created file should be removed on restore');
    } finally {
      await srv.stop();
    }
  } finally {
    fs.rmSync(repoDir, { recursive: true, force: true });
  }
});
