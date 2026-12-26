import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

export const DEFAULT_MODELS = [
  { id: 'gemini-4-carbon-medium', label: 'Gemini 4 Carbon (Medium)' },
  { id: 'gemini-4-carbon-high', label: 'Gemini 4 Carbon (High)' },
  { id: 'gemini-4-neon-high', label: 'Gemini 4 Neon (High)' },
  { id: 'gemini-4-neon-medium', label: 'Gemini 4 Neon (Medium)' },
  { id: 'gemini-4-neon-xhigh', label: 'Gemini 4 Neon (XHigh)' },
  { id: 'gemini-4-hydrogen-medium', label: 'Gemini 4 Hydrogen (Medium)' },
  { id: 'gemini-4-hydrogen-high', label: 'Gemini 4 Hydrogen (High)' },
  { id: 'gemini-pro-orchestrator-neon', label: 'Orchestrator (Neon)' },
  { id: 'gemini-pro-orchestrator', label: 'Orchestrator (Carbon)' },
  { id: 'claude-opus-5-5-high', label: 'Claude Opus 5.5 (High)' },
  { id: 'claude-sonnet-5-5-high', label: 'Claude Sonnet 5.5 (High)' },
  { id: 'claude-sonnet-5-5-medium', label: 'Claude Sonnet 5.5 (Medium)' },
];

export function buildCliEnv(config) {
  const binDir = config.cliBin.includes(path.sep) ? path.dirname(config.cliBin) : '';
  const pathParts = [
    binDir,
    ...(Array.isArray(config.extraPath) ? config.extraPath : []),
    process.env.PATH || '/usr/local/bin:/usr/bin:/bin',
  ].filter(Boolean);
  const env = {
    ...process.env,
    PATH: Array.from(new Set(pathParts.join(':').split(':').filter(Boolean))).join(':'),
  };
  if (config.proxyUrl) {
    env.HTTP_PROXY = config.proxyUrl;
    env.HTTPS_PROXY = config.proxyUrl;
    env.ALL_PROXY = config.proxyUrl;
    env.NO_PROXY = '127.0.0.1,localhost';
  }
  return env;
}

export function extractFilePath(params) {
  if (!params || typeof params !== 'object') return '';
  const cand = params.Path || params.AbsolutePath || params.TargetFile || params.FilePath || params.file_path || params.path || '';
  return (typeof cand === 'string' && cand.startsWith('/')) ? cand : '';
}

export function summarizeParams(params) {
  if (!params || typeof params !== 'object') return '';
  if (params.CommandLine) return String(params.CommandLine).slice(0, 140);
  if (params.command) return String(params.command).slice(0, 140);
  if (params.Path || params.file_path || params.path) return String(params.Path || params.file_path || params.path);
  if (params.AbsolutePath) return String(params.AbsolutePath);
  if (params.query || params.pattern) return String(params.query || params.pattern);
  if (params.url) return String(params.url).slice(0, 140);
  const firstVal = Object.values(params).find((v) => typeof v === 'string');
  return firstVal ? firstVal.slice(0, 120) : '';
}

export const agyAdapter = {
  id: 'agy',
  label: 'Antigravity CLI',
  defaultBin: 'agy',
  defaultModel: 'gemini-4-carbon-medium',
  defaultModels: DEFAULT_MODELS,

  buildEnv: buildCliEnv,

  buildArgs({ prompt, config, uploadsDir, modelId, conversationId }) {
    const args = [
      '-p', prompt,
      '--output-format', 'stream-json',
      '--dangerously-skip-permissions',
    ];
    const extraDirs = new Set([...(config.addDirs || []), uploadsDir]);
    for (const d of extraDirs) {
      if (d && fs.existsSync(d)) args.push('--add-dir', d);
    }
    if (modelId) args.push('--model', modelId);
    if (conversationId) args.push('--conversation', conversationId);
    return args;
  },

  parseEvent(obj) {
    const events = [];
    const convId = obj.conversation_id || obj.step_update?.conversation_id || obj.result?.conversation_id;
    if (convId) events.push({ type: 'session_id', id: String(convId) });

    if (obj.event === 'step_update' && obj.step_update) {
      const su = obj.step_update;
      const idx = su.step_index;
      if (su.step_type === 'agent_response') {
        if (su.usage && (su.usage.input_tokens || su.usage.cache_read_tokens)) {
          events.push({
            type: 'usage',
            inputTokens: su.usage.input_tokens || 0,
            cacheReadTokens: su.usage.cache_read_tokens || 0,
            outputTokens: su.usage.output_tokens || 0,
          });
        }
        if (typeof su.text_delta === 'string' && su.text_delta.length > 0) {
          events.push({ type: 'text_delta', stepIndex: idx, delta: su.text_delta });
        }
      } else if (su.step_type === 'tool') {
        const name = su.tool_name || su.tool_info?.name || 'tool';
        const params = su.tool_info?.parameters || {};
        if (name === 'update_steps' && Array.isArray(params.steps)) {
          events.push({
            type: 'plan',
            steps: params.steps.map((st) => ({ title: String(st?.title || ''), status: String(st?.status || 'pending') })),
          });
        }
        events.push({
          type: 'tool',
          stepIndex: idx,
          name,
          params,
          summary: params.toolSummary || summarizeParams(params),
          filePath: extractFilePath(params),
          state: su.tool_info?.error ? 'ERROR' : (su.state || 'ACTIVE'),
          duration: typeof su.duration_seconds === 'number' ? Number(su.duration_seconds.toFixed(2)) : null,
          output: su.tool_info?.output ? String(su.tool_info.output).slice(0, 512 * 1024) : '',
          error: su.tool_info?.error ? String(su.tool_info.error).slice(0, 512 * 1024) : '',
        });
      }
    } else if (obj.event === 'result' && obj.result) {
      events.push({
        type: 'result',
        text: typeof obj.result.response === 'string' ? obj.result.response : '',
        usage: obj.result.usage || null,
        duration: typeof obj.result.duration_seconds === 'number' ? Number(obj.result.duration_seconds.toFixed(1)) : null,
      });
    }
    return events;
  },

  syncModels(config) {
    return new Promise((resolve) => {
      const child = spawn(config.cliBin, ['models'], {
        cwd: config.workdir,
        env: buildCliEnv(config),
        stdio: ['ignore', 'pipe', 'pipe'],
        shell: process.platform === 'win32',
      });
      let out = ''; let err = '';
      const timer = setTimeout(() => { try { child.kill('SIGTERM'); } catch {} }, 18000);
      child.stdout.on('data', (d) => { out += d.toString('utf8'); });
      child.stderr.on('data', (d) => { err += d.toString('utf8'); });
      child.on('error', (e) => { clearTimeout(timer); resolve({ ok: false, error: `CLI spawn failed: ${e.message}` }); });
      child.on('close', () => {
        clearTimeout(timer);
        const lines = (out + '\n' + err).replace(/\r/g, '\n').split('\n');
        const parsed = []; const seen = new Set();
        for (const raw of lines) {
          const clean = raw.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '').trim();
          if (!clean || clean.includes('Fetching available models')) continue;
          const m = clean.match(/^([a-zA-Z0-9][a-zA-Z0-9._-]{2,79})\s+(.+)$/);
          if (m && !seen.has(m[1])) { seen.add(m[1]); parsed.push({ id: m[1], label: m[2].trim() }); }
        }
        resolve(parsed.length ? { ok: true, models: parsed } : { ok: false, error: 'Failed to parse model list from CLI' });
      });
    });
  },
};

export const buildCliArgs = agyAdapter.buildArgs;
export const syncCliModels = agyAdapter.syncModels;
