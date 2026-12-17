import test from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { getAdapter, listAdapters } from '../adapters/index.mjs';

test('registry exposes all 5 CLI & protocol adapters (including universal ACP)', () => {
  const all = listAdapters();
  const ids = all.map((a) => a.id).sort();
  assert.deepEqual(ids, ['acp', 'agy', 'claude', 'codex', 'gemini']);
  for (const a of all) assert.ok(typeof a.name === 'string' && a.name.trim().length > 0, `missing name on ${a.id}`);
});

test('agy adapter builds args and parses step_update events', () => {
  const agy = getAdapter('agy');
  const args = agy.buildArgs({ prompt: 'hi', config: { addDirs: [] }, uploadsDir: '/nonexistent', modelId: 'gemini-4-neon-high', conversationId: 'conv-1' });
  assert.ok(args.includes('--output-format') && args.includes('stream-json') && args.includes('--conversation') && args.includes('conv-1'));

  const evs = agy.parseEvent({
    conversation_id: 'conv-1',
    event: 'step_update',
    step_update: { step_index: 2, step_type: 'agent_response', text_delta: 'hello', usage: { input_tokens: 100, cache_read_tokens: 200, output_tokens: 15 } },
  });
  assert.ok(evs.some((e) => e.type === 'session_id' && e.id === 'conv-1'));
  assert.ok(evs.some((e) => e.type === 'text_delta' && e.delta === 'hello'));
  assert.ok(evs.some((e) => e.type === 'usage' && e.inputTokens === 100));

  const planEvs = agy.parseEvent({
    event: 'step_update',
    step_update: { step_index: 3, step_type: 'tool', tool_name: 'update_steps', tool_info: { parameters: { steps: [{ title: 'Step A', status: 'done' }] } } },
  });
  assert.ok(planEvs.some((e) => e.type === 'plan' && e.steps[0].title === 'Step A'));
});

test('claude adapter builds args and parses stream_event / TodoWrite / tool_result', () => {
  const claude = getAdapter('claude');
  const args = claude.buildArgs({ prompt: 'fix bug', config: { addDirs: [] }, uploadsDir: '/nonexistent', modelId: 'claude-sonnet-4-5', conversationId: 'sess-9' });
  assert.ok(args.includes('--include-partial-messages') && args.includes('--resume') && args.includes('sess-9'));

  const deltaEvs = claude.parseEvent({
    session_id: 'sess-9',
    type: 'stream_event',
    event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'world' } },
  });
  assert.ok(deltaEvs.some((e) => e.type === 'session_id' && e.id === 'sess-9'));
  assert.ok(deltaEvs.some((e) => e.type === 'text_delta' && e.delta === 'world'));

  const todoEvs = claude.parseEvent({
    type: 'assistant',
    message: { content: [{ type: 'tool_use', id: 'tu_1', name: 'TodoWrite', input: { todos: [{ content: 'Write tests', status: 'completed' }] } }] },
  });
  assert.ok(todoEvs.some((e) => e.type === 'plan' && e.steps[0].status === 'done'));

  const resEvs = claude.parseEvent({
    type: 'user',
    message: { content: [{ type: 'tool_result', tool_use_id: 'tu_1', content: 'PASS', is_error: false }] },
  });
  assert.ok(resEvs.some((e) => e.type === 'tool' && e.state === 'DONE' && e.output === 'PASS'));
});

test('codex adapter builds exec/resume args and parses item lifecycle', () => {
  const codex = getAdapter('codex');
  const args = codex.buildArgs({ prompt: 'check status', modelId: 'gpt-5-codex', conversationId: 'th_42' });
  assert.deepEqual(args.slice(0, 3), ['exec', 'resume', 'th_42']);

  const evs = codex.parseEvent({
    thread_id: 'th_42',
    type: 'item.completed',
    item: { id: 'i1', type: 'command_execution', command: 'ls -la', aggregated_output: 'ok', exit_code: 0 },
  });
  assert.ok(evs.some((e) => e.type === 'session_id' && e.id === 'th_42'));
  assert.ok(evs.some((e) => e.type === 'tool' && e.name === 'shell' && e.state === 'DONE'));
});

test('gemini adapter builds args and parses message/tool/result events', () => {
  const gemini = getAdapter('gemini');
  const args = gemini.buildArgs({ prompt: 'summarize', modelId: 'gemini-2.5-pro', conversationId: 'g_7' });
  assert.ok(args.includes('--output-format') && args.includes('stream-json') && args.includes('--resume'));

  const evs = gemini.parseEvent({ session_id: 'g_7', type: 'message', role: 'assistant', content: 'done!' });
  assert.ok(evs.some((e) => e.type === 'session_id' && e.id === 'g_7'));
  assert.ok(evs.some((e) => e.type === 'text_delta' && e.delta === 'done!'));
});

test('universal ACP adapter parses session/update events and drives JSON-RPC 2.0 stdio handshake', () => {
  const acp = getAdapter('acp');
  assert.equal(acp.transport, 'acp-stdio');

  const msgEvs = acp.parseEvent({
    jsonrpc: '2.0',
    method: 'session/update',
    params: {
      sessionId: 'acp_1',
      update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Hello from ACP!' } },
    },
  });
  assert.ok(msgEvs.some((e) => e.type === 'text_delta' && e.delta === 'Hello from ACP!'));

  const planEvs = acp.parseEvent({
    jsonrpc: '2.0',
    method: 'session/update',
    params: {
      sessionId: 'acp_1',
      update: { sessionUpdate: 'plan', entries: [{ content: 'Audit code', status: 'completed' }] },
    },
  });
  assert.ok(planEvs.some((e) => e.type === 'plan' && e.steps[0].title === 'Audit code' && e.steps[0].status === 'done'));

  const toolEvs = acp.parseEvent({
    jsonrpc: '2.0',
    method: 'session/update',
    params: {
      sessionId: 'acp_1',
      update: {
        sessionUpdate: 'tool_call_update',
        toolCallId: 'tc_9',
        title: 'Run tests',
        status: 'completed',
        locations: [{ path: '/tmp/app.mjs' }],
        rawOutput: 'all passed',
      },
    },
  });
  assert.ok(toolEvs.some((e) => e.type === 'tool' && e.state === 'DONE' && e.filePath === '/tmp/app.mjs' && e.output === 'all passed'));

  // Full JSON-RPC 2.0 handshake simulation (initialize -> session/new -> request_permission -> session/prompt -> end_turn)
  const sentToAgent = [];
  const fakeStdin = new PassThrough();
  fakeStdin.on('data', (chunk) => {
    for (const line of chunk.toString('utf8').split('\n').filter(Boolean)) {
      sentToAgent.push(JSON.parse(line));
    }
  });
  const emitted = [];
  let doneCalled = false;
  const driver = acp.createSessionDriver({
    child: { stdin: fakeStdin },
    prompt: 'Hello ACP agent',
    config: { workdir: '/tmp', acpAutoApprove: true },
    conversationId: '',
    onEvent: (ev) => emitted.push(ev),
    onDone: () => { doneCalled = true; },
  });

  // 1. Driver should immediately send initialize
  assert.equal(sentToAgent[0].method, 'initialize');
  driver.handleMessage({ jsonrpc: '2.0', id: sentToAgent[0].id, result: { protocolVersion: 1, agentCapabilities: { loadSession: true } } });

  // 2. Driver should send session/new
  assert.equal(sentToAgent[1].method, 'session/new');
  driver.handleMessage({ jsonrpc: '2.0', id: sentToAgent[1].id, result: { sessionId: 'sess_acp_42' } });

  // 3. Driver should emit session_id and send session/prompt
  assert.ok(emitted.some((e) => e.type === 'session_id' && e.id === 'sess_acp_42'));
  assert.equal(sentToAgent[2].method, 'session/prompt');

  // 4. Agent requests permission -> driver auto-approves allow_once
  driver.handleMessage({
    jsonrpc: '2.0',
    id: 99,
    method: 'session/request_permission',
    params: { options: [{ optionId: 'opt_allow', kind: 'allow_once' }, { optionId: 'opt_deny', kind: 'reject_once' }] },
  });
  assert.equal(sentToAgent[3].id, 99);
  assert.equal(sentToAgent[3].result.outcome.optionId, 'opt_allow');

  // 5. Agent streams chunk then completes turn
  driver.handleMessage({
    jsonrpc: '2.0',
    method: 'session/update',
    params: { sessionId: 'sess_acp_42', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Done!' } } },
  });
  driver.handleMessage({ jsonrpc: '2.0', id: sentToAgent[2].id, result: { stopReason: 'end_turn' } });

  assert.ok(emitted.some((e) => e.type === 'text_delta' && e.delta === 'Done!'));
  assert.ok(emitted.some((e) => e.type === 'result' && e.stopReason === 'end_turn'));
  assert.equal(doneCalled, true);
});
