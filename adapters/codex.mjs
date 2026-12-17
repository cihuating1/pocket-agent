import { buildCliEnv, extractFilePath } from './agy.mjs';

export const codexAdapter = {
  id: 'codex',
  label: 'OpenAI Codex CLI',
  defaultBin: 'codex',
  defaultModel: 'gpt-5-codex',
  defaultModels: [
    { id: 'gpt-5-codex', label: 'GPT-5 Codex' },
    { id: 'gpt-5', label: 'GPT-5' },
    { id: 'o4-mini', label: 'o4-mini' },
  ],

  buildEnv: buildCliEnv,

  buildArgs({ prompt, modelId, conversationId }) {
    const args = conversationId
      ? ['exec', 'resume', conversationId, '--json', '--full-auto']
      : ['exec', '--json', '--full-auto'];
    if (modelId) args.push('--model', modelId);
    args.push(prompt);
    return args;
  },

  parseEvent(obj) {
    const events = [];
    if (obj.thread_id) events.push({ type: 'session_id', id: String(obj.thread_id) });

    // Codex CLI NDJSON item lifecycle events
    if (obj.type === 'item.completed' || obj.type === 'item.started' || obj.type === 'item.updated') {
      const item = obj.item || {};
      const done = obj.type === 'item.completed';

      if (item.type === 'agent_message' && typeof item.text === 'string' && item.text) {
        if (done) events.push({ type: 'text_delta', stepIndex: item.id || 'msg', delta: item.text });
      } else if (item.type === 'command_execution') {
        events.push({
          type: 'tool',
          stepIndex: item.id || 'cmd',
          name: 'shell',
          params: { command: item.command || '' },
          summary: String(item.command || '').slice(0, 140),
          filePath: '',
          state: done ? (item.exit_code && item.exit_code !== 0 ? 'ERROR' : 'DONE') : 'ACTIVE',
          duration: null,
          output: String(item.aggregated_output || '').slice(0, 4000),
          error: done && item.exit_code ? String(item.aggregated_output || `exit ${item.exit_code}`).slice(0, 4000) : '',
        });
      } else if (item.type === 'file_change') {
        const changes = Array.isArray(item.changes) ? item.changes : [];
        const firstPath = changes[0]?.path || '';
        events.push({
          type: 'tool',
          stepIndex: item.id || 'file',
          name: 'file_change',
          params: { path: firstPath },
          summary: changes.map((c) => `${c.kind || 'edit'} ${c.path || ''}`).join(', ').slice(0, 140),
          filePath: extractFilePath({ path: firstPath }),
          state: done ? 'DONE' : 'ACTIVE',
          duration: null,
          output: '',
          error: '',
        });
      } else if (item.type === 'todo_list' && Array.isArray(item.items)) {
        events.push({
          type: 'plan',
          steps: item.items.map((it) => ({
            title: String(it?.text || ''),
            status: it?.completed ? 'done' : 'pending',
          })),
        });
      }
      return events;
    }

    if (obj.type === 'turn.completed' && obj.usage) {
      events.push({
        type: 'usage',
        inputTokens: obj.usage.input_tokens || 0,
        cacheReadTokens: obj.usage.cached_input_tokens || 0,
        outputTokens: obj.usage.output_tokens || 0,
      });
    }
    return events;
  },

  async syncModels() {
    return { ok: true, models: this.defaultModels };
  },
};
