/**
 * Universal ACP (Agent Client Protocol) Adapter
 * Speaks JSON-RPC 2.0 over stdio (initialize -> session/new|load -> session/prompt -> session/update).
 * Compatible with any ACP-compliant agent (OpenCode, Goose, Claude/Codex/Gemini ACP bridges, custom agents).
 */
import { buildCliEnv } from './agy.mjs';

function mapAcpStatus(st) {
  const s = String(st || '').toLowerCase();
  if (s === 'completed' || s === 'done' || s === 'succeeded') return 'DONE';
  if (s === 'failed' || s === 'error' || s === 'cancelled') return 'ERROR';
  return 'ACTIVE';
}

function mapAcpPlanStatus(st) {
  const s = String(st || '').toLowerCase();
  if (s === 'completed' || s === 'done') return 'done';
  if (s === 'in_progress' || s === 'active' || s === 'running') return 'in_progress';
  if (s === 'failed' || s === 'cancelled') return 'failed';
  return 'pending';
}

function extractTextContent(content) {
  if (!content) return '';
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map(extractTextContent).filter(Boolean).join('\n');
  if (typeof content.text === 'string') return content.text;
  if (content.content) return extractTextContent(content.content);
  return '';
}

function extractAcpFilePath(update) {
  if (Array.isArray(update?.locations) && update.locations.length) {
    const p = update.locations[0]?.path || update.locations[0]?.uri || '';
    if (typeof p === 'string' && p.startsWith('/')) return p;
  }
  const raw = update?.rawInput;
  if (raw && typeof raw === 'object') {
    const c = raw.path || raw.file_path || raw.filePath || raw.target_file || '';
    if (typeof c === 'string' && c.startsWith('/')) return c;
  }
  return '';
}

export const acpAdapter = {
  id: 'acp',
  name: 'Universal ACP',
  transport: 'acp-stdio',
  defaultBin: 'opencode',
  defaultModel: 'acp-default',
  defaultModels: [
    { id: 'acp-default', label: 'Agent Default (ACP)' },
  ],

  buildEnv: buildCliEnv,

  getCommand(config) {
    if (config.acpCommand) return config.acpCommand;
    if (config.adapterBins?.acp) return config.adapterBins.acp;
    if (config.adapter === 'acp' && config.cliBin) return config.cliBin;
    return this.defaultBin;
  },

  buildArgs({ config }) {
    if (Array.isArray(config?.acpArgs) && config.acpArgs.length) return [...config.acpArgs];
    return ['acp'];
  },

  /**
   * Parse an incoming ACP JSON-RPC 2.0 message into normalized PocketAgent events.
   */
  parseEvent(obj) {
    const events = [];
    if (!obj || typeof obj !== 'object') return events;

    if (obj.method === 'session/update' && obj.params?.update) {
      const upd = obj.params.update;
      const kind = upd.sessionUpdate || upd.type || '';

      if (kind === 'agent_message_chunk' || kind === 'agent_output') {
        const delta = extractTextContent(upd.content);
        if (delta) events.push({ type: 'text_delta', stepIndex: 'acp_msg', delta });
        return events;
      }

      if (kind === 'plan' && Array.isArray(upd.entries)) {
        const steps = upd.entries
          .map((e) => ({
            title: String(e.content || e.title || '').trim(),
            status: mapAcpPlanStatus(e.status),
          }))
          .filter((s) => s.title);
        if (steps.length) events.push({ type: 'plan', steps });
        return events;
      }

      if (kind === 'tool_call' || kind === 'tool_call_update') {
        const stepIndex = upd.toolCallId || upd.id || 'acp_tool';
        const state = mapAcpStatus(upd.status);
        const name = upd.title || upd.kind || upd.name || 'tool';
        const rawIn = upd.rawInput && typeof upd.rawInput === 'object' ? upd.rawInput : {};
        const summary = typeof upd.title === 'string' && upd.kind
          ? upd.title
          : String(rawIn.command || rawIn.path || rawIn.query || '').slice(0, 140);
        const output = extractTextContent(upd.content) || (typeof upd.rawOutput === 'string' ? upd.rawOutput : (upd.rawOutput ? JSON.stringify(upd.rawOutput).slice(0, 512 * 1024) : ''));
        events.push({
          type: 'tool',
          stepIndex,
          name: String(name).slice(0, 80),
          params: rawIn,
          summary,
          filePath: extractAcpFilePath(upd),
          state,
          output: state !== 'ACTIVE' ? String(output || '').slice(0, 512 * 1024) : '',
          error: state === 'ERROR' ? String(output || 'Tool failed').slice(0, 512 * 1024) : '',
        });
        return events;
      }
    }

    return events;
  },

  /**
   * Drives a complete ACP JSON-RPC 2.0 stdio turn:
   * initialize -> session/load (or session/new) -> session/prompt -> end_turn.
   */
  createSessionDriver({ child, prompt, config, conversationId, onEvent, onDone, onPermissionRequest }) {
    let nextId = 1;
    let initReqId = 0;
    let sessionReqId = 0;
    let promptReqId = 0;
    let activeSessionId = '';
    let loadFallbackTried = false;
    let finished = false;

    const sendRpc = (payload) => {
      if (!child.stdin || child.stdin.destroyed) return;
      try { child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...payload }) + '\n'); } catch {}
    };

    const sendNewSession = () => {
      sessionReqId = nextId++;
      sendRpc({
        id: sessionReqId,
        method: 'session/new',
        params: { cwd: config.workdir, mcpServers: [] },
      });
    };

    const sendPrompt = (sid) => {
      activeSessionId = sid;
      onEvent({ type: 'session_id', id: sid });
      promptReqId = nextId++;
      sendRpc({
        id: promptReqId,
        method: 'session/prompt',
        params: {
          sessionId: sid,
          prompt: [{ type: 'text', text: prompt }],
        },
      });
    };

    const finish = (errMsg = '') => {
      if (finished) return;
      finished = true;
      if (errMsg) onEvent({ type: 'result', text: `ACP error: ${errMsg}` });
      try { child.stdin?.end(); } catch {}
      if (typeof onDone === 'function') onDone();
    };

    // Kick off ACP handshake immediately
    initReqId = nextId++;
    sendRpc({
      id: initReqId,
      method: 'initialize',
      params: {
        protocolVersion: 1,
        clientInfo: { name: 'pocket-agent', version: '1.3.0' },
        clientCapabilities: {
          fs: { readTextFile: false, writeTextFile: false },
          terminal: false,
        },
      },
    });

    return {
      handleMessage(obj) {
        if (!obj || typeof obj !== 'object') return;

        // 1. Incoming agent -> client request: session/request_permission
        if (obj.method === 'session/request_permission' && obj.id !== undefined) {
          if (typeof onPermissionRequest === 'function') {
            onPermissionRequest(obj.id, obj.params || {}, (result) => {
              sendRpc({ id: obj.id, result });
            });
            return;
          }
          const opts = Array.isArray(obj.params?.options) ? obj.params.options : [];
          const autoApprove = config.acpAutoApprove !== false;
          const picked = autoApprove
            ? (opts.find((o) => o.kind === 'allow_once' || o.kind === 'allow_always') || opts[0])
            : (opts.find((o) => o.kind === 'reject_once' || o.kind === 'reject_always') || null);
          sendRpc({
            id: obj.id,
            result: {
              outcome: picked
                ? { outcome: 'selected', optionId: picked.optionId || picked.id }
                : { outcome: 'cancelled' },
            },
          });
          return;
        }

        // 2. Incoming JSON-RPC responses to our handshake/prompt requests
        if (obj.id !== undefined && !obj.method) {
          if (obj.id === initReqId) {
            if (obj.error) { finish(obj.error.message || 'initialize failed'); return; }
            const canLoad = Boolean(obj.result?.agentCapabilities?.loadSession);
            if (conversationId && canLoad) {
              loadFallbackTried = true;
              sessionReqId = nextId++;
              sendRpc({
                id: sessionReqId,
                method: 'session/load',
                params: { sessionId: conversationId, cwd: config.workdir, mcpServers: [] },
              });
            } else {
              sendNewSession();
            }
            return;
          }

          if (obj.id === sessionReqId) {
            if (obj.error) {
              if (loadFallbackTried) {
                loadFallbackTried = false;
                sendNewSession();
                return;
              }
              finish(obj.error.message || 'session/new failed');
              return;
            }
            const sid = obj.result?.sessionId || conversationId;
            if (!sid) { finish('missing sessionId in ACP response'); return; }
            sendPrompt(String(sid));
            return;
          }

          if (obj.id === promptReqId) {
            if (obj.error) { finish(obj.error.message || 'session/prompt failed'); return; }
            onEvent({ type: 'result', text: '', stopReason: obj.result?.stopReason || 'end_turn' });
            finish();
            return;
          }
          return;
        }

        // 3. Notifications (session/update)
        for (const ev of acpAdapter.parseEvent(obj)) {
          onEvent(ev);
        }
      },
      cancel() {
        if (activeSessionId && !finished) {
          sendRpc({ method: 'session/cancel', params: { sessionId: activeSessionId } });
        }
      },
    };
  },

  async syncModels() {
    return { ok: true, models: this.defaultModels };
  },
};
