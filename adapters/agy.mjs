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

export function buildCliArgs({ prompt, config, uploadsDir, modelId, conversationId }) {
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
}

export function syncCliModels(config) {
  return new Promise((resolve) => {
    const child = spawn(config.cliBin, ['models'], {
      cwd: config.workdir,
      env: buildCliEnv(config),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { try { child.kill('SIGTERM'); } catch {} }, 18000);
    child.stdout.on('data', (d) => { out += d.toString('utf8'); });
    child.stderr.on('data', (d) => { err += d.toString('utf8'); });
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ ok: false, error: `CLI spawn failed: ${e.message}` });
    });
    child.on('close', () => {
      clearTimeout(timer);
      const lines = (out + '\n' + err).replace(/\r/g, '\n').split('\n');
      const parsed = [];
      const seen = new Set();
      for (const raw of lines) {
        const clean = raw.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '').trim();
        if (!clean || clean.includes('Fetching available models')) continue;
        const m = clean.match(/^([a-zA-Z0-9][a-zA-Z0-9._-]{2,79})\s+(.+)$/);
        if (m && !seen.has(m[1])) {
          seen.add(m[1]);
          parsed.push({ id: m[1], label: m[2].trim() });
        }
      }
      if (parsed.length > 0) resolve({ ok: true, models: parsed });
      else resolve({ ok: false, error: 'Failed to parse model list from CLI' });
    });
  });
}
