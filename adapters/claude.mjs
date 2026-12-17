import fs from 'node:fs';
import { buildCliEnv, extractFilePath, summarizeParams } from './agy.mjs';

export const claudeAdapter = {
  id: 'claude',
  label: 'Claude Code CLI',
  defaultBin: 'claude',
  defaultModel: 'claude-sonnet-4-5',
  defaultModels: [
    { id: 'claude-sonnet-4-5', label: 'Claude Sonnet 4.5' },
    { id: 'claude-opus-4-5', label: 'Claude Opus 4.5' },
    { id: 'claude-haiku-4-5', label: 'Claude Haiku 4.5' },
  ],

  buildEnv: buildCliEnv,

  buildArgs({ prompt, config, uploadsDir, modelId, conversationId }) {
    const args = [
      '-p', prompt,
      '--output-format', 'stream-json',
      '--verbose',
      '--include-partial-messages',
      '--dangerously-skip-permissions',
    ];
    const extraDirs = new Set([...(config.addDirs || []), uploadsDir]);
    for (const d of extraDirs) {
      if (d && fs.existsSync(d)) args.push('--add-dir', d);
    }
    if (modelId) args.push('--model', modelId);
    if (conversationId) args.push('--resume', conversationId);
    return args;
  },

  parseEvent(obj) {
    const events = [];
    if (obj.session_id) events.push({ type: 'session_id', id: String(obj.session_id) });

    // Token-level streaming deltas from Anthropic Messages API stream_event wrapper
    if (obj.type === 'stream_event' && obj.event) {
      const ev = obj.event;
      if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta' && ev.delta.text) {
        events.push({ type: 'text_delta', stepIndex: ev.index ?? 0, delta: ev.delta.text });
      }
      if (ev.type === 'message_start' && ev.message?.usage) {
        const u = ev.message.usage;
        events.push({
          type: 'usage',
          inputTokens: u.input_tokens || 0,
          cacheReadTokens: u.cache_read_input_tokens || 0,
          outputTokens: u.output_tokens || 0,
        });
      }
      return events;
    }

    // Complete assistant message blocks (tool_use & fallback text)
    if (obj.type === 'assistant' && Array.isArray(obj.message?.content)) {
      if (obj.message.usage) {
        const u = obj.message.usage;
        events.push({
          type: 'usage',
          inputTokens: u.input_tokens || 0,
          cacheReadTokens: u.cache_read_input_tokens || 0,
          outputTokens: u.output_tokens || 0,
        });
      }
      for (const blk of obj.message.content) {
        if (blk.type === 'tool_use') {
          const params = blk.input || {};
          if (blk.name === 'TodoWrite' && Array.isArray(params.todos)) {
            events.push({
              type: 'plan',
              steps: params.todos.map((td) => ({
                title: String(td?.content || td?.title || ''),
                status: td?.status === 'completed' ? 'done' : String(td?.status || 'pending'),
              })),
            });
          }
          events.push({
            type: 'tool',
            stepIndex: blk.id || blk.name,
            name: blk.name || 'tool',
            params,
            summary: summarizeParams(params),
            filePath: extractFilePath(params),
            state: 'ACTIVE',
            duration: null,
            output: '',
            error: '',
          });
        }
      }
      return events;
    }

    // Tool result block inside user message
    if (obj.type === 'user' && Array.isArray(obj.message?.content)) {
      for (const blk of obj.message.content) {
        if (blk.type === 'tool_result' && blk.tool_use_id) {
          const text = typeof blk.content === 'string'
            ? blk.content
            : (Array.isArray(blk.content) ? blk.content.map((c) => c.text || '').join('\n') : JSON.stringify(blk.content || ''));
          events.push({
            type: 'tool',
            stepIndex: blk.tool_use_id,
            name: 'tool',
            params: {},
            summary: '',
            filePath: '',
            state: blk.is_error ? 'ERROR' : 'DONE',
            duration: null,
            output: blk.is_error ? '' : text.slice(0, 4000),
            error: blk.is_error ? text.slice(0, 4000) : '',
          });
        }
      }
      return events;
    }

    // Final result event
    if (obj.type === 'result') {
      events.push({
        type: 'result',
        text: typeof obj.result === 'string' ? obj.result : '',
        usage: obj.usage || null,
        duration: typeof obj.duration_ms === 'number' ? Number((obj.duration_ms / 1000).toFixed(1)) : null,
      });
    }
    return events;
  },

  async syncModels() {
    return { ok: true, models: this.defaultModels };
  },
};
