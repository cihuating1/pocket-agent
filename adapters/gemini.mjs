import { buildCliEnv, extractFilePath, summarizeParams } from './agy.mjs';

export const geminiAdapter = {
  id: 'gemini',
  label: 'Gemini CLI',
  defaultBin: 'gemini',
  defaultModel: 'gemini-2.5-pro',
  defaultModels: [
    { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
    { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
  ],

  buildEnv: buildCliEnv,

  buildArgs({ prompt, modelId, conversationId }) {
    const args = ['-p', prompt, '--output-format', 'stream-json', '--yolo'];
    if (modelId) args.push('-m', modelId);
    if (conversationId) args.push('--resume', conversationId);
    return args;
  },

  parseEvent(obj) {
    const events = [];
    if (obj.session_id) events.push({ type: 'session_id', id: String(obj.session_id) });

    if (obj.type === 'message' && obj.role === 'assistant' && typeof obj.content === 'string' && obj.content) {
      events.push({ type: 'text_delta', stepIndex: 'msg', delta: obj.content });
      return events;
    }
    if (obj.type === 'tool_use') {
      const params = obj.parameters || obj.args || {};
      events.push({
        type: 'tool',
        stepIndex: obj.tool_id || obj.tool_name || 'tool',
        name: obj.tool_name || 'tool',
        params,
        summary: summarizeParams(params),
        filePath: extractFilePath(params),
        state: 'ACTIVE',
        duration: null,
        output: '',
        error: '',
      });
      return events;
    }
    if (obj.type === 'tool_result') {
      const ok = obj.status !== 'error';
      const out = typeof obj.output === 'string' ? obj.output : JSON.stringify(obj.output || '');
      events.push({
        type: 'tool',
        stepIndex: obj.tool_id || obj.tool_name || 'tool',
        name: obj.tool_name || 'tool',
        params: {},
        summary: '',
        filePath: '',
        state: ok ? 'DONE' : 'ERROR',
        duration: null,
        output: ok ? out.slice(0, 4000) : '',
        error: ok ? '' : out.slice(0, 4000),
      });
      return events;
    }
    if (obj.type === 'result') {
      const st = obj.stats || {};
      if (st.input_tokens || st.total_tokens) {
        events.push({
          type: 'usage',
          inputTokens: st.input_tokens || 0,
          cacheReadTokens: st.cached || 0,
          outputTokens: st.output_tokens || 0,
        });
      }
      events.push({
        type: 'result',
        text: typeof obj.response === 'string' ? obj.response : '',
        usage: st,
        duration: typeof st.duration_ms === 'number' ? Number((st.duration_ms / 1000).toFixed(1)) : null,
      });
    }
    return events;
  },

  async syncModels() {
    return { ok: true, models: this.defaultModels };
  },
};
