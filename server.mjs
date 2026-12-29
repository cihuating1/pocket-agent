import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { getAdapter, listAdapters } from './adapters/index.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function loadConfig() {
  const cfgPath = process.env.AGY_CONFIG_PATH || path.join(__dirname, 'config.local.json');
  let fileCfg = {};
  try {
    if (fs.existsSync(cfgPath)) {
      fileCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    }
  } catch (err) {
    console.error('[config load error]', err?.message || err);
  }
  const workdir = path.resolve(process.env.AGY_WORKDIR || fileCfg.workdir || process.cwd());
  const adapterId = String(process.env.AGY_ADAPTER || fileCfg.adapter || 'agy').toLowerCase().trim();
  const adapter = getAdapter(adapterId);
  return {
    port: Number(process.env.AGY_WEB_PORT || fileCfg.port || 3296),
    host: process.env.AGY_WEB_HOST || fileCfg.host || '127.0.0.1',
    appTitle: process.env.AGY_APP_TITLE || fileCfg.appTitle || 'PocketAgent',
    adapter: adapter.id,
    cliBin: process.env.AGY_BIN || fileCfg.cliBin || adapter.defaultBin,
    workdir,
    addDirs: Array.isArray(fileCfg.addDirs) ? fileCfg.addDirs.map((d) => path.resolve(d)) : [],
    proxyUrl: process.env.AGY_PROXY ?? fileCfg.proxyUrl ?? '',
    consoleToken: process.env.AGY_CONSOLE_TOKEN || fileCfg.consoleToken || '',
    trustMtlsHeader: process.env.AGY_TRUST_MTLS === '1' || fileCfg.trustMtlsHeader === true,
    brainDir: process.env.AGY_BRAIN_DIR || fileCfg.brainDir || path.join(process.env.HOME || '', '.gemini/antigravity-cli/brain'),
    cdpUrl: process.env.AGY_CDP_URL ?? fileCfg.cdpUrl ?? 'http://127.0.0.1:9222',
    go2rtcUrl: process.env.AGY_GO2RTC_URL ?? fileCfg.go2rtcUrl ?? '',
    iceServers: Array.isArray(fileCfg.iceServers) ? fileCfg.iceServers : [],
    adapterBins: (fileCfg.adapterBins && typeof fileCfg.adapterBins === 'object') ? fileCfg.adapterBins : {},
    acpCommand: process.env.AGY_ACP_COMMAND || fileCfg.acpCommand || '',
    acpArgs: process.env.AGY_ACP_ARGS
      ? process.env.AGY_ACP_ARGS.split(/\s+/).filter(Boolean)
      : (Array.isArray(fileCfg.acpArgs) ? fileCfg.acpArgs : []),
    acpAutoApprove: fileCfg.acpAutoApprove !== false,
    executionMode: String(process.env.AGY_EXECUTION_MODE || fileCfg.executionMode || 'acp').toLowerCase(),
    defaultPermissionMode: String(process.env.AGY_PERMISSION_MODE || fileCfg.permissionMode || 'auto').toLowerCase(),
    defaultModel: process.env.AGY_DEFAULT_MODEL || fileCfg.defaultModel || adapter.defaultModel,
    systemPromptPrefix: Array.isArray(fileCfg.systemPromptPrefix) && fileCfg.systemPromptPrefix.length
      ? fileCfg.systemPromptPrefix
      : ['You are replying in PocketAgent Web Workbench (Markdown, tables, code blocks, and live workbench panels are supported). Keep responses clear and concise.'],
    footerLinks: Array.isArray(fileCfg.footerLinks) ? fileCfg.footerLinks : [],
    fileRoots: Array.isArray(fileCfg.fileRoots) ? fileCfg.fileRoots : [{ id: 'workspace', label: 'Workspace', path: workdir }],
    slashCommands: Array.isArray(fileCfg.slashCommands) ? fileCfg.slashCommands : [],
    models: Array.isArray(fileCfg.models) && fileCfg.models.length ? fileCfg.models : null,
    modelContextLimits: (fileCfg.modelContextLimits && typeof fileCfg.modelContextLimits === 'object') ? fileCfg.modelContextLimits : {},
    helperLlm: (fileCfg.helperLlm && typeof fileCfg.helperLlm === 'object' && fileCfg.helperLlm.enabled && fileCfg.helperLlm.baseUrl && fileCfg.helperLlm.model)
      ? {
          enabled: true,
          baseUrl: String(fileCfg.helperLlm.baseUrl).replace(/\/+$/, ''),
          apiKey: String(fileCfg.helperLlm.apiKey || ''),
          model: String(fileCfg.helperLlm.model),
          disableThinking: fileCfg.helperLlm.disableThinking !== false,
          timeoutMs: Math.max(3000, Math.min(30000, Number(fileCfg.helperLlm.timeoutMs || 12000))),
        }
      : { enabled: false },
    extraPath: Array.isArray(fileCfg.extraPath) ? fileCfg.extraPath : [],
  };
}

const CONFIG = loadConfig();
const ACTIVE_ADAPTER = getAdapter(CONFIG.adapter);
const PORT = CONFIG.port;
const HOST = CONFIG.host;

const DATA_DIR = path.resolve(process.env.AGY_DATA_DIR || path.join(__dirname, 'data'));
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const TOOL_OUTPUTS_DIR = path.join(DATA_DIR, 'tool-outputs');
const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json');
const QUOTA_FILE = path.join(DATA_DIR, 'quota.json');
const MODELS_CACHE_FILE = path.join(DATA_DIR, 'models-cache.json');
const FETCH_QUOTA_PY = path.join(__dirname, 'scripts', 'fetch-quota.py');
const INDEX_HTML_PATH = path.join(__dirname, 'public', 'index.html');

const SERVER_BOOT_ID = crypto.randomBytes(4).toString('hex');
const MAX_UPLOAD_BYTES = 80 * 1024 * 1024;
const MAX_PREVIEW_BYTES = 256 * 1024;
const RUN_TIMEOUT_MS = 15 * 60 * 1000;
const MAX_QUEUE_LEN = 15;
const TOOL_PREVIEW_CHARS = 1600;
const MAX_TOOL_OUTPUT_CHARS = 512 * 1024;
const MAX_TOOL_OUTPUT_FILES = 300;
const MAX_RUN_EVENT_LOG = 600;

fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(TOOL_OUTPUTS_DIR, { recursive: true });

const MIME_MAP = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.log': 'text/plain; charset=utf-8',
  '.py': 'text/plain; charset=utf-8',
  '.sh': 'text/plain; charset=utf-8',
  '.yaml': 'text/plain; charset=utf-8',
  '.yml': 'text/plain; charset=utf-8',
  '.toml': 'text/plain; charset=utf-8',
  '.ini': 'text/plain; charset=utf-8',
  '.conf': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.zip': 'application/zip',
};

const TEXT_EXTS = new Set([
  '.txt', '.md', '.markdown', '.json', '.jsonl', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx',
  '.py', '.sh', '.bash', '.zsh', '.css', '.scss', '.html', '.htm', '.xml', '.svg',
  '.yaml', '.yml', '.toml', '.ini', '.conf', '.cfg', '.log', '.csv', '.sql', '.go', '.rs',
  '.java', '.c', '.cpp', '.h', '.hpp', '.dockerfile', '.gitignore', '.service', '.timer',
]);

let modelsCache = null;
let modelsSyncingPromise = null;
try {
  const cached = JSON.parse(fs.readFileSync(MODELS_CACHE_FILE, 'utf8'));
  if (cached && Array.isArray(cached.models) && cached.models.length) modelsCache = cached;
} catch {}

function getAvailableModels(adapterId = ACTIVE_ADAPTER.id) {
  const adp = getAdapter(adapterId);
  if (CONFIG.models && adp.id === ACTIVE_ADAPTER.id) return CONFIG.models;
  if (modelsCache?.byAdapter?.[adp.id]?.models?.length) return modelsCache.byAdapter[adp.id].models;
  if (modelsCache?.adapter === adp.id && modelsCache?.models?.length) return modelsCache.models;
  return adp.defaultModels;
}

function getBinForAdapter(adapterId) {
  const adp = getAdapter(adapterId);
  if (typeof adp.getCommand === 'function') return adp.getCommand(CONFIG);
  if (CONFIG.adapterBins?.[adp.id]) return CONFIG.adapterBins[adp.id];
  if (adp.id === CONFIG.adapter) return CONFIG.cliBin;
  return adp.defaultBin;
}

function runSyncModels(adapterId = ACTIVE_ADAPTER.id) {
  if (modelsSyncingPromise) return modelsSyncingPromise;
  const adp = getAdapter(adapterId);
  const runCfg = { ...CONFIG, cliBin: getBinForAdapter(adp.id) };
  modelsSyncingPromise = adp.syncModels(runCfg).then((res) => {
    modelsSyncingPromise = null;
    if (res.ok && res.models?.length) {
      const prevBy = modelsCache?.byAdapter || {};
      const now = Date.now();
      modelsCache = {
        adapter: adp.id,
        fetchedAt: now,
        models: res.models,
        byAdapter: { ...prevBy, [adp.id]: { fetchedAt: now, models: res.models } },
      };
      try {
        const tmp = `${MODELS_CACHE_FILE}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(modelsCache, null, 2));
        fs.renameSync(tmp, MODELS_CACHE_FILE);
      } catch {}
      return { ok: true, adapter: adp.id, models: res.models, fetchedAt: now };
    }
    return { ok: false, adapter: adp.id, error: res.error || 'Model sync failed', models: getAvailableModels(adp.id) };
  });
  return modelsSyncingPromise;
}

function getEffectiveFileRoots() {
  const roots = [{ id: 'uploads', label: 'Uploads', path: UPLOADS_DIR }];
  for (const r of CONFIG.fileRoots) {
    if (!r || !r.id || !r.path) continue;
    const resolved = path.resolve(CONFIG.workdir, r.path);
    if (fs.existsSync(resolved)) {
      roots.push({ id: String(r.id), label: String(r.label || r.id), path: resolved });
    }
  }
  return roots;
}

function loadStore() {
  try {
    const raw = JSON.parse(fs.readFileSync(SESSIONS_FILE, 'utf8'));
    if (raw && Array.isArray(raw.sessions)) {
      if (raw.permissionMode !== 'auto' && raw.permissionMode !== 'supervised') {
        raw.permissionMode = CONFIG.defaultPermissionMode === 'supervised' ? 'supervised' : 'auto';
      }
      return raw;
    }
  } catch {}
  return {
    defaultModel: CONFIG.defaultModel,
    permissionMode: CONFIG.defaultPermissionMode === 'supervised' ? 'supervised' : 'auto',
    sessions: [],
  };
}

let store = loadStore();
let saveTimer = null;
function saveStoreSoon() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => { saveTimer = null; saveStoreNow(); }, 250);
}
function saveStoreNow() {
  try {
    const tmp = `${SESSIONS_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(store, null, 2));
    fs.renameSync(tmp, SESSIONS_FILE);
  } catch (err) {
    console.error('[saveStore error]', err?.message || err);
  }
}

let activeRun = null;
let startingRun = false;
let messageQueue = [];
let quotaCache = null;
let quotaRefreshingPromise = null;
try { quotaCache = JSON.parse(fs.readFileSync(QUOTA_FILE, 'utf8')); } catch {}

function modelContextLimit(modelId) {
  const raw = String(modelId || '').trim();
  if (raw && CONFIG.modelContextLimits && Number(CONFIG.modelContextLimits[raw]) > 0) {
    return Number(CONFIG.modelContextLimits[raw]);
  }
  const m = raw.toLowerCase();
  if (m.startsWith('claude-')) return 200000;
  if (m.startsWith('gpt-')) return 131072;
  if (m.includes('1m')) return 1048576;
  return 524288;
}

const transcriptCtxCache = new Map();

function countTranscriptCheckpoints(tp, stat) {
  try {
    if (stat.size > 16 * 1024 * 1024) return 0;
    const raw = fs.readFileSync(tp, 'utf8');
    const matches = raw.match(/"type"\s*:\s*"CHECKPOINT"/g);
    return matches ? matches.length : 0;
  } catch {
    return 0;
  }
}

function buildContextUsage(inputTokens, cacheReadTokens, outputTokens, modelId, extra = {}) {
  const inp = Number(inputTokens || 0);
  const cache = Number(cacheReadTokens || 0);
  const out = Number(outputTokens || 0);
  const currentTokens = inp + cache + out;
  const maxTokens = modelContextLimit(modelId);
  const autoCompactions = Math.max(0, Number(extra.autoCompactions || 0));
  const manualCompactions = Math.max(0, Number(extra.manualCompactions || 0));
  return {
    inputTokens: inp,
    cacheReadTokens: cache,
    outputTokens: out,
    currentTokens,
    maxTokens,
    usedPercent: Number(((currentTokens / maxTokens) * 100).toFixed(1)),
    autoCompactions,
    manualCompactions,
    compactionCount: autoCompactions + manualCompactions,
    model: modelId || '',
    updatedAt: Date.now(),
  };
}

function readTranscriptContext(agyConversationId, fallbackModel, manualCompactions = 0) {
  if (!agyConversationId || !/^[a-zA-Z0-9_-]+$/.test(agyConversationId) || !CONFIG.brainDir) return null;
  const tp = path.join(CONFIG.brainDir, agyConversationId, '.system_generated', 'logs', 'transcript.jsonl');
  try {
    const stat = fs.statSync(tp);
    const cached = transcriptCtxCache.get(tp);
    if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
      if (!cached.usageRaw) return null;
      const u = cached.usageRaw;
      return buildContextUsage(u.input, u.cache, u.output, u.model || fallbackModel, { autoCompactions: cached.autoCompactions, manualCompactions });
    }
    const autoCompactions = countTranscriptCheckpoints(tp, stat);
    const readSize = Math.min(stat.size, 524288);
    const fd = fs.openSync(tp, 'r');
    const buf = Buffer.alloc(readSize);
    fs.readSync(fd, buf, 0, readSize, Math.max(0, stat.size - readSize));
    fs.closeSync(fd);
    const lines = buf.toString('utf8').split('\n');
    let usageRaw = null;
    for (let i = lines.length - 1; i >= 0; i--) {
      const ln = lines[i].trim();
      if (!ln || !ln.startsWith('{') || !ln.includes('"PLANNER_RESPONSE"')) continue;
      try {
        const obj = JSON.parse(ln);
        if (obj.type === 'PLANNER_RESPONSE' && (obj.input_tokens || obj.cache_read_tokens)) {
          usageRaw = { input: obj.input_tokens, cache: obj.cache_read_tokens, output: obj.output_tokens, model: obj.model || '' };
          break;
        }
      } catch {}
    }
    if (transcriptCtxCache.size > 120) transcriptCtxCache.clear();
    transcriptCtxCache.set(tp, { mtimeMs: stat.mtimeMs, size: stat.size, autoCompactions, usageRaw });
    if (usageRaw) {
      return buildContextUsage(usageRaw.input, usageRaw.cache, usageRaw.output, usageRaw.model || fallbackModel, { autoCompactions, manualCompactions });
    }
  } catch {}
  return null;
}

async function callHelperLlm(messages, maxTokens = 220, temperature = 0.4) {
  const cfg = CONFIG.helperLlm;
  if (!cfg?.enabled || !cfg.baseUrl || !cfg.model) return null;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), cfg.timeoutMs || 12000);
  try {
    const body = {
      model: cfg.model,
      messages,
      max_tokens: maxTokens,
      temperature,
      stream: false,
    };
    if (cfg.disableThinking) body.thinking = { type: 'disabled' };
    const headers = { 'Content-Type': 'application/json' };
    if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;
    const resp = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: ac.signal,
    });
    if (!resp.ok) return null;
    const data = await resp.json().catch(() => null);
    const content = data?.choices?.[0]?.message?.content;
    return typeof content === 'string' ? content.trim() : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function generateAutoTitle(session) {
  const msgs = (session?.messages || []).filter((m) => (m.role === 'user' || m.role === 'assistant') && (m.text || '').trim());
  if (!msgs.length) return null;
  const sample = msgs.slice(0, 4).map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${String(m.text || '').replace(/\s+/g, ' ').slice(0, 320)}`).join('\n');
  const raw = await callHelperLlm([
    {
      role: 'system',
      content: 'You are a concise conversation title generator. Summarize the conversation topic into a short title in the same language as the user (max 16 CJK chars or 6 English words). Output ONLY the plain title with no quotes, numbering, markdown, or trailing punctuation.',
    },
    { role: 'user', content: sample },
  ], 60, 0.25);
  if (!raw) return null;
  const cleaned = raw.split('\n')[0].replace(/^["'“”‘’「」《》\-\d.\s]+/, '').replace(/["'“”‘’「」《》。.!！?？]+$/, '').trim().slice(0, 36);
  return cleaned || null;
}

async function generateQuickSuggestions(session) {
  const msgs = (session?.messages || []).filter((m) => (m.role === 'user' || m.role === 'assistant') && (m.text || '').trim());
  if (!msgs.length) return [];
  // Strictly read only the latest turn (latest assistant reply + its preceding user message) to avoid topic bleed
  let lastAsstIdx = -1;
  for (let i = msgs.length - 1; i >= 0; i--) {
    if (msgs[i].role === 'assistant') { lastAsstIdx = i; break; }
  }
  if (lastAsstIdx < 0) return [];
  const latestPair = [];
  if (lastAsstIdx > 0 && msgs[lastAsstIdx - 1].role === 'user') {
    latestPair.push(msgs[lastAsstIdx - 1]);
  }
  latestPair.push(msgs[lastAsstIdx]);
  const tail = latestPair.map((m) => {
    const isAsst = m.role === 'assistant';
    const role = isAsst ? 'Latest Assistant Reply' : 'Current User Message';
    // Preserve newlines & list structure so lightweight models don't conflate separate items
    const rawTxt = String(m.text || '')
      .replace(/\r\n/g, '\n')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    const limit = isAsst ? 2600 : 500;
    const snippet = rawTxt.length > limit
      ? (isAsst
        ? `${rawTxt.slice(0, Math.floor(limit * 0.35))}\n…(omitted)…\n${rawTxt.slice(-Math.floor(limit * 0.65))}`
        : rawTxt.slice(-limit))
      : rawTxt;
    return `[${role}]\n${snippet}`;
  }).join('\n\n');
  const raw = await callHelperLlm([
    {
      role: 'system',
      content: [
        'Write 3 first-person replies that the user would naturally type into the chat input box next, based strictly on the single latest turn.',
        'Each item MUST have two fields:',
        '- label: short natural phrase on the pill (6-14 CJK chars or 3-6 English words, clean on mobile).',
        '- prompt: natural, direct message sent when clicked (10-55 CJK chars or 6-24 English words — concise, never padded like a stiff ticket).',
        'Rules:',
        '1. Anchor strictly to options, recommendations, or open questions in [Latest Assistant Reply]. Never invent unmentioned topics.',
        '2. Speak naturally in first person; NEVER output filler ("OK thanks", "Got it") or ask to redo verified completed work.',
        '3. Never mix commands across unrelated tasks: if combining multiple tasks, do not attach task A\'s test command to task B. State intent clearly without forcing commands.',
        '4. Diversify the 3 buttons: (1) decisive go-ahead for recommended items; (2) do only the single top item or pick option A/B; (3) ask a sharp follow-up about risk, cost, or alternative.',
        '5. Match the user\'s language. Return ONLY a JSON array: [{"label":"...","prompt":"..."},{"label":"...","prompt":"..."},{"label":"...","prompt":"..."}]',
      ].join('\n'),
    },
    { role: 'user', content: tail },
  ], 380, 0.22);
  if (!raw) return [];
  try {
    const start = raw.indexOf('[');
    const end = raw.lastIndexOf(']');
    if (start < 0 || end <= start) return [];
    const arr = JSON.parse(raw.slice(start, end + 1));
    if (!Array.isArray(arr)) return [];
    const out = [];
    for (const item of arr) {
      if (typeof item === 'string') {
        const s = item.replace(/\s+/g, ' ').trim();
        if (s.length >= 2) out.push({ label: s.slice(0, 28), prompt: s.slice(0, 150) });
      } else if (item && typeof item === 'object') {
        const label = String(item.label || '').replace(/\s+/g, ' ').trim().slice(0, 36);
        const prompt = String(item.prompt || item.text || '').replace(/\s+/g, ' ').trim().slice(0, 260);
        if (label.length >= 4 && prompt.length >= 8) out.push({ label, prompt });
      }
      if (out.length >= 3) break;
    }
    return out;
  } catch {
    return [];
  }
}

function refreshQuota() {
  if (quotaRefreshingPromise) return quotaRefreshingPromise;
  if (!fs.existsSync(FETCH_QUOTA_PY)) return Promise.resolve({ ok: false, error: 'Quota helper not installed' });
  quotaRefreshingPromise = new Promise((resolve) => {
    const child = spawn('python3', [FETCH_QUOTA_PY], {
      cwd: CONFIG.workdir,
      env: { ...ACTIVE_ADAPTER.buildEnv(CONFIG), AGY_BIN: CONFIG.cliBin, AGY_WORKDIR: CONFIG.workdir, AGY_PROXY: CONFIG.proxyUrl },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = ''; let err = '';
    const timer = setTimeout(() => { try { child.kill('SIGTERM'); } catch {} }, 22000);
    child.stdout.on('data', (d) => { out += d.toString('utf8'); });
    child.stderr.on('data', (d) => { err += d.toString('utf8'); });
    child.on('error', (e) => { clearTimeout(timer); quotaRefreshingPromise = null; resolve({ ok: false, error: e.message }); });
    child.on('close', () => {
      clearTimeout(timer);
      quotaRefreshingPromise = null;
      try {
        const parsed = JSON.parse(out.trim());
        if (parsed && parsed.ok) {
          quotaCache = parsed;
          try {
            const tmp = `${QUOTA_FILE}.tmp`;
            fs.writeFileSync(tmp, JSON.stringify(parsed, null, 2));
            fs.renameSync(tmp, QUOTA_FILE);
          } catch {}
          resolve(parsed);
          return;
        }
        resolve({ ok: false, error: parsed?.error || err.trim() || 'Failed to fetch quota', cached: quotaCache });
      } catch {
        resolve({ ok: false, error: err.trim() || 'Invalid quota output', cached: quotaCache });
      }
    });
  });
  return quotaRefreshingPromise;
}

function safeDecodeURIComponent(raw, fallback = '') {
  try { return decodeURIComponent(String(raw ?? '')); } catch { return fallback || String(raw ?? ''); }
}

function safeTokenEqual(a, b) {
  const ba = Buffer.from(String(a || ''), 'utf8');
  const bb = Buffer.from(String(b || ''), 'utf8');
  if (ba.length === 0 || ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function parseCookieValue(cookieHeader, key) {
  for (const part of String(cookieHeader || '').split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() === key) return safeDecodeURIComponent(part.slice(eq + 1).trim());
  }
  return '';
}

function checkAuth(req, urlObj) {
  if (CONFIG.trustMtlsHeader && req.headers['x-agy-mtls'] === 'verified') return true;
  if (!CONFIG.consoleToken) return false;
  const hdrTok = req.headers['x-console-token'] || urlObj.searchParams.get('token') || '';
  if (hdrTok && safeTokenEqual(hdrTok, CONFIG.consoleToken)) return true;
  const cookieTok = parseCookieValue(req.headers.cookie, 'agy_token');
  if (cookieTok && safeTokenEqual(cookieTok, CONFIG.consoleToken)) return true;
  return false;
}

let indexHtmlCache = { mtimeMs: 0, raw: null, gzip: null };
function getIndexHtmlBuffers() {
  const st = fs.statSync(INDEX_HTML_PATH);
  if (!indexHtmlCache.raw || indexHtmlCache.mtimeMs !== st.mtimeMs) {
    const raw = fs.readFileSync(INDEX_HTML_PATH);
    indexHtmlCache = { mtimeMs: st.mtimeMs, raw, gzip: zlib.gzipSync(raw, { level: 5 }) };
  }
  return indexHtmlCache;
}

function sendJson(res, status, obj) {
  const raw = Buffer.from(JSON.stringify(obj), 'utf8');
  if (res._acceptGzip && raw.length >= 1024) {
    const gz = zlib.gzipSync(raw, { level: 4 });
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Encoding': 'gzip', 'Vary': 'Accept-Encoding', 'Cache-Control': 'no-store' });
    res.end(gz);
    return;
  }
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(raw);
}

function readJsonBody(req, maxBytes = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []; let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) { req.destroy(); reject(new Error('Request body too large')); return; }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try { const raw = Buffer.concat(chunks).toString('utf8'); resolve(raw ? JSON.parse(raw) : {}); }
      catch { reject(new Error('Invalid JSON payload')); }
    });
    req.on('error', reject);
  });
}

function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1048576).toFixed(2)} MB`;
}

function sanitizeFilename(name) {
  const base = path.basename(String(name || 'file')).replace(/[\x00-\x1f/\\:*?"<>|]/g, '_').trim();
  return base || 'upload.bin';
}

function validateModelId(raw, fallback = CONFIG.defaultModel) {
  const s = String(raw || '').trim();
  return /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/.test(s) ? s : fallback;
}

function validateConversationId(raw) {
  const s = String(raw || '').trim();
  return /^[a-zA-Z0-9_-]{1,128}$/.test(s) ? s : '';
}

function sanitizeAttachments(rawList, uploadsRoot = UPLOADS_DIR) {
  if (!Array.isArray(rawList)) return [];
  let realRoot;
  try { realRoot = fs.realpathSync(uploadsRoot); } catch { realRoot = path.resolve(uploadsRoot); }
  const out = [];
  for (const att of rawList.slice(0, 20)) {
    if (!att || typeof att !== 'object') continue;
    const rawAbs = String(att.absPath || '');
    if (!rawAbs) continue;
    const resolved = path.resolve(rawAbs);
    if (!resolved.startsWith(realRoot + path.sep) && !resolved.startsWith(path.resolve(uploadsRoot) + path.sep)) continue;
    out.push({
      id: String(att.id || ''),
      name: sanitizeFilename(att.name || path.basename(resolved)),
      size: Number(att.size || 0),
      mime: String(att.mime || 'application/octet-stream'),
      isImage: Boolean(att.isImage),
      url: String(att.url || ''),
      absPath: resolved,
    });
  }
  return out;
}

function dirTotalBytes(dirPath) {
  try {
    return fs.readdirSync(dirPath).reduce((sum, fn) => {
      try { return sum + fs.statSync(path.join(dirPath, fn)).size; } catch { return sum; }
    }, 0);
  } catch { return 0; }
}

function stopRunSafely(runRef) {
  if (!runRef) return false;
  runRef.stoppedByUser = true;
  if (typeof runRef.cancel === 'function') {
    try { runRef.cancel(); } catch {}
    return true;
  }
  try { runRef.acpDriver?.cancel(); } catch {}
  const targetChild = runRef.child;
  try {
    targetChild?.kill('SIGTERM');
    setTimeout(() => {
      try { if (targetChild && !targetChild.killed && targetChild.exitCode === null) targetChild.kill('SIGKILL'); } catch {}
    }, 2000).unref?.();
  } catch {}
  return true;
}

function isImageMimeOrExt(mime, filename) {
  if (String(mime || '').startsWith('image/')) return true;
  return ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp'].includes(path.extname(filename).toLowerCase());
}

// ============================================================
// File Workbench Security Guards
// ============================================================
const SECRET_SEGMENT_PATTERNS = [
  /^\.env(\..+)?$/i, /\.pem$/i, /\.key$/i, /\.p12$/i, /\.pfx$/i,
  /^id_(rsa|ed25519|ecdsa)/i, /^authorized_keys$/i, /^\.ssh$/i, /^\.gnupg$/i,
  /^config\.local\.json$/i, /(secret|creds|password|token)\.?(json|txt|env|yaml|yml)?$/i,
];

function isSensitivePath(filePath) {
  for (const seg of String(filePath || '').split(path.sep).filter(Boolean)) {
    if (SECRET_SEGMENT_PATTERNS.some((re) => re.test(seg))) return true;
  }
  return false;
}

function getAllowedRealRoots() {
  const out = [];
  for (const r of getEffectiveFileRoots()) {
    try { out.push({ ...r, realPath: fs.realpathSync(r.path) }); } catch {}
  }
  if (CONFIG.brainDir && fs.existsSync(CONFIG.brainDir)) {
    try { out.push({ id: '__brain', label: 'Brain Artifacts', path: CONFIG.brainDir, realPath: fs.realpathSync(CONFIG.brainDir) }); } catch {}
  }
  return out;
}

function resolveAllowedFile(queryRoot, querySub, queryAbs) {
  const roots = getAllowedRealRoots();
  let targetPath = '';
  if (queryAbs) {
    targetPath = path.resolve(String(queryAbs));
  } else if (queryRoot) {
    const found = roots.find((r) => r.id === queryRoot);
    if (!found) return { error: 'Unknown file root', status: 404 };
    targetPath = path.resolve(found.realPath, String(querySub || '').replace(/^\/+/, ''));
  } else {
    return { error: 'Missing path parameter', status: 400 };
  }
  let realTarget;
  try { realTarget = fs.realpathSync(targetPath); } catch { return { error: 'File or directory not found', status: 404 }; }
  const matchedRoot = roots.find((r) => realTarget === r.realPath || realTarget.startsWith(r.realPath + path.sep));
  if (!matchedRoot) return { error: 'Access denied outside allowed roots', status: 403 };
  if (isSensitivePath(realTarget)) return { error: 'Sensitive credential file blocked', status: 403 };
  if (matchedRoot.id === '__brain' && realTarget.includes(`${path.sep}.system_generated`)) return { error: 'Internal system logs restricted', status: 403 };
  return { realPath: realTarget, root: matchedRoot };
}

function collectSessionFiles(session) {
  const attachments = [];
  const touchedMap = new Map();
  const artifacts = [];
  for (const m of session.messages || []) {
    for (const a of m.attachments || []) {
      attachments.push({ name: a.name, size: a.size || 0, isImage: Boolean(a.isImage), url: a.url || '', absPath: a.absPath || '', createdAt: m.createdAt || 0 });
    }
    for (const fp of m.touchedFiles || []) {
      if (!fp || typeof fp !== 'string') continue;
      const resolved = resolveAllowedFile('', '', fp);
      if (!resolved.error) {
        try {
          const st = fs.statSync(resolved.realPath);
          if (st.isFile()) {
            touchedMap.set(resolved.realPath, { name: path.basename(resolved.realPath), absPath: resolved.realPath, size: st.size, mtime: st.mtimeMs, isImage: isImageMimeOrExt('', resolved.realPath) });
          }
        } catch {}
      }
    }
  }
  if (session.agyConversationId && CONFIG.brainDir) {
    const convDir = path.join(CONFIG.brainDir, session.agyConversationId);
    if (fs.existsSync(convDir)) {
      const scanDir = (dir, depth = 0) => {
        if (depth > 2) return;
        let entries = [];
        try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
        for (const ent of entries) {
          if (ent.name.startsWith('.')) continue;
          const full = path.join(dir, ent.name);
          if (isSensitivePath(full)) continue;
          if (ent.isDirectory()) scanDir(full, depth + 1);
          else if (ent.isFile()) {
            try {
              const st = fs.statSync(full);
              artifacts.push({ name: path.relative(convDir, full), absPath: full, size: st.size, mtime: st.mtimeMs, isImage: isImageMimeOrExt('', full) });
            } catch {}
          }
        }
      };
      scanDir(convDir);
    }
  }
  return {
    attachments: attachments.reverse(),
    touchedFiles: Array.from(touchedMap.values()).sort((a, b) => b.mtime - a.mtime),
    artifacts: artifacts.sort((a, b) => b.mtime - a.mtime),
  };
}

// ============================================================
// Chrome CDP Live Browser Helpers (Node >=22 native WebSocket)
// ============================================================
async function cdpFetchJson(endpointPath, method = 'GET') {
  if (!CONFIG.cdpUrl) throw new Error('Chrome CDP URL not configured');
  const resp = await fetch(CONFIG.cdpUrl.replace(/\/+$/, '') + endpointPath, { method, signal: AbortSignal.timeout(4000) });
  if (!resp.ok) throw new Error(`CDP HTTP ${resp.status}`);
  const text = await resp.text();
  try { return JSON.parse(text); } catch { return { raw: text }; }
}

async function listBrowserPages() {
  const all = await cdpFetchJson('/json/list');
  if (!Array.isArray(all)) return [];
  return all
    .filter((t) => t.type === 'page' && !String(t.url || '').startsWith('devtools://'))
    .map((t) => ({ id: t.id, title: t.title || t.url || 'Untitled', url: t.url || 'about:blank', wsUrl: t.webSocketDebuggerUrl || '' }));
}

function cdpRunBatch(wsUrl, commands, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    if (!wsUrl) { reject(new Error('Target tab has no debugger WebSocket')); return; }
    const ws = new WebSocket(wsUrl);
    let settled = false; let curIdx = 0; const results = [];
    const finish = (err, val) => {
      if (settled) return; settled = true; clearTimeout(timer);
      try { ws.close(); } catch {}
      if (err) reject(err); else resolve(val);
    };
    const timer = setTimeout(() => finish(new Error('Chrome CDP timeout')), timeoutMs);
    const runNext = () => {
      if (curIdx >= commands.length) { finish(null, results); return; }
      const cmd = commands[curIdx];
      if (cmd.waitMs) { curIdx++; setTimeout(runNext, cmd.waitMs); return; }
      try { ws.send(JSON.stringify({ id: curIdx + 1, method: cmd.method, params: cmd.params || {} })); }
      catch (e) { finish(e); }
    };
    ws.addEventListener('open', runNext);
    ws.addEventListener('error', () => finish(new Error('Chrome CDP WebSocket connection failed')));
    ws.addEventListener('close', () => { if (!settled) finish(new Error('Chrome CDP closed early')); });
    ws.addEventListener('message', (ev) => {
      let msg; try { msg = JSON.parse(String(ev.data)); } catch { return; }
      if (msg.id !== curIdx + 1) return;
      if (msg.error) { finish(new Error(msg.error.message || 'CDP command failed')); return; }
      results.push(msg.result || {}); curIdx++; runNext();
    });
  });
}

async function resolveBrowserTarget(targetId) {
  const pages = await listBrowserPages();
  if (!pages.length) throw new Error('No open browser pages');
  const hit = targetId && pages.find((p) => p.id === targetId);
  return { target: hit || pages.find((p) => p.url && p.url !== 'about:blank') || pages[0], pages };
}

async function capturePageState(target, quality = 72) {
  const metaExpr = `JSON.stringify({ title: document.title || '', url: location.href || '', width: window.innerWidth || 1440, height: window.innerHeight || 900, scrollY: Math.round(window.scrollY || 0), scrollHeight: Math.round(document.documentElement?.scrollHeight || 900) })`;
  const res = await cdpRunBatch(target.wsUrl, [
    { method: 'Page.enable' },
    { method: 'Runtime.evaluate', params: { expression: metaExpr, returnByValue: true } },
    { method: 'Page.captureScreenshot', params: { format: 'jpeg', quality: Math.max(30, Math.min(92, Number(quality) || 72)) } },
  ], 12000);
  let meta = { title: target.title, url: target.url, width: 1440, height: 900, scrollY: 0, scrollHeight: 900 };
  try { const raw = res[1]?.result?.value; if (raw) meta = { ...meta, ...JSON.parse(raw) }; } catch {}
  return { targetId: target.id, imageBase64: res[2]?.data || '', mime: 'image/jpeg', meta };
}

const liveTakeovers = new Map();
const KEY_CODE_MAP = {
  Backspace: 8, Tab: 9, Enter: 13, Shift: 16, Control: 17, Alt: 18, Escape: 27,
  ' ': 32, PageUp: 33, PageDown: 34, End: 35, Home: 36,
  ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Delete: 46,
};

function buildInputCdpCommands(body) {
  const type = String(body.type || '');
  const x = Math.max(0, Math.round(Number(body.x || 0)));
  const y = Math.max(0, Math.round(Number(body.y || 0)));
  const button = ['left', 'middle', 'right'].includes(body.button) ? body.button : 'left';
  const buttons = Number(body.buttons || 0);
  const modifiers = Number(body.modifiers || 0);
  if (type === 'mousemove') return [{ method: 'Input.dispatchMouseEvent', params: { type: 'mouseMoved', x, y, buttons, modifiers } }];
  if (type === 'mousedown') return [{ method: 'Input.dispatchMouseEvent', params: { type: 'mouseMoved', x, y, buttons, modifiers } }, { method: 'Input.dispatchMouseEvent', params: { type: 'mousePressed', x, y, button, clickCount: Number(body.clickCount || 1), buttons: buttons || 1, modifiers } }];
  if (type === 'mouseup') return [{ method: 'Input.dispatchMouseEvent', params: { type: 'mouseReleased', x, y, button, clickCount: Number(body.clickCount || 1), buttons: 0, modifiers } }];
  if (type === 'click') {
    const cc = Number(body.clickCount || 1);
    return [{ method: 'Input.dispatchMouseEvent', params: { type: 'mouseMoved', x, y, modifiers } }, { method: 'Input.dispatchMouseEvent', params: { type: 'mousePressed', x, y, button, clickCount: cc, buttons: 1, modifiers } }, { method: 'Input.dispatchMouseEvent', params: { type: 'mouseReleased', x, y, button, clickCount: cc, buttons: 0, modifiers } }];
  }
  if (type === 'wheel') return [{ method: 'Input.dispatchMouseEvent', params: { type: 'mouseWheel', x: x || 720, y: y || 450, deltaX: Math.round(Number(body.deltaX || 0)), deltaY: Math.round(Number(body.deltaY || 0)), modifiers } }];
  if (type === 'text') {
    const cmds = [];
    if (body.text) cmds.push({ method: 'Input.insertText', params: { text: String(body.text) } });
    if (body.pressEnter) cmds.push({ method: 'Input.dispatchKeyEvent', params: { type: 'rawKeyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 } }, { method: 'Input.dispatchKeyEvent', params: { type: 'char', text: '\r', unmodifiedText: '\r', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 } }, { method: 'Input.dispatchKeyEvent', params: { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 } });
    return cmds;
  }
  if (type === 'keydown' || type === 'keyup') {
    const key = String(body.key || '');
    const code = String(body.code || '');
    let effMods = modifiers;
    if ((effMods & 4) && ['a', 'c', 'x', 'z', 'y', 'v'].includes(key.toLowerCase())) effMods = (effMods & ~4) | 2;
    let vk = Number(body.keyCode || 0) || KEY_CODE_MAP[key] || 0;
    if (!vk && key.length === 1) vk = key.toUpperCase().charCodeAt(0);
    if (type === 'keydown') {
      if (key.length === 1 && !(effMods & 2) && !(effMods & 4) && !(effMods & 1)) return [{ method: 'Input.insertText', params: { text: key } }];
      const cmds = [{ method: 'Input.dispatchKeyEvent', params: { type: 'rawKeyDown', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers: effMods } }];
      if (key === 'Enter') cmds.push({ method: 'Input.dispatchKeyEvent', params: { type: 'char', text: '\r', unmodifiedText: '\r', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, modifiers: effMods } });
      return cmds;
    }
    return [{ method: 'Input.dispatchKeyEvent', params: { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers: effMods } }];
  }
  return [];
}

// ============================================================
// Tool Output Offload + Hidden Git Checkpoints
// ============================================================
let toolCleanupCounter = 0;

function offloadToolOutput(rawText, existingKey = '') {
  const full = String(rawText || '');
  if (full.length <= TOOL_PREVIEW_CHARS) {
    return { outputPreview: full, outputKey: '', outputFullChars: full.length, outputTruncated: false };
  }
  const key = existingKey || ('to_' + Date.now().toString(36) + '_' + crypto.randomBytes(4).toString('hex'));
  const clipped = full.length > MAX_TOOL_OUTPUT_CHARS
    ? full.slice(0, MAX_TOOL_OUTPUT_CHARS) + `\n\n... [Output exceeded 512KB and was truncated; original length: ${full.length} chars]`
    : full;
  try {
    const dest = path.join(TOOL_OUTPUTS_DIR, `${key}.txt`);
    fs.writeFile(dest, clipped, 'utf8', () => {});
    if (++toolCleanupCounter % 25 === 0) pruneToolOutputsAsync();
  } catch {}
  return {
    outputPreview: full.slice(0, TOOL_PREVIEW_CHARS),
    outputKey: key,
    outputFullChars: full.length,
    outputTruncated: true,
  };
}

function pruneToolOutputsAsync() {
  fs.readdir(TOOL_OUTPUTS_DIR, (err, names) => {
    if (err || !names || names.length <= MAX_TOOL_OUTPUT_FILES) return;
    const withStat = [];
    for (const n of names) {
      if (!n.endsWith('.txt')) continue;
      const fp = path.join(TOOL_OUTPUTS_DIR, n);
      try { withStat.push({ fp, mtime: fs.statSync(fp).mtimeMs }); } catch {}
    }
    withStat.sort((a, b) => b.mtime - a.mtime);
    for (const item of withStat.slice(MAX_TOOL_OUTPUT_FILES)) {
      fs.unlink(item.fp, () => {});
    }
  });
}

function gitRun(repoRoot, args, { envExtra = null, timeout = 8000, maxBuffer = 4 * 1024 * 1024 } = {}) {
  return execFileSync('git', ['-C', repoRoot, ...args], {
    encoding: 'utf8',
    timeout,
    maxBuffer,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: envExtra ? { ...process.env, ...envExtra } : process.env,
  });
}

function detectGitRoot(dir) {
  if (!dir || !fs.existsSync(dir)) return '';
  try {
    return gitRun(dir, ['rev-parse', '--show-toplevel'], { timeout: 1500 }).trim();
  } catch {
    return '';
  }
}

function captureHiddenGitRef(repoRoot, refName, commitMsg) {
  if (!repoRoot) return '';
  const tmpIdx = path.join(os.tmpdir(), `pa_ck_${process.pid}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`);
  try {
    const gitDirRaw = gitRun(repoRoot, ['rev-parse', '--git-dir'], { timeout: 1500 }).trim();
    const gitDir = path.isAbsolute(gitDirRaw) ? gitDirRaw : path.resolve(repoRoot, gitDirRaw);
    const origIdx = path.join(gitDir, 'index');
    if (fs.existsSync(origIdx)) fs.copyFileSync(origIdx, tmpIdx);
    const envExtra = { GIT_INDEX_FILE: tmpIdx };
    gitRun(repoRoot, ['add', '-A'], { envExtra, timeout: 6000 });
    const treeHash = gitRun(repoRoot, ['write-tree'], { envExtra, timeout: 4000 }).trim();
    let headHash = '';
    try { headHash = gitRun(repoRoot, ['rev-parse', '--verify', 'HEAD'], { timeout: 1500 }).trim(); } catch {}
    const commitArgs = ['commit-tree', treeHash, '-m', commitMsg];
    if (headHash) commitArgs.splice(2, 0, '-p', headHash);
    const commitHash = gitRun(repoRoot, commitArgs, {
      envExtra: {
        GIT_AUTHOR_NAME: 'PocketAgent Checkpoint',
        GIT_AUTHOR_EMAIL: 'checkpoint@local',
        GIT_COMMITTER_NAME: 'PocketAgent Checkpoint',
        GIT_COMMITTER_EMAIL: 'checkpoint@local',
      },
      timeout: 3000,
    }).trim();
    gitRun(repoRoot, ['update-ref', refName, commitHash], { timeout: 2000 });
    return commitHash;
  } catch {
    return '';
  } finally {
    try { if (fs.existsSync(tmpIdx)) fs.unlinkSync(tmpIdx); } catch {}
  }
}

function deleteHiddenGitRef(repoRoot, refName) {
  try { gitRun(repoRoot, ['update-ref', '-d', refName], { timeout: 2000 }); } catch {}
}

function summarizeHiddenCheckpoint(repoRoot, runId, preRef, postRef) {
  try {
    const numstat = gitRun(repoRoot, ['diff', '--numstat', preRef, postRef], { timeout: 4000 }).trim();
    if (!numstat) return null;
    let insertions = 0;
    let deletions = 0;
    const files = [];
    for (const line of numstat.split('\n')) {
      const parts = line.split('\t');
      if (parts.length < 3) continue;
      const ins = parts[0] === '-' ? 0 : Number(parts[0]) || 0;
      const del = parts[1] === '-' ? 0 : Number(parts[1]) || 0;
      insertions += ins;
      deletions += del;
      files.push({ path: parts.slice(2).join('\t'), ins, del });
    }
    if (!files.length) return null;
    return {
      runId,
      repoRoot,
      preRef,
      postRef,
      filesChanged: files.length,
      insertions,
      deletions,
      files: files.slice(0, 40),
      createdAt: Date.now(),
    };
  } catch {
    return null;
  }
}

function findCheckpointByRunId(runId) {
  if (!runId) return null;
  for (const s of store.sessions) {
    for (const m of (s.messages || [])) {
      if (m.checkpoint && m.checkpoint.runId === runId) {
        return { session: s, message: m, checkpoint: m.checkpoint };
      }
    }
  }
  return null;
}

// ============================================================
// SSE Streaming & Agent Execution + Queue
// ============================================================
function broadcastEvent(run, eventObj) {
  if (!run) return;
  run.seq = (run.seq || 0) + 1;
  const seq = run.seq;
  const eventId = `${SERVER_BOOT_ID}:${run.runId}:${seq}`;
  if (Array.isArray(run.eventLog)) {
    run.eventLog.push({ seq, eventId, eventObj });
    if (run.eventLog.length > MAX_RUN_EVENT_LOG) {
      run.eventLog.splice(0, run.eventLog.length - MAX_RUN_EVENT_LOG);
    }
  }
  const payload = `id: ${eventId}\ndata: ${JSON.stringify(eventObj)}\n\n`;
  for (const client of run.clients) {
    try { client.write(payload); } catch { run.clients.delete(client); }
  }
}

function getQueueSummary() {
  return messageQueue.map((q) => {
    const sess = store.sessions.find((s) => s.id === q.sessionId);
    return { id: q.id, sessionId: q.sessionId, sessionTitle: sess?.title || 'Chat', model: q.model, text: q.text, attachments: q.attachments || [], attachmentCount: (q.attachments || []).length, createdAt: q.createdAt };
  });
}

function buildPrompt(userText, attachments) {
  const lines = [...CONFIG.systemPromptPrefix];
  if (Array.isArray(attachments) && attachments.length > 0) {
    lines.push('', '[Attached Files]');
    for (const att of attachments) {
      lines.push(`- [${att.isImage ? 'Image' : 'File'}] ${att.name} (${formatBytes(att.size || 0)}) -> ${att.absPath}`);
    }
  }
  lines.push('', userText || 'Please inspect the attached files.');
  return lines.join('\n');
}

function summarizeToolParam(toolName, params) {
  if (!params || typeof params !== 'object') return '';
  if (params.CommandLine) return String(params.CommandLine).slice(0, 140);
  if (params.command) return String(params.command).slice(0, 140);
  if (params.Path) return String(params.Path);
  if (params.AbsolutePath) return String(params.AbsolutePath);
  if (params.path) return String(params.path);
  if (params.query) return String(params.query);
  if (params.url) return String(params.url).slice(0, 140);
  const firstVal = Object.values(params).find((v) => typeof v === 'string');
  return firstVal ? firstVal.slice(0, 120) : '';
}

function extractTouchedFile(params) {
  if (!params || typeof params !== 'object') return '';
  const cand = params.Path || params.AbsolutePath || params.TargetFile || params.FilePath || params.file_path || params.path || '';
  return (typeof cand === 'string' && cand.startsWith('/')) ? cand : '';
}

function classifyToolCategory(toolName, params) {
  const n = String(toolName || '').toLowerCase();
  const s = JSON.stringify(params || {}).toLowerCase();
  if (n.includes('chrome') || n.includes('browser') || n.includes('navigate_page') || n.includes('take_screenshot') || s.includes('chrome-devtools')) return 'browser';
  if (n.includes('file') || n.includes('edit') || n.includes('write') || n.includes('read') || extractTouchedFile(params)) return 'file';
  return 'exec';
}

// ============================================================
// Persistent ACP Engine & Interactive Permission Broker
// ============================================================
const READ_ONLY_TOOLS = new Set([
  'read_file', 'view_file', 'view_file_outline', 'view_code_item',
  'list_dir', 'find_by_name', 'grep_search', 'search_web',
  'update_focus', 'update_steps', 'list_resources', 'read_resource',
  'list_plugin_accounts', 'search_marketplace',
]);

const sessionAllowAll = new Set();
const pendingPermissions = new Map();

function getPublicPendingPermissions() {
  return [...pendingPermissions.values()].map((p) => ({
    requestId: p.requestId,
    sessionId: p.sessionId,
    runId: p.runId,
    msgId: p.msgId,
    isQuestion: p.isQuestion,
    toolName: p.toolName,
    kind: p.kind,
    title: p.title,
    summary: p.summary,
    argsPreview: p.argsPreview,
    options: p.options,
    createdAt: p.createdAt,
  }));
}

function isReadOnlyToolCall(toolCall) {
  const kind = String(toolCall?.kind || '').toLowerCase();
  if (kind === 'read' || kind === 'search' || kind === 'think') return true;
  const name = String(toolCall?.name || '').trim().toLowerCase();
  return READ_ONLY_TOOLS.has(name);
}

function parseToolArgsObject(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : { input: raw };
    } catch {
      return { input: raw };
    }
  }
  return {};
}

function extractAcpText(content) {
  if (!content) return '';
  if (typeof content === 'string') return content;
  if (typeof content.text === 'string') return content.text;
  if (Array.isArray(content)) {
    return content
      .map((item) => {
        if (!item) return '';
        if (typeof item === 'string') return item;
        if (typeof item.text === 'string') return item.text;
        if (item.content && typeof item.content.text === 'string') return item.content.text;
        return '';
      })
      .join('');
  }
  if (content.content && typeof content.content.text === 'string') return content.content.text;
  return '';
}

function buildAcpPrompt(userText, attachments) {
  const lines = [];
  if (Array.isArray(attachments) && attachments.length > 0) {
    lines.push('[Attached Files]');
    for (const att of attachments) {
      lines.push(`- [${att.isImage ? 'Image' : 'File'}] ${att.name} (${formatBytes(att.size || 0)}) -> ${att.absPath}`);
    }
    lines.push('');
  }
  lines.push(userText || 'Please inspect the attached files.');
  return lines.join('\n');
}

function pickAutoAllowOption(options) {
  if (!Array.isArray(options) || !options.length) return null;
  return options.find((o) => o?.kind === 'allow_once')
    || options.find((o) => o?.kind === 'allow_always')
    || options.find((o) => /allow|approve|yes/i.test(String(o?.optionId || o?.name || '')))
    || options[0];
}

function resolvePendingPermission(requestId, { optionId = '', allowSession = false, cancel = false } = {}) {
  const entry = pendingPermissions.get(requestId);
  if (!entry) return { ok: false, error: 'Permission request expired or already handled' };
  pendingPermissions.delete(requestId);

  if (allowSession && !entry.isQuestion && entry.sessionId) {
    sessionAllowAll.add(entry.sessionId);
  }

  let outcome;
  if (cancel) {
    outcome = { outcome: 'cancelled' };
  } else {
    const validOpt = entry.options.find((o) => o.optionId === optionId)
      || (allowSession ? pickAutoAllowOption(entry.options) : null)
      || entry.options[0];
    outcome = validOpt
      ? { outcome: 'selected', optionId: validOpt.optionId }
      : { outcome: 'cancelled' };
  }
  entry.resolveRpc({ outcome });

  if (activeRun) {
    broadcastEvent(activeRun, {
      type: 'permission_resolved',
      requestId,
      sessionId: entry.sessionId,
      decision: outcome.outcome === 'selected' ? outcome.optionId : 'cancelled',
      allowSession: Boolean(allowSession),
    });
  }

  if (allowSession && !entry.isQuestion && entry.sessionId) {
    autoFlushSessionPermissions(entry.sessionId);
  }
  return { ok: true, outcome };
}

function autoFlushSessionPermissions(targetSessionId = '') {
  for (const [reqId, entry] of [...pendingPermissions.entries()]) {
    if (entry.isQuestion) continue;
    if (targetSessionId && entry.sessionId !== targetSessionId) continue;
    const allowOpt = pickAutoAllowOption(entry.options);
    if (!allowOpt) continue;
    pendingPermissions.delete(reqId);
    entry.resolveRpc({ outcome: { outcome: 'selected', optionId: allowOpt.optionId } });
    if (activeRun) {
      broadcastEvent(activeRun, {
        type: 'permission_resolved',
        requestId: reqId,
        sessionId: entry.sessionId,
        decision: allowOpt.optionId,
        autoApproved: true,
      });
    }
  }
}

function cancelRunPendingPermissions(runId) {
  for (const [reqId, entry] of [...pendingPermissions.entries()]) {
    if (runId && entry.runId !== runId) continue;
    pendingPermissions.delete(reqId);
    entry.resolveRpc({ outcome: { outcome: 'cancelled' } });
    if (activeRun) {
      broadcastEvent(activeRun, {
        type: 'permission_resolved',
        requestId: reqId,
        sessionId: entry.sessionId,
        decision: 'cancelled',
      });
    }
  }
}

function brokerPermissionRequest(run, session, assistantMsg, rpcId, params, respondFn) {
  const toolCall = params?.toolCall || {};
  const options = Array.isArray(params?.options)
    ? params.options.map((o) => ({
        optionId: String(o?.optionId || o?.id || ''),
        name: String(o?.name || o?.optionId || o?.id || ''),
        kind: String(o?.kind || ''),
      })).filter((o) => o.optionId)
    : [];

  const isQuestion = String(toolCall.toolCallId || '').startsWith('interaction_');
  const allowOpt = pickAutoAllowOption(options);

  const currentPermMode = store.permissionMode || 'auto';
  if (!isQuestion && allowOpt && (currentPermMode === 'auto' || sessionAllowAll.has(session.id) || isReadOnlyToolCall(toolCall))) {
    respondFn({ outcome: { outcome: 'selected', optionId: allowOpt.optionId } });
    return;
  }

  const argsObj = parseToolArgsObject(toolCall.rawInput || toolCall.args || toolCall.input);
  const toolName = String(toolCall.name || toolCall.title || (isQuestion ? 'Agent Question' : 'Tool Call'));
  const title = String(toolCall.title || toolName);
  const summary = argsObj.CommandLine || argsObj.command || argsObj.Path || argsObj.AbsolutePath || argsObj.question || summarizeToolParam(toolName, argsObj) || title;
  let argsPreview = '';
  try {
    const s = Object.keys(argsObj).length ? JSON.stringify(argsObj, null, 2) : '';
    argsPreview = s.length > 1200 ? s.slice(0, 1200) + '\n…' : s;
  } catch {}

  const requestId = 'perm_' + Date.now().toString(36) + '_' + crypto.randomBytes(3).toString('hex');
  const entry = {
    requestId,
    rpcId,
    sessionId: session.id,
    runId: run.runId,
    msgId: assistantMsg.id,
    isQuestion,
    toolName,
    kind: String(toolCall.kind || ''),
    title,
    summary: String(summary || '').slice(0, 300),
    argsPreview,
    options,
    createdAt: Date.now(),
    resolveRpc: (result) => respondFn(result),
  };
  pendingPermissions.set(requestId, entry);

  broadcastEvent(run, {
    type: 'permission_request',
    sessionId: session.id,
    msgId: assistantMsg.id,
    permission: {
      requestId: entry.requestId,
      sessionId: entry.sessionId,
      runId: entry.runId,
      msgId: entry.msgId,
      isQuestion: entry.isQuestion,
      toolName: entry.toolName,
      kind: entry.kind,
      title: entry.title,
      summary: entry.summary,
      argsPreview: entry.argsPreview,
      options: entry.options,
      createdAt: entry.createdAt,
    },
  });
}

class AcpDaemon {
  constructor() {
    this.child = null;
    this.initialized = false;
    this.initPromise = null;
    this.agentInfo = null;
    this.capabilities = null;
    this.nextId = 1;
    this.pendingRpcs = new Map();
    this.loadedSessions = new Set();
    this.sessionModels = new Map();
    this.stdoutLeftover = '';
    this.stderrBuf = '';
    this.updateHandler = null;
    this.permissionHandler = null;
  }

  isReady() {
    return Boolean(this.child && this.initialized && this.child.exitCode === null && !this.child.killed);
  }

  async ensureReady() {
    if (this.isReady()) return;
    if (this.initPromise) return this.initPromise;
    this.initPromise = this._spawnAndInit().finally(() => {
      this.initPromise = null;
    });
    return this.initPromise;
  }

  async _spawnAndInit() {
    this.stop();
    const agyAdapter = getAdapter('agy');
    const agyBin = getBinForAdapter('agy');
    const args = ['acp'];
    const extraDirs = new Set([...CONFIG.addDirs, UPLOADS_DIR]);
    for (const d of extraDirs) {
      if (d && fs.existsSync(d)) args.push('--add-dir', d);
    }

    const child = spawn(agyBin, args, {
      cwd: CONFIG.workdir,
      env: agyAdapter.buildEnv({ ...CONFIG, cliBin: agyBin }),
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: process.platform === 'win32',
    });
    this.child = child;
    this.initialized = false;
    this.stdoutLeftover = '';
    this.stderrBuf = '';
    this.loadedSessions.clear();
    this.sessionModels.clear();

    child.stdout.on('data', (chunk) => {
      this.stdoutLeftover += chunk.toString('utf8');
      const lines = this.stdoutLeftover.split('\n');
      this.stdoutLeftover = lines.pop() || '';
      for (const ln of lines) this._handleLine(ln);
    });

    child.stderr.on('data', (chunk) => {
      this.stderrBuf = (this.stderrBuf + chunk.toString('utf8')).slice(-4000);
    });

    child.on('error', (err) => {
      this._onExit(null, err?.message || 'spawn error');
    });

    child.on('close', (code, signal) => {
      if (this.child === child) this._onExit(code, signal);
    });

    const initRes = await this.request('initialize', {
      protocolVersion: 1,
      clientCapabilities: {},
      clientInfo: { name: 'pocket-agent', version: '1.4.0' },
    }, 25000);
    this.agentInfo = initRes?.agentInfo || { name: 'Antigravity ACP', version: '' };
    this.capabilities = initRes?.agentCapabilities || {};
    this.initialized = true;
    console.log(`[acp] ready: ${this.agentInfo.name} ${this.agentInfo.version || ''}`.trim());
  }

  _onExit(code, signal) {
    this.child = null;
    this.initialized = false;
    this.loadedSessions.clear();
    this.sessionModels.clear();
    cancelRunPendingPermissions('');
    const err = new Error(`ACP daemon exited (code=${code ?? 'null'}${signal ? `, signal=${signal}` : ''})`);
    for (const [, p] of this.pendingRpcs) {
      if (p.timer) clearTimeout(p.timer);
      p.reject(err);
    }
    this.pendingRpcs.clear();
  }

  _sendRaw(obj) {
    if (!this.child || !this.child.stdin || this.child.stdin.destroyed || this.child.exitCode !== null) {
      throw new Error('ACP process not ready');
    }
    this.child.stdin.write(JSON.stringify(obj) + '\n');
  }

  request(method, params, timeoutMs = 60000) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      let timer = null;
      if (timeoutMs > 0) {
        timer = setTimeout(() => {
          this.pendingRpcs.delete(id);
          reject(new Error(`ACP RPC timeout: ${method}`));
        }, timeoutMs);
        timer.unref?.();
      }
      this.pendingRpcs.set(id, { resolve, reject, timer, method });
      try {
        this._sendRaw({ jsonrpc: '2.0', id, method, params });
      } catch (err) {
        if (timer) clearTimeout(timer);
        this.pendingRpcs.delete(id);
        reject(err);
      }
    });
  }

  notify(method, params) {
    try { this._sendRaw({ jsonrpc: '2.0', method, params }); } catch {}
  }

  respond(id, result) {
    try { this._sendRaw({ jsonrpc: '2.0', id, result }); } catch {}
  }

  respondError(id, code, message) {
    try { this._sendRaw({ jsonrpc: '2.0', id, error: { code, message } }); } catch {}
  }

  _handleLine(line) {
    const trimmed = line.trim();
    if (!trimmed || !trimmed.startsWith('{')) return;
    let msg;
    try { msg = JSON.parse(trimmed); } catch { return; }

    if (msg.id !== undefined && !msg.method) {
      const p = this.pendingRpcs.get(msg.id);
      if (!p) return;
      this.pendingRpcs.delete(msg.id);
      if (p.timer) clearTimeout(p.timer);
      if (msg.error) p.reject(new Error(msg.error.message || `ACP error ${msg.error.code || ''}`));
      else p.resolve(msg.result);
      return;
    }

    if (msg.id !== undefined && msg.method) {
      if (msg.method === 'session/request_permission') {
        if (typeof this.permissionHandler === 'function') {
          this.permissionHandler(msg.id, msg.params || {});
        } else {
          const allowOpt = pickAutoAllowOption(msg.params?.options);
          this.respond(msg.id, {
            outcome: allowOpt ? { outcome: 'selected', optionId: allowOpt.optionId } : { outcome: 'cancelled' },
          });
        }
      } else {
        this.respondError(msg.id, -32601, `Unsupported client method: ${msg.method}`);
      }
      return;
    }

    if (msg.method === 'session/update' && typeof this.updateHandler === 'function') {
      this.updateHandler(msg.params || {});
    }
  }

  async ensureSession(session, onPhase) {
    await this.ensureReady();
    const existingId = validateConversationId(session.agyConversationId);
    if (existingId && this.loadedSessions.has(existingId)) return existingId;

    if (existingId) {
      onPhase?.('resuming', 'Resuming ACP session…');
      try {
        await this.request('session/resume', { sessionId: existingId, cwd: CONFIG.workdir, mcpServers: [] }, 20000);
        this.loadedSessions.add(existingId);
        return existingId;
      } catch {
        try {
          await this.request('session/load', { sessionId: existingId, cwd: CONFIG.workdir, mcpServers: [] }, 25000);
          this.loadedSessions.add(existingId);
          return existingId;
        } catch (loadErr) {
          console.warn('[acp] resume/load failed, creating new session:', loadErr?.message || loadErr);
        }
      }
    }

    onPhase?.('creating_session', 'Creating ACP session…');
    const appendPrompt = CONFIG.systemPromptPrefix.join('\n').trim();
    const params = {
      cwd: CONFIG.workdir,
      mcpServers: [],
      ...(appendPrompt ? { _meta: { antigravity: { systemPrompt: { append: appendPrompt } } } } : {}),
    };
    const created = await this.request('session/new', params, 25000);
    const sid = String(created?.sessionId || '').trim();
    if (!sid) throw new Error('ACP session/new returned no sessionId');
    this.loadedSessions.add(sid);
    if (created?.models?.currentModelId) this.sessionModels.set(sid, created.models.currentModelId);
    return sid;
  }

  async setModel(acpSessionId, modelId) {
    if (!acpSessionId || !modelId) return;
    if (this.sessionModels.get(acpSessionId) === modelId) return;
    try {
      await this.request('session/set_model', { sessionId: acpSessionId, modelId }, 15000);
      this.sessionModels.set(acpSessionId, modelId);
    } catch (err) {
      console.warn('[acp] session/set_model warning:', err?.message || err);
    }
  }

  cancel(acpSessionId) {
    if (!acpSessionId || !this.isReady()) return;
    this.notify('session/cancel', { sessionId: acpSessionId });
  }

  stop() {
    const target = this.child;
    this.child = null;
    this.initialized = false;
    this.loadedSessions.clear();
    this.sessionModels.clear();
    if (!target) return;
    try {
      target.kill('SIGTERM');
      setTimeout(() => {
        try { if (!target.killed && target.exitCode === null) target.kill('SIGKILL'); } catch {}
      }, 2000).unref?.();
    } catch {}
  }
}

const acpDaemon = new AcpDaemon();

function finalizeRunCommon(run, session, assistantMsg, status, fallbackErrText = '') {
  clearTimeout(run.timer);
  if (run.pingTimer) clearInterval(run.pingTimer);
  cancelRunPendingPermissions(run.runId);

  const elapsed = Number(((Date.now() - run.startedAt) / 1000).toFixed(1));
  if (!assistantMsg.duration) assistantMsg.duration = elapsed;

  if (run.stoppedByUser) {
    assistantMsg.status = 'stopped';
    if (!assistantMsg.text) assistantMsg.text = '(Stopped by user)';
  } else if (status === 'error' && !assistantMsg.text.trim()) {
    assistantMsg.status = 'error';
    assistantMsg.text = fallbackErrText || 'Execution failed (unknown error)';
  } else {
    assistantMsg.status = 'done';
  }

  for (const t of assistantMsg.tools) {
    delete t._startedAt;
    if (t.state === 'ACTIVE') t.state = run.stoppedByUser ? 'STOPPED' : 'DONE';
  }

  if (session.agyConversationId) {
    const liveCtx = readTranscriptContext(session.agyConversationId, session.model, session.manualCompactions || 0);
    if (liveCtx) {
      session.contextUsage = liveCtx;
      broadcastEvent(run, { type: 'context_usage', sessionId: session.id, contextUsage: liveCtx });
    }
  }

  if (run.gitRoot && run.preRef) {
    const postRef = `refs/pocket-agent-checkpoints/${run.runId}/post`;
    const postCommit = captureHiddenGitRef(run.gitRoot, postRef, `post ${run.runId}`);
    const ckpt = postCommit ? summarizeHiddenCheckpoint(run.gitRoot, run.runId, run.preRef, postRef) : null;
    if (ckpt) {
      assistantMsg.checkpoint = ckpt;
    } else {
      deleteHiddenGitRef(run.gitRoot, run.preRef);
      if (postCommit) deleteHiddenGitRef(run.gitRoot, postRef);
    }
  }

  session.updatedAt = Date.now();
  saveStoreNow();

  broadcastEvent(run, {
    type: 'done',
    sessionId: session.id,
    status: assistantMsg.status,
    message: assistantMsg,
    hasMoreQueued: !run.stoppedByUser && messageQueue.length > 0,
  });

  const carryClients = new Set(run.clients);
  run.clients.clear();
  if (activeRun === run) activeRun = null;

  if (!quotaCache || (Date.now() - (quotaCache.fetchedAt || 0) > 180000)) {
    refreshQuota().catch(() => {});
  }

  if (!run.stoppedByUser && messageQueue.length > 0) {
    const nextItem = messageQueue.shift();
    if (launchQueuedItem(nextItem, carryClients)) return;
  }

  for (const client of carryClients) {
    try { client.end(); } catch {}
  }
}

function startAgentRun(session, userMsg, assistantMsg, modelId, inheritedClients = null) {
  const adpId = session.adapter || ACTIVE_ADAPTER.id;
  if (adpId === 'agy' && CONFIG.executionMode !== 'cli') {
    return startAgyRunAcp(session, userMsg, assistantMsg, modelId, inheritedClients);
  }
  return startCliRun(session, userMsg, assistantMsg, modelId, inheritedClients);
}

function startAgyRunAcp(session, userMsg, assistantMsg, modelId, inheritedClients = null) {
  const runId = 'r_' + Date.now().toString(36) + '_' + crypto.randomBytes(3).toString('hex');
  const gitRoot = detectGitRoot(CONFIG.workdir);
  const preRef = gitRoot ? `refs/pocket-agent-checkpoints/${runId}/pre` : '';
  const preCommit = preRef ? captureHiddenGitRef(gitRoot, preRef, `pre ${runId}`) : '';

  const run = {
    runId,
    bootId: SERVER_BOOT_ID,
    engine: 'acp',
    adapter: 'agy',
    sessionId: session.id,
    msgId: assistantMsg.id,
    acpSessionId: '',
    child: null,
    startedAt: Date.now(),
    clients: inheritedClients ? new Set(inheritedClients) : new Set(),
    seq: 0,
    eventLog: [],
    phase: 'launching',
    phaseLabel: 'Connecting to persistent ACP engine…',
    toolStepMap: new Map(),
    nextToolStepIdx: 1,
    sawToolSinceLastText: false,
    stoppedByUser: false,
    handedOffToCli: false,
    gitRoot: preCommit ? gitRoot : '',
    preRef: preCommit ? preRef : '',
    cancel: () => {
      run.stoppedByUser = true;
      cancelRunPendingPermissions(run.runId);
      if (run.acpSessionId) acpDaemon.cancel(run.acpSessionId);
    },
  };

  run.pingTimer = setInterval(() => {
    for (const client of run.clients) {
      try { client.write(': ping\n\n'); } catch { run.clients.delete(client); }
    }
  }, 20000);
  run.pingTimer.unref?.();

  run.timer = setTimeout(() => { run.cancel(); }, RUN_TIMEOUT_MS);
  run.timer.unref?.();
  activeRun = run;

  const setPhase = (phase, label) => {
    if (run.handedOffToCli) return;
    run.phase = phase;
    run.phaseLabel = label;
    broadcastEvent(run, { type: 'phase', sessionId: session.id, msgId: assistantMsg.id, phase, label });
  };

  const handleUpdate = (params) => {
    if (activeRun !== run || run.handedOffToCli) return;
    if (run.acpSessionId && params?.sessionId && params.sessionId !== run.acpSessionId) return;
    const u = params?.update;
    if (!u || typeof u !== 'object') return;
    const kind = u.sessionUpdate;

    if (kind === 'agent_message_chunk') {
      const delta = extractAcpText(u.content);
      if (!delta) return;
      if (run.sawToolSinceLastText && assistantMsg.text.length > 0 && !assistantMsg.text.endsWith('\n')) {
        assistantMsg.text += '\n\n';
        broadcastEvent(run, { type: 'text_delta', sessionId: session.id, msgId: assistantMsg.id, delta: '\n\n' });
      }
      run.sawToolSinceLastText = false;
      assistantMsg.text += delta;
      session.updatedAt = Date.now();
      saveStoreSoon();
      broadcastEvent(run, { type: 'text_delta', sessionId: session.id, msgId: assistantMsg.id, delta });
      return;
    }

    if (kind === 'plan' && Array.isArray(u.entries)) {
      assistantMsg.planSteps = u.entries.map((e) => ({
        title: String(e?.content || e?.title || ''),
        status: String(e?.status || 'pending'),
      }));
      session.updatedAt = Date.now();
      saveStoreSoon();
      broadcastEvent(run, { type: 'plan', sessionId: session.id, msgId: assistantMsg.id, steps: assistantMsg.planSteps });
      return;
    }

    if (kind === 'usage_update') {
      const liveCtx = session.agyConversationId
        ? readTranscriptContext(session.agyConversationId, modelId || session.model, session.manualCompactions || 0)
        : null;
      if (liveCtx) {
        session.contextUsage = liveCtx;
        saveStoreSoon();
        broadcastEvent(run, { type: 'context_usage', sessionId: session.id, contextUsage: liveCtx });
        return;
      }
      const tu = u._meta?.antigravity?.turnUsage;
      const tuSum = tu ? (Number(tu.inputTokens || 0) + Number(tu.cachedReadTokens || 0) + Number(tu.outputTokens || 0)) : 0;
      const windowUsed = (typeof u.used === 'number' && u.used > 0) ? u.used : 0;
      const maxWin = (typeof u.size === 'number' && u.size > 0) ? u.size : modelContextLimit(modelId || session.model);
      if (windowUsed > 0 && (!tu || tuSum > windowUsed * 1.15)) {
        session.contextUsage = buildContextUsage(windowUsed, 0, 0, modelId || session.model, {
          autoCompactions: session.contextUsage?.autoCompactions || 0,
          manualCompactions: session.manualCompactions || 0,
        });
        saveStoreSoon();
        broadcastEvent(run, { type: 'context_usage', sessionId: session.id, contextUsage: session.contextUsage });
      } else if (tu && tuSum > 0 && tuSum <= maxWin * 1.05) {
        session.contextUsage = buildContextUsage(tu.inputTokens || 0, tu.cachedReadTokens || 0, tu.outputTokens || 0, modelId || session.model, {
          autoCompactions: session.contextUsage?.autoCompactions || 0,
          manualCompactions: session.manualCompactions || 0,
        });
        saveStoreSoon();
        broadcastEvent(run, { type: 'context_usage', sessionId: session.id, contextUsage: session.contextUsage });
      }
      return;
    }

    if (kind === 'tool_call' || kind === 'tool_call_update') {
      run.sawToolSinceLastText = true;
      const callId = String(u.toolCallId || u.id || `tc_${run.nextToolStepIdx}`);
      if (!run.toolStepMap.has(callId)) run.toolStepMap.set(callId, run.nextToolStepIdx++);
      const stepIdx = run.toolStepMap.get(callId);
      const paramsObj = parseToolArgsObject(u.rawInput || u.args || u.input);
      const tName = String(u.name || u.title || '').trim() || 'tool';

      if (tName === 'update_steps' && Array.isArray(paramsObj.steps)) {
        assistantMsg.planSteps = paramsObj.steps.map((st) => ({
          title: String(st?.title || ''),
          status: String(st?.status || 'pending'),
        }));
        session.updatedAt = Date.now();
        saveStoreSoon();
        broadcastEvent(run, { type: 'plan', sessionId: session.id, msgId: assistantMsg.id, steps: assistantMsg.planSteps });
      }

      const locPath = Array.isArray(u.locations) && u.locations[0]?.path ? String(u.locations[0].path) : '';
      const touched = extractTouchedFile(paramsObj) || (locPath.startsWith('/') ? locPath : '');
      if (touched) {
        if (!Array.isArray(assistantMsg.touchedFiles)) assistantMsg.touchedFiles = [];
        if (!assistantMsg.touchedFiles.includes(touched)) assistantMsg.touchedFiles.push(touched);
      }

      const stRaw = String(u.status || '').toLowerCase();
      let mappedState = 'ACTIVE';
      if (stRaw === 'completed' || stRaw === 'done') mappedState = 'DONE';
      else if (stRaw === 'failed' || stRaw === 'error' || stRaw === 'cancelled') mappedState = 'ERROR';

      const summary = paramsObj.toolSummary || u.title || summarizeToolParam(tName, paramsObj);
      const category = classifyToolCategory(tName, paramsObj);

      let toolRec = assistantMsg.tools.find((t) => t.stepIndex === stepIdx);
      if (!toolRec) {
        toolRec = {
          stepIndex: stepIdx,
          name: tName,
          category,
          summary: String(summary || '').slice(0, 160),
          filePath: touched || '',
          state: mappedState,
          duration: null,
          outputPreview: '',
          _startedAt: Date.now(),
        };
        assistantMsg.tools.push(toolRec);
      } else {
        if (tName !== 'tool' && toolRec.name === 'tool') toolRec.name = tName;
        if (stRaw) toolRec.state = mappedState;
        toolRec.category = category;
        if (summary && !toolRec.summary) toolRec.summary = String(summary).slice(0, 160);
        if (touched && !toolRec.filePath) toolRec.filePath = touched;
      }
      if ((mappedState === 'DONE' || mappedState === 'ERROR') && toolRec._startedAt && toolRec.duration === null) {
        toolRec.duration = Number(((Date.now() - toolRec._startedAt) / 1000).toFixed(2));
      }

      let rawOutStr = '';
      if (u.rawOutput !== undefined && u.rawOutput !== null) {
        if (typeof u.rawOutput === 'string') rawOutStr = u.rawOutput;
        else if (typeof u.rawOutput.error === 'string' && u.rawOutput.error) {
          toolRec.state = 'ERROR';
          rawOutStr = u.rawOutput.error;
        } else if (typeof u.rawOutput.output === 'string') rawOutStr = u.rawOutput.output;
        else if (typeof u.rawOutput.text === 'string') rawOutStr = u.rawOutput.text;
        else { try { rawOutStr = JSON.stringify(u.rawOutput, null, 2); } catch {} }
      } else if (u.content) {
        rawOutStr = extractAcpText(u.content);
      }

      if (rawOutStr) {
        const off = offloadToolOutput(rawOutStr, toolRec.outputKey || '');
        toolRec.outputPreview = off.outputPreview;
        toolRec.outputKey = off.outputKey;
        toolRec.outputFullChars = off.outputFullChars;
        toolRec.outputTruncated = off.outputTruncated;
      }

      session.updatedAt = Date.now();
      saveStoreSoon();
      const publicTool = { ...toolRec };
      delete publicTool._startedAt;
      broadcastEvent(run, { type: 'tool', sessionId: session.id, msgId: assistantMsg.id, tool: publicTool });
    }
  };

  acpDaemon.updateHandler = handleUpdate;
  acpDaemon.permissionHandler = (rpcId, params) => {
    brokerPermissionRequest(run, session, assistantMsg, rpcId, params, (res) => acpDaemon.respond(rpcId, res));
  };

  (async () => {
    try {
      await Promise.resolve();
      if (!acpDaemon.isReady()) setPhase('initializing', 'Starting persistent ACP engine…');
      await acpDaemon.ensureReady();
      if (run.stoppedByUser) { finalizeRunCommon(run, session, assistantMsg, 'stopped'); return; }

      const acpSid = await acpDaemon.ensureSession(session, setPhase);
      run.acpSessionId = acpSid;
      if (session.agyConversationId !== acpSid) {
        session.agyConversationId = acpSid;
        saveStoreSoon();
        broadcastEvent(run, { type: 'conv_id', sessionId: session.id, agyConversationId: acpSid });
      }
      if (run.stoppedByUser) { finalizeRunCommon(run, session, assistantMsg, 'stopped'); return; }

      await acpDaemon.setModel(acpSid, modelId);
      setPhase('prompting', 'Thinking & running…');

      const promptText = buildAcpPrompt(userMsg.text, userMsg.attachments);
      const promptRes = await acpDaemon.request('session/prompt', {
        sessionId: acpSid,
        prompt: [{ type: 'text', text: promptText }],
      }, RUN_TIMEOUT_MS);

      if (promptRes?.usage) assistantMsg.usage = promptRes.usage;
      finalizeRunCommon(run, session, assistantMsg, 'done');
    } catch (err) {
      const errMsg = String(err?.message || err);
      if (!run.stoppedByUser && !assistantMsg.text.trim() && assistantMsg.tools.length === 0) {
        console.warn('[acp] fallback to CLI runner:', errMsg);
        run.handedOffToCli = true;
        clearTimeout(run.timer);
        if (run.pingTimer) clearInterval(run.pingTimer);
        if (run.gitRoot && run.preRef) deleteHiddenGitRef(run.gitRoot, run.preRef);
        const carry = new Set(run.clients);
        run.clients.clear();
        if (activeRun === run) activeRun = null;
        startCliRun(session, userMsg, assistantMsg, modelId, carry);
        return;
      }
      finalizeRunCommon(run, session, assistantMsg, 'error', `ACP error:\n\`\`\`\n${errMsg}\n\`\`\``);
    }
  })();

  return run;
}

function startCliRun(session, userMsg, assistantMsg, modelId, inheritedClients = null) {
  const runAdapter = getAdapter(session.adapter || ACTIVE_ADAPTER.id);
  const runBin = getBinForAdapter(runAdapter.id);
  const isAcp = runAdapter.transport === 'acp-stdio';
  const prompt = buildPrompt(userMsg.text, userMsg.attachments);
  const args = runAdapter.buildArgs({ prompt, config: CONFIG, uploadsDir: UPLOADS_DIR, modelId, conversationId: session.agyConversationId });
  const child = spawn(runBin, args, {
    cwd: CONFIG.workdir,
    env: runAdapter.buildEnv(CONFIG),
    stdio: [isAcp ? 'pipe' : 'ignore', 'pipe', 'pipe'],
    shell: process.platform === 'win32',
  });

  const runId = 'r_' + Date.now().toString(36) + '_' + crypto.randomBytes(3).toString('hex');
  const gitRoot = detectGitRoot(CONFIG.workdir);
  const preRef = gitRoot ? `refs/pocket-agent-checkpoints/${runId}/pre` : '';
  const preCommit = preRef ? captureHiddenGitRef(gitRoot, preRef, `pre ${runId}`) : '';

  const run = {
    runId,
    bootId: SERVER_BOOT_ID,
    engine: isAcp ? 'acp-stdio' : 'cli',
    sessionId: session.id,
    msgId: assistantMsg.id,
    adapter: runAdapter.id,
    child,
    acpDriver: null,
    startedAt: Date.now(),
    clients: inheritedClients ? new Set(inheritedClients) : new Set(),
    seq: 0,
    eventLog: [],
    stderrBuf: '',
    stdoutLeftover: '',
    stepTexts: new Map(),
    stoppedByUser: false,
    gitRoot: preCommit ? gitRoot : '',
    preRef: preCommit ? preRef : '',
  };
  run.pingTimer = setInterval(() => {
    for (const client of run.clients) {
      try { client.write(': ping\n\n'); } catch { run.clients.delete(client); }
    }
  }, 20000);
  run.pingTimer.unref?.();
  run.timer = setTimeout(() => { run.stoppedByUser = true; try { run.acpDriver?.cancel(); child.kill('SIGTERM'); } catch {} }, RUN_TIMEOUT_MS);
  run.timer.unref?.();
  activeRun = run;

  const dispatchNormalizedEvent = (ev) => {
    if (!ev) return;
    if (ev.type === 'session_id' && ev.id && session.agyConversationId !== ev.id) {
      session.agyConversationId = ev.id; saveStoreSoon();
      broadcastEvent(run, { type: 'conv_id', sessionId: session.id, agyConversationId: ev.id });
    } else if (ev.type === 'usage') {
      session.contextUsage = buildContextUsage(ev.inputTokens, ev.cacheReadTokens, ev.outputTokens, modelId || session.model, {
        autoCompactions: session.contextUsage?.autoCompactions || 0,
        manualCompactions: session.manualCompactions || 0,
      });
      saveStoreSoon();
      broadcastEvent(run, { type: 'context_usage', sessionId: session.id, contextUsage: session.contextUsage });
    } else if (ev.type === 'text_delta' && ev.delta) {
      const idx = ev.stepIndex ?? 0;
      if (!run.stepTexts.has(idx) && assistantMsg.text.length > 0 && !assistantMsg.text.endsWith('\n')) {
        assistantMsg.text += '\n\n';
        broadcastEvent(run, { type: 'text_delta', sessionId: session.id, msgId: assistantMsg.id, delta: '\n\n' });
      }
      run.stepTexts.set(idx, (run.stepTexts.get(idx) || '') + ev.delta);
      assistantMsg.text += ev.delta;
      session.updatedAt = Date.now(); saveStoreSoon();
      broadcastEvent(run, { type: 'text_delta', sessionId: session.id, msgId: assistantMsg.id, delta: ev.delta });
    } else if (ev.type === 'plan' && Array.isArray(ev.steps)) {
      assistantMsg.planSteps = ev.steps;
      session.updatedAt = Date.now(); saveStoreSoon();
      broadcastEvent(run, { type: 'plan', sessionId: session.id, msgId: assistantMsg.id, steps: assistantMsg.planSteps });
    } else if (ev.type === 'tool') {
      if (ev.filePath) {
        if (!Array.isArray(assistantMsg.touchedFiles)) assistantMsg.touchedFiles = [];
        if (!assistantMsg.touchedFiles.includes(ev.filePath)) assistantMsg.touchedFiles.push(ev.filePath);
      }
      const category = classifyToolCategory(ev.name, ev.params);
      let toolRec = assistantMsg.tools.find((t) => t.stepIndex === ev.stepIndex);
      if (!toolRec) {
        toolRec = { stepIndex: ev.stepIndex, name: ev.name || 'tool', category, summary: ev.summary || '', filePath: ev.filePath || '', state: ev.state || 'ACTIVE', duration: ev.duration, outputPreview: '' };
        assistantMsg.tools.push(toolRec);
      } else {
        if (ev.state) toolRec.state = ev.state;
        if (ev.name && ev.name !== 'tool') toolRec.name = ev.name;
        if (ev.summary && !toolRec.summary) toolRec.summary = ev.summary;
        if (ev.filePath && !toolRec.filePath) toolRec.filePath = ev.filePath;
        if (ev.duration != null) toolRec.duration = ev.duration;
      }
      const rawOut = ev.error || ev.output || '';
      if (ev.error) toolRec.state = 'ERROR';
      if (rawOut) {
        const off = offloadToolOutput(rawOut, toolRec.outputKey || '');
        toolRec.outputPreview = off.outputPreview;
        toolRec.outputKey = off.outputKey;
        toolRec.outputFullChars = off.outputFullChars;
        toolRec.outputTruncated = off.outputTruncated;
      }
      session.updatedAt = Date.now(); saveStoreSoon();
      broadcastEvent(run, { type: 'tool', sessionId: session.id, msgId: assistantMsg.id, tool: toolRec });
    } else if (ev.type === 'result') {
      if (ev.text && ev.text.trim() && !assistantMsg.text.trim()) assistantMsg.text = ev.text;
      if (ev.usage) assistantMsg.usage = ev.usage;
      if (typeof ev.duration === 'number') assistantMsg.duration = ev.duration;
    }
  };

  if (isAcp && typeof runAdapter.createSessionDriver === 'function') {
    run.acpDriver = runAdapter.createSessionDriver({
      child,
      prompt,
      config: CONFIG,
      modelId,
      conversationId: session.agyConversationId,
      onEvent: dispatchNormalizedEvent,
      onPermissionRequest: (rpcId, params, respondFn) => {
        brokerPermissionRequest(run, session, assistantMsg, rpcId, params, respondFn);
      },
      onDone: () => {
        setTimeout(() => { try { if (!child.killed) child.kill('SIGTERM'); } catch {} }, 1200).unref?.();
      },
    });
  }

  const handleJsonLine = (line) => {
    const trimmed = line.trim();
    if (!trimmed || !trimmed.startsWith('{')) return;
    let obj; try { obj = JSON.parse(trimmed); } catch { return; }
    if (run.acpDriver) {
      run.acpDriver.handleMessage(obj);
      return;
    }
    for (const ev of runAdapter.parseEvent(obj)) {
      dispatchNormalizedEvent(ev);
    }
  };

  child.stdout.on('data', (chunk) => {
    run.stdoutLeftover += chunk.toString('utf8');
    const lines = run.stdoutLeftover.split('\n');
    run.stdoutLeftover = lines.pop() || '';
    for (const ln of lines) handleJsonLine(ln);
  });
  child.stderr.on('data', (chunk) => { run.stderrBuf = (run.stderrBuf + chunk.toString('utf8')).slice(-2000); });
  let finalized = false;
  const finalizeRun = (code, signal, spawnErr = null) => {
    if (finalized) return;
    finalized = true;
    if (run.stdoutLeftover.trim()) { handleJsonLine(run.stdoutLeftover); run.stdoutLeftover = ''; }
    if (spawnErr) {
      finalizeRunCommon(
        run,
        session,
        assistantMsg,
        'error',
        `Failed to launch CLI \`${runBin}\`: ${spawnErr.message}\n\nPlease verify \`${runBin}\` is installed and in \`PATH\`, or configure \`adapterBins\` / \`acpCommand\` in \`config.local.json\`.`
      );
      return;
    }
    if (code !== 0 && !assistantMsg.text.trim()) {
      finalizeRunCommon(
        run,
        session,
        assistantMsg,
        'error',
        `Execution error (code=${code}${signal ? `, signal=${signal}` : ''}):\n\`\`\`\n${run.stderrBuf.trim() || 'Unknown error'}\n\`\`\``
      );
      return;
    }
    finalizeRunCommon(run, session, assistantMsg, 'done');
  };
  child.on('error', (err) => finalizeRun(1, null, err));
  child.on('close', (code, signal) => finalizeRun(code, signal, null));
  return run;
}

function launchQueuedItem(item, carryClients) {
  if (!item) return false;
  let session = store.sessions.find((s) => s.id === item.sessionId);
  const adpId = item.adapter ? getAdapter(item.adapter).id : (session?.adapter || store.defaultAdapter || CONFIG.adapter);
  const model = validateModelId(item.model, session?.model || store.defaultModel || getAdapter(adpId).defaultModel);
  if (!session) {
    session = { id: 's_' + Date.now().toString(36) + '_' + crypto.randomBytes(3).toString('hex'), title: 'New Chat', adapter: adpId, model, pinned: false, agyConversationId: '', createdAt: Date.now(), updatedAt: Date.now(), messages: [] };
    store.sessions.unshift(session);
  } else {
    session.adapter = adpId;
    session.model = model;
  }
  store.defaultAdapter = adpId;
  store.defaultModel = model;
  if (session.messages.length === 0 || session.title === '新对话' || session.title === 'New Chat') {
    session.title = (item.text || (item.attachments?.[0] ? `Attachment: ${item.attachments[0].name}` : 'New Chat')).replace(/\s+/g, ' ').slice(0, 28);
  }
  const userMsg = { id: 'm_' + Date.now().toString(36) + '_u', role: 'user', text: item.text, attachments: item.attachments || [], createdAt: Date.now() };
  const assistantMsg = { id: 'm_' + Date.now().toString(36) + '_a', role: 'assistant', model, text: '', tools: [], planSteps: [], touchedFiles: [], status: 'running', createdAt: Date.now() };
  session.messages.push(userMsg, assistantMsg);
  session.updatedAt = Date.now(); saveStoreNow();
  const nextRun = startAgentRun(session, userMsg, assistantMsg, model, carryClients);
  broadcastEvent(nextRun, { type: 'queue_update', queue: getQueueSummary() });
  broadcastEvent(nextRun, { type: 'started', sessionId: session.id, session: { id: session.id, title: session.title, model: session.model, pinned: Boolean(session.pinned) }, userMsg, assistantMsg });
  return true;
}

// ============================================================
// HTTP Server
// ============================================================
const server = http.createServer(async (req, res) => {
  try {
    res._acceptGzip = /\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''));
    const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = urlObj.pathname.replace(/^\/(workbench|agy-v2|agy)(?=\/|$)/, '') || '/';

    if (req.method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
      const cached = getIndexHtmlBuffers();
      if (res._acceptGzip) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Encoding': 'gzip', 'Vary': 'Accept-Encoding', 'Cache-Control': 'no-cache' });
        res.end(cached.gzip);
      } else {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
        res.end(cached.raw);
      }
      return;
    }

    if (req.method === 'GET' && pathname === '/api/auth/status') {
      sendJson(res, 200, { ok: true, authenticated: checkAuth(req, urlObj), tokenRequired: Boolean(CONFIG.consoleToken) });
      return;
    }
    if (req.method === 'POST' && pathname === '/api/auth/login') {
      const body = await readJsonBody(req);
      if (!CONFIG.consoleToken || !safeTokenEqual(body.token, CONFIG.consoleToken)) {
        sendJson(res, 401, { ok: false, error: 'Invalid access token' });
        return;
      }
      const isHttps = req.headers['x-forwarded-proto'] === 'https' || req.headers['x-agy-mtls'] === 'verified';
      const cookie = `agy_token=${encodeURIComponent(CONFIG.consoleToken)}; Path=/; Max-Age=2592000; HttpOnly; SameSite=Lax${isHttps ? '; Secure' : ''}`;
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Set-Cookie': cookie, 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (req.method === 'POST' && pathname === '/api/auth/logout') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Set-Cookie': 'agy_token=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (!checkAuth(req, urlObj)) {
      sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      return;
    }

    if (req.method === 'GET' && pathname.startsWith('/uploads/')) {
      const rel = safeDecodeURIComponent(pathname.slice('/uploads/'.length));
      let realRoot; let realFull;
      try { realRoot = fs.realpathSync(UPLOADS_DIR); realFull = fs.realpathSync(path.resolve(UPLOADS_DIR, rel)); }
      catch { sendJson(res, 404, { ok: false, error: 'Not found' }); return; }
      if (!realFull.startsWith(realRoot + path.sep) || !fs.statSync(realFull).isFile()) { sendJson(res, 404, { ok: false, error: 'Not found' }); return; }
      const ext = path.extname(realFull).toLowerCase();
      const forceDl = ['.svg', '.html', '.htm', '.xml'].includes(ext);
      const headers = { 'Content-Type': forceDl ? 'application/octet-stream' : (MIME_MAP[ext] || 'application/octet-stream'), 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" };
      if (forceDl) headers['Content-Disposition'] = `attachment; filename="${sanitizeFilename(path.basename(realFull))}"`;
      res.writeHead(200, headers);
      fs.createReadStream(realFull).pipe(res);
      return;
    }

    if (req.method === 'GET' && pathname === '/api/init') {
      const summaries = store.sessions
        .slice()
        .sort((a, b) => ((b.pinned ? 1 : 0) - (a.pinned ? 1 : 0)) || ((b.updatedAt || 0) - (a.updatedAt || 0)))
        .map((s) => ({ id: s.id, title: s.title, adapter: s.adapter || ACTIVE_ADAPTER.id, model: s.model, pinned: Boolean(s.pinned), agyConversationId: s.agyConversationId || '', updatedAt: s.updatedAt, messageCount: (s.messages || []).length }));
      sendJson(res, 200, {
        ok: true,
        appTitle: CONFIG.appTitle,
        adapter: ACTIVE_ADAPTER.id,
        adapters: listAdapters().map((a) => ({ ...a, models: getAvailableModels(a.id) })),
        models: getAvailableModels(ACTIVE_ADAPTER.id),
        modelsSyncedAt: modelsCache?.fetchedAt || 0,
        defaultModel: store.defaultModel || CONFIG.defaultModel,
        sessions: summaries,
        quota: quotaCache,
        quotaRefreshing: Boolean(quotaRefreshingPromise),
        activeRun: activeRun ? { sessionId: activeRun.sessionId, msgId: activeRun.msgId, startedAt: activeRun.startedAt, engine: activeRun.engine || 'cli', phase: activeRun.phase || '', phaseLabel: activeRun.phaseLabel || '' } : null,
        executionMode: CONFIG.executionMode,
        acpReady: acpDaemon.isReady(),
        acpVersion: acpDaemon.agentInfo?.version || '',
        permissionMode: store.permissionMode || 'auto',
        pendingPermissions: getPublicPendingPermissions(),
        queue: getQueueSummary(),
        slashCommands: CONFIG.slashCommands,
        footerLinks: CONFIG.footerLinks,
        fileRoots: getEffectiveFileRoots().map((r) => ({ id: r.id, label: r.label })),
        cdpEnabled: Boolean(CONFIG.cdpUrl),
        videoStreamEnabled: Boolean(CONFIG.go2rtcUrl),
        iceServers: CONFIG.iceServers,
        helperLlmEnabled: Boolean(CONFIG.helperLlm?.enabled),
      });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/models/sync') {
      const body = await readJsonBody(req).catch(() => ({}));
      const targetAdp = body?.adapter ? getAdapter(body.adapter).id : ACTIVE_ADAPTER.id;
      sendJson(res, 200, await runSyncModels(targetAdp));
      return;
    }
    if (req.method === 'GET' && pathname === '/api/quota') { sendJson(res, 200, { ok: true, quota: quotaCache, refreshing: Boolean(quotaRefreshingPromise) }); return; }
    if (req.method === 'POST' && pathname === '/api/quota/refresh') {
      const result = await refreshQuota();
      sendJson(res, 200, { ok: Boolean(result?.ok), quota: result?.ok ? result : quotaCache, error: result?.ok ? '' : (result?.error || 'Refresh failed') });
      return;
    }

    if (req.method === 'POST' && /^\/api\/session\/[^/]+\/auto-title$/.test(pathname)) {
      const id = safeDecodeURIComponent(pathname.slice('/api/session/'.length, -'/auto-title'.length));
      const session = store.sessions.find((s) => s.id === id);
      if (!session) { sendJson(res, 404, { ok: false, error: 'Session not found' }); return; }
      const body = await readJsonBody(req).catch(() => ({}));
      const force = Boolean(body?.force);
      if (!force && (session.titleLocked || session.titleSummarized)) {
        sendJson(res, 200, { ok: true, skipped: true, title: session.title });
        return;
      }
      if (!CONFIG.helperLlm?.enabled) {
        sendJson(res, 200, { ok: false, disabled: true, title: session.title });
        return;
      }
      const nextTitle = await generateAutoTitle(session);
      if (nextTitle) {
        session.title = nextTitle;
        session.titleSummarized = true;
        saveStoreNow();
        sendJson(res, 200, { ok: true, title: nextTitle });
      } else {
        sendJson(res, 200, { ok: false, title: session.title });
      }
      return;
    }

    if (req.method === 'POST' && /^\/api\/session\/[^/]+\/suggestions$/.test(pathname)) {
      const id = safeDecodeURIComponent(pathname.slice('/api/session/'.length, -'/suggestions'.length));
      const session = store.sessions.find((s) => s.id === id);
      if (!session) { sendJson(res, 404, { ok: false, error: 'Session not found' }); return; }
      if (!CONFIG.helperLlm?.enabled) {
        sendJson(res, 200, { ok: false, disabled: true, suggestions: [] });
        return;
      }
      const lastMsg = [...(session.messages || [])].reverse().find((m) => m.role === 'assistant' && (m.text || '').trim());
      if (lastMsg && session.lastSuggestions?.msgId === lastMsg.id && Array.isArray(session.lastSuggestions.items) && session.lastSuggestions.items.length) {
        sendJson(res, 200, { ok: true, cached: true, msgId: lastMsg.id, suggestions: session.lastSuggestions.items });
        return;
      }
      const items = await generateQuickSuggestions(session);
      if (items.length && lastMsg) {
        session.lastSuggestions = { msgId: lastMsg.id, items, updatedAt: Date.now() };
        saveStoreSoon();
      }
      sendJson(res, 200, { ok: true, msgId: lastMsg?.id || '', suggestions: items });
      return;
    }

    if (req.method === 'GET' && pathname.startsWith('/api/session/')) {
      const id = safeDecodeURIComponent(pathname.slice('/api/session/'.length));
      const session = store.sessions.find((s) => s.id === id);
      if (!session) { sendJson(res, 404, { ok: false, error: 'Session not found' }); return; }
      if (session.agyConversationId) { const liveCtx = readTranscriptContext(session.agyConversationId, session.model, session.manualCompactions || 0); if (liveCtx) session.contextUsage = liveCtx; }
      sendJson(res, 200, { ok: true, session, running: activeRun?.sessionId === session.id, queue: getQueueSummary() });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/session') {
      const body = await readJsonBody(req);
      const adp = getAdapter(body.adapter || store.defaultAdapter || CONFIG.adapter);
      const fallbackModel = (adp.id === ACTIVE_ADAPTER.id && store.defaultModel) ? store.defaultModel : adp.defaultModel;
      const model = validateModelId(body.model, fallbackModel);
      const manualCompactions = Math.max(0, Number(body.manualCompactions || 0));
      const hasCustomTitle = Boolean(body.title && String(body.title).trim() && String(body.title).trim() !== 'New Chat' && String(body.title).trim() !== '新对话');
      const session = { id: 's_' + Date.now().toString(36) + '_' + crypto.randomBytes(3).toString('hex'), title: String(body.title || 'New Chat').slice(0, 60), titleLocked: hasCustomTitle, titleSummarized: false, manualCompactions, adapter: adp.id, model, pinned: Boolean(body.pinned), agyConversationId: validateConversationId(body.agyConversationId), createdAt: Date.now(), updatedAt: Date.now(), messages: [] };
      store.sessions.unshift(session); store.defaultAdapter = adp.id; store.defaultModel = model; saveStoreNow();
      sendJson(res, 200, { ok: true, session });
      return;
    }

    if ((req.method === 'PATCH' || req.method === 'DELETE') && pathname.startsWith('/api/session/')) {
      const id = safeDecodeURIComponent(pathname.slice('/api/session/'.length));
      const idx = store.sessions.findIndex((s) => s.id === id);
      if (idx < 0) { sendJson(res, 404, { ok: false, error: 'Session not found' }); return; }
      if (req.method === 'DELETE') {
        if (activeRun?.sessionId === id) stopRunSafely(activeRun);
        messageQueue = messageQueue.filter((q) => q.sessionId !== id);
        store.sessions.splice(idx, 1); saveStoreNow();
        sendJson(res, 200, { ok: true, queue: getQueueSummary() });
        return;
      }
      const body = await readJsonBody(req);
      if (body.title !== undefined) {
        store.sessions[idx].title = String(body.title).trim().slice(0, 60) || 'Untitled';
        store.sessions[idx].titleLocked = true;
      }
      if (body.pinned !== undefined) store.sessions[idx].pinned = Boolean(body.pinned);
      if (body.adapter !== undefined) {
        const nextAdp = getAdapter(body.adapter);
        if ((store.sessions[idx].adapter || ACTIVE_ADAPTER.id) !== nextAdp.id) {
          store.sessions[idx].adapter = nextAdp.id;
          store.sessions[idx].agyConversationId = '';
          store.sessions[idx].model = body.model ? validateModelId(body.model, nextAdp.defaultModel) : nextAdp.defaultModel;
          store.defaultAdapter = nextAdp.id;
          store.defaultModel = store.sessions[idx].model;
        }
      }
      if (body.model !== undefined) { const m = validateModelId(body.model, store.sessions[idx].model); store.sessions[idx].model = m; store.defaultModel = m; }
      saveStoreNow();
      sendJson(res, 200, { ok: true, session: store.sessions[idx] });
      return;
    }

    if (req.method === 'GET' && pathname === '/api/queue') { sendJson(res, 200, { ok: true, queue: getQueueSummary(), running: Boolean(activeRun) }); return; }
    if (req.method === 'POST' && pathname === '/api/queue') {
      const body = await readJsonBody(req);
      const text = String(body.text || '').trim();
      const attachments = sanitizeAttachments(body.attachments);
      if (!text && !attachments.length) { sendJson(res, 400, { ok: false, error: 'Empty message' }); return; }
      if (messageQueue.length >= MAX_QUEUE_LEN) { sendJson(res, 429, { ok: false, error: 'Queue full' }); return; }
      const adpId = body.adapter ? getAdapter(body.adapter).id : (store.defaultAdapter || CONFIG.adapter);
      const item = { id: 'q_' + Date.now().toString(36) + '_' + crypto.randomBytes(2).toString('hex'), sessionId: String(body.sessionId || ''), adapter: adpId, model: validateModelId(body.model, store.defaultModel || getAdapter(adpId).defaultModel), text, attachments, createdAt: Date.now() };
      messageQueue.push(item);
      if (activeRun) broadcastEvent(activeRun, { type: 'queue_update', queue: getQueueSummary() });
      sendJson(res, 200, { ok: true, item, queue: getQueueSummary() });
      return;
    }
    if (req.method === 'POST' && pathname === '/api/queue/clear') { messageQueue = []; if (activeRun) broadcastEvent(activeRun, { type: 'queue_update', queue: [] }); sendJson(res, 200, { ok: true, queue: [] }); return; }
    if (req.method === 'DELETE' && pathname.startsWith('/api/queue/')) {
      const qid = safeDecodeURIComponent(pathname.slice('/api/queue/'.length));
      messageQueue = messageQueue.filter((q) => q.id !== qid);
      if (activeRun) broadcastEvent(activeRun, { type: 'queue_update', queue: getQueueSummary() });
      sendJson(res, 200, { ok: true, queue: getQueueSummary() });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/upload-chunk') {
      const uploadId = String(urlObj.searchParams.get('id') || '').replace(/[^a-zA-Z0-9_-]/g, '');
      const index = Number(urlObj.searchParams.get('index'));
      const total = Number(urlObj.searchParams.get('total'));
      const rawName = urlObj.searchParams.get('name') || 'upload.bin';
      const mime = String(urlObj.searchParams.get('mime') || req.headers['content-type'] || 'application/octet-stream');
      if (!uploadId || !Number.isInteger(index) || !Number.isInteger(total) || index < 0 || total < 1 || index >= total || total > 1500) { sendJson(res, 400, { ok: false, error: 'Invalid chunk params' }); return; }
      const chunks = []; let chunkSize = 0;
      for await (const c of req) { chunkSize += c.length; if (chunkSize > 4 * 1024 * 1024) { sendJson(res, 413, { ok: false, error: 'Chunk too large' }); return; } chunks.push(c); }
      const partBuf = Buffer.concat(chunks);
      const tmpDir = path.join(UPLOADS_DIR, '.chunks', uploadId);
      fs.mkdirSync(tmpDir, { recursive: true });
      const partFile = path.join(tmpDir, `${String(index).padStart(5, '0')}.part`);
      const prevSize = fs.existsSync(partFile) ? fs.statSync(partFile).size : 0;
      if (dirTotalBytes(tmpDir) - prevSize + partBuf.length > MAX_UPLOAD_BYTES) { fs.rmSync(tmpDir, { recursive: true, force: true }); sendJson(res, 413, { ok: false, error: 'Max 80MB per file' }); return; }
      fs.writeFileSync(partFile, partBuf);
      if (index + 1 < total) { sendJson(res, 200, { ok: true, index, received: chunkSize }); return; }
      const safeName = sanitizeFilename(safeDecodeURIComponent(rawName, rawName));
      const day = new Date().toISOString().slice(0, 10);
      const dayDir = path.join(UPLOADS_DIR, day); fs.mkdirSync(dayDir, { recursive: true });
      const uniqueName = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}-${safeName}`;
      const destPath = path.join(dayDir, uniqueName);
      let totalBytes = 0; const ws = fs.createWriteStream(destPath);
      try {
        for (let i = 0; i < total; i++) {
          const data = fs.readFileSync(path.join(tmpDir, `${String(i).padStart(5, '0')}.part`));
          totalBytes += data.length;
          if (totalBytes > MAX_UPLOAD_BYTES) throw new Error('Max 80MB per file');
          if (!ws.write(data)) await new Promise((r) => ws.once('drain', r));
        }
        await new Promise((resolve, reject) => { ws.end(); ws.on('finish', resolve); ws.on('error', reject); });
      } catch (err) {
        ws.destroy(); try { fs.unlinkSync(destPath); } catch {} fs.rmSync(tmpDir, { recursive: true, force: true });
        sendJson(res, 400, { ok: false, error: String(err?.message || err) }); return;
      }
      fs.rmSync(tmpDir, { recursive: true, force: true });
      sendJson(res, 200, { ok: true, file: { id: uniqueName, name: safeName, size: totalBytes, mime, isImage: isImageMimeOrExt(mime, safeName), url: `uploads/${day}/${encodeURIComponent(uniqueName)}`, absPath: destPath } });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/chat') {
      if (activeRun || startingRun) { sendJson(res, 409, { ok: false, error: 'Task already running; enqueue instead' }); return; }
      startingRun = true;
      let body;
      try { body = await readJsonBody(req); } catch (err) { startingRun = false; throw err; }
      try {
        let session = store.sessions.find((s) => s.id === body.sessionId);
        const adpId = body.adapter ? getAdapter(body.adapter).id : (session?.adapter || store.defaultAdapter || CONFIG.adapter);
        const model = validateModelId(body.model, session?.model || store.defaultModel || getAdapter(adpId).defaultModel);
        if (!session) {
          session = { id: 's_' + Date.now().toString(36) + '_' + crypto.randomBytes(3).toString('hex'), title: 'New Chat', adapter: adpId, model, pinned: false, agyConversationId: '', createdAt: Date.now(), updatedAt: Date.now(), messages: [] };
          store.sessions.unshift(session);
        } else {
          if (body.adapter && (session.adapter || ACTIVE_ADAPTER.id) !== adpId) {
            session.adapter = adpId;
            session.agyConversationId = '';
          }
          session.model = model;
        }
        store.defaultAdapter = adpId;
        store.defaultModel = model;
        const text = String(body.text || '').trim();
        const attachments = sanitizeAttachments(body.attachments);
        if (!text && !attachments.length) { sendJson(res, 400, { ok: false, error: 'Empty message' }); return; }
        if (session.messages.length === 0 || session.title === '新对话' || session.title === 'New Chat') {
          session.title = (text || (attachments[0] ? `Attachment: ${attachments[0].name}` : 'New Chat')).replace(/\s+/g, ' ').slice(0, 28);
        }
        const userMsg = { id: 'm_' + Date.now().toString(36) + '_u', role: 'user', text, attachments, createdAt: Date.now() };
        const assistantMsg = { id: 'm_' + Date.now().toString(36) + '_a', role: 'assistant', model, text: '', tools: [], planSteps: [], touchedFiles: [], status: 'running', createdAt: Date.now() };
        session.messages.push(userMsg, assistantMsg); session.updatedAt = Date.now(); saveStoreNow();
        res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'Connection': 'keep-alive', 'X-Accel-Buffering': 'no' });
        const run = startAgentRun(session, userMsg, assistantMsg, model);
        run.clients.add(res);
        res.write(`data: ${JSON.stringify({ type: 'started', sessionId: session.id, session: { id: session.id, title: session.title, adapter: session.adapter, model: session.model, pinned: Boolean(session.pinned) }, userMsg, assistantMsg })}\n\n`);
        req.on('close', () => run.clients.delete(res));
        return;
      } finally { startingRun = false; }
    }

    if (req.method === 'GET' && pathname === '/api/stream') {
      if (!activeRun) { sendJson(res, 200, { ok: true, active: false, queue: getQueueSummary() }); return; }
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'Connection': 'keep-alive', 'X-Accel-Buffering': 'no' });
      const run = activeRun;
      const msg = store.sessions.find((s) => s.id === run.sessionId)?.messages.find((m) => m.id === run.msgId);
      const afterRaw = String(urlObj.searchParams.get('after') || req.headers['last-event-id'] || '').trim();
      const parts = afterRaw.split(':');
      const canReplay = parts.length === 3
        && parts[0] === SERVER_BOOT_ID
        && parts[1] === run.runId
        && Number.isFinite(Number(parts[2]));
      const afterSeq = canReplay ? Number(parts[2]) : -1;
      const oldestSeq = run.eventLog.length ? run.eventLog[0].seq : run.seq + 1;
      run.clients.add(res);
      const backlog = run.seq - afterSeq;
      if (canReplay && afterSeq >= 0 && backlog <= 40 && (afterSeq === run.seq || oldestSeq <= afterSeq + 1)) {
        res.write(`data: ${JSON.stringify({ type: 'resumed', sessionId: run.sessionId, runId: run.runId, fromSeq: afterSeq, latestSeq: run.seq, queue: getQueueSummary(), pendingPermissions: getPublicPendingPermissions(), phase: run.phase || '', phaseLabel: run.phaseLabel || '', permissionMode: store.permissionMode || 'auto' })}\n\n`);
        for (const item of run.eventLog) {
          if (item.seq > afterSeq) {
            res.write(`id: ${item.eventId}\ndata: ${JSON.stringify(item.eventObj)}\n\n`);
          }
        }
      } else {
        const curId = `${SERVER_BOOT_ID}:${run.runId}:${run.seq}`;
        res.write(`id: ${curId}\ndata: ${JSON.stringify({ type: 'snapshot', sessionId: run.sessionId, message: msg, queue: getQueueSummary(), pendingPermissions: getPublicPendingPermissions(), phase: run.phase || '', phaseLabel: run.phaseLabel || '', permissionMode: store.permissionMode || 'auto' })}\n\n`);
      }
      req.on('close', () => run.clients.delete(res));
      return;
    }

    if (req.method === 'GET' && pathname === '/api/tool-output') {
      const key = String(urlObj.searchParams.get('key') || '').trim();
      if (!/^[a-zA-Z0-9_-]{8,80}$/.test(key)) {
        sendJson(res, 400, { ok: false, error: 'Invalid tool output key' });
        return;
      }
      const fp = path.join(TOOL_OUTPUTS_DIR, `${key}.txt`);
      if (!fs.existsSync(fp)) {
        sendJson(res, 404, { ok: false, error: 'Full output not found or already pruned' });
        return;
      }
      const content = fs.readFileSync(fp, 'utf8');
      sendJson(res, 200, { ok: true, key, content, chars: content.length });
      return;
    }

    if (req.method === 'GET' && pathname === '/api/checkpoint/diff') {
      const runId = String(urlObj.searchParams.get('runId') || '').trim();
      const found = findCheckpointByRunId(runId);
      if (!found) {
        sendJson(res, 404, { ok: false, error: 'Turn checkpoint not found' });
        return;
      }
      const ck = found.checkpoint;
      try {
        let diff = gitRun(ck.repoRoot, ['diff', '--no-color', ck.preRef, ck.postRef], { timeout: 6000, maxBuffer: 2 * 1024 * 1024 });
        const truncated = diff.length > 256 * 1024;
        if (truncated) diff = diff.slice(0, 256 * 1024) + '\n\n... [Diff exceeded 256KB and was truncated]';
        sendJson(res, 200, { ok: true, checkpoint: ck, diff, truncated });
      } catch (e) {
        sendJson(res, 500, { ok: false, error: `Failed to read checkpoint diff: ${e?.message || e}` });
      }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/checkpoint/restore') {
      if (activeRun) {
        sendJson(res, 409, { ok: false, error: 'A task is currently running; wait or stop before restoring' });
        return;
      }
      const body = await readJsonBody(req);
      const runId = String(body.runId || '').trim();
      const found = findCheckpointByRunId(runId);
      if (!found) {
        sendJson(res, 404, { ok: false, error: 'Turn checkpoint not found' });
        return;
      }
      const ck = found.checkpoint;
      try {
        const safetyRef = `refs/pocket-agent-checkpoints/${runId}/before-restore-${Date.now()}`;
        captureHiddenGitRef(ck.repoRoot, safetyRef, `safety before restore ${runId}`);
        const nsRaw = gitRun(ck.repoRoot, ['diff', '--name-status', '-z', ck.preRef, ck.postRef], { timeout: 5000 });
        const tokens = nsRaw.split('\0').filter((x) => x.length > 0);
        const toCheckout = [];
        const toDelete = [];
        for (let i = 0; i < tokens.length; ) {
          const st = tokens[i++];
          if (st.startsWith('R') || st.startsWith('C')) {
            const oldP = tokens[i++];
            const newP = tokens[i++];
            if (oldP) toCheckout.push(oldP);
            if (newP) toDelete.push(newP);
          } else {
            const pth = tokens[i++];
            if (!pth) continue;
            if (st === 'A') toDelete.push(pth);
            else toCheckout.push(pth);
          }
        }
        if (toCheckout.length) {
          gitRun(ck.repoRoot, ['checkout', ck.preRef, '--', ...toCheckout], { timeout: 6000 });
        }
        for (const rel of toDelete) {
          const abs = path.resolve(ck.repoRoot, rel);
          if (abs.startsWith(path.resolve(ck.repoRoot) + path.sep) && fs.existsSync(abs)) {
            fs.rmSync(abs, { force: true, recursive: true });
          }
        }
        ck.restoredAt = Date.now();
        ck.safetyRef = safetyRef;
        saveStoreNow();
        sendJson(res, 200, {
          ok: true,
          restoredCount: toCheckout.length + toDelete.length,
          checkedOut: toCheckout.length,
          removed: toDelete.length,
          safetyRef,
        });
      } catch (e) {
        sendJson(res, 500, { ok: false, error: `Checkpoint restore failed: ${e?.message || e}` });
      }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/permission/respond') {
      const body = await readJsonBody(req);
      const requestId = String(body.requestId || '').trim();
      if (!requestId) {
        sendJson(res, 400, { ok: false, error: 'Missing requestId' });
        return;
      }
      const result = resolvePendingPermission(requestId, {
        optionId: String(body.optionId || ''),
        allowSession: Boolean(body.allowSession),
        cancel: Boolean(body.cancel),
      });
      sendJson(res, result.ok ? 200 : 404, result);
      return;
    }

    if (req.method === 'POST' && pathname === '/api/permission/mode') {
      const body = await readJsonBody(req);
      const nextMode = body.mode === 'supervised' ? 'supervised' : 'auto';
      store.permissionMode = nextMode;
      saveStoreNow();
      if (nextMode === 'auto') autoFlushSessionPermissions('');
      if (activeRun) broadcastEvent(activeRun, { type: 'permission_mode', mode: nextMode });
      sendJson(res, 200, { ok: true, mode: nextMode });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/acp/restart') {
      if (activeRun) {
        sendJson(res, 409, { ok: false, error: 'A task is running; wait or stop before restarting ACP daemon' });
        return;
      }
      try {
        acpDaemon.stop();
        await acpDaemon.ensureReady();
        sendJson(res, 200, { ok: true, acpReady: acpDaemon.isReady(), version: acpDaemon.agentInfo?.version || '' });
      } catch (e) {
        sendJson(res, 500, { ok: false, error: String(e?.message || e) });
      }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/stop') {
      sendJson(res, 200, { ok: true, stopped: activeRun ? stopRunSafely(activeRun) : false });
      return;
    }

    // Live Browser (CDP)
    if (req.method === 'GET' && pathname === '/api/browser/status') {
      try {
        const version = await cdpFetchJson('/json/version');
        const pages = await listBrowserPages();
        sendJson(res, 200, { ok: true, connected: true, browser: version.Browser || 'Chromium', tabs: pages.map(({ id, title, url }) => ({ id, title, url })) });
      } catch (err) { sendJson(res, 200, { ok: true, connected: false, error: String(err?.message || err), tabs: [] }); }
      return;
    }
    if (req.method === 'POST' && pathname === '/api/browser/screenshot') {
      const body = await readJsonBody(req);
      try {
        const { target, pages } = await resolveBrowserTarget(body.targetId);
        const shot = await capturePageState(target, body.quality);
        sendJson(res, 200, { ok: true, ...shot, tabs: pages.map(({ id, title, url }) => ({ id, title, url })) });
      } catch (err) { sendJson(res, 502, { ok: false, error: String(err?.message || err) }); }
      return;
    }
    if (req.method === 'POST' && pathname === '/api/browser/whep') {
      if (!CONFIG.go2rtcUrl) { sendJson(res, 404, { ok: false, error: 'go2rtc not configured' }); return; }
      const stream = urlObj.searchParams.get('stream') === 'chrome_hd' ? 'chrome_hd' : 'chrome';
      const chunks = []; let total = 0;
      for await (const c of req) { total += c.length; if (total > 256 * 1024) { sendJson(res, 413, { ok: false, error: 'SDP too large' }); return; } chunks.push(c); }
      try {
        const upResp = await fetch(CONFIG.go2rtcUrl.replace(/\/+$/, '') + `/api/webrtc?src=${encodeURIComponent(stream)}`, {
          method: 'POST', headers: { 'Content-Type': 'application/sdp' }, body: Buffer.concat(chunks).toString('utf8'), signal: AbortSignal.timeout(10000),
        });
        res.writeHead(upResp.status, { 'Content-Type': upResp.headers.get('content-type') || 'application/sdp', 'Cache-Control': 'no-store' });
        res.end(await upResp.text());
      } catch (err) { sendJson(res, 502, { ok: false, error: String(err?.message || err) }); }
      return;
    }
    if (req.method === 'GET' && pathname === '/api/browser/mp4') {
      if (!CONFIG.go2rtcUrl) { sendJson(res, 404, { ok: false, error: 'go2rtc not configured' }); return; }
      const stream = urlObj.searchParams.get('stream') === 'chrome_hd' ? 'chrome_hd' : 'chrome';
      const upReq = http.request(new URL(CONFIG.go2rtcUrl.replace(/\/+$/, '') + `/api/stream.mp4?src=${encodeURIComponent(stream)}`), { method: 'GET' }, (upRes) => {
        res.writeHead(upRes.statusCode || 200, { 'Content-Type': upRes.headers['content-type'] || 'video/mp4', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
        upRes.pipe(res);
      });
      upReq.on('error', () => { if (!res.headersSent) sendJson(res, 502, { ok: false, error: 'Stream error' }); else try { res.end(); } catch {} });
      req.on('close', () => { try { upReq.destroy(); } catch {} });
      upReq.end();
      return;
    }
    if (req.method === 'GET' && pathname === '/api/browser/stream') {
      const reqTargetId = urlObj.searchParams.get('targetId') || '';
      const quality = Math.max(35, Math.min(88, Number(urlObj.searchParams.get('quality') || 52)));
      const maxWidth = quality <= 55 ? 1080 : (quality <= 70 ? 1280 : 1440);
      const maxHeight = quality <= 55 ? 720 : (quality <= 70 ? 860 : 960);
      let resolved;
      try { resolved = await resolveBrowserTarget(reqTargetId); }
      catch (err) { sendJson(res, 502, { ok: false, error: String(err?.message || err) }); return; }
      const { target, pages } = resolved;
      if (!target.wsUrl) { sendJson(res, 502, { ok: false, error: 'Target tab lacks debugger WS' }); return; }
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'Connection': 'keep-alive', 'X-Accel-Buffering': 'no' });
      const streamId = 'br_' + Date.now().toString(36) + '_' + crypto.randomBytes(3).toString('hex');
      const ws = new WebSocket(target.wsUrl);
      let cdpId = 1; let closed = false; let metaReqId = -1; let initShotId = -1;
      let lastFrameSentAt = 0; let pendingFrame = null; let flushTimer = null;
      let lastMeta = { title: target.title, url: target.url, width: 1440, height: 900, scrollY: 0, scrollHeight: 900 };
      const sendSse = (obj) => { if (!closed) try { res.write(`data: ${JSON.stringify(obj)}\n\n`); } catch { cleanup(); } };
      const flushLatestFrame = () => {
        flushTimer = null;
        if (closed || !pendingFrame) return;
        if (res.writableLength > 98304) { flushTimer = setTimeout(flushLatestFrame, 60); return; }
        const f = pendingFrame; pendingFrame = null; lastFrameSentAt = Date.now(); sendSse(f);
      };
      const pushFrameZeroLag = (data) => {
        const now = Date.now();
        const frameObj = { type: 'frame', data, meta: lastMeta, ts: now };
        if (res.writableLength > 65536 || (now - lastFrameSentAt) < 55) {
          pendingFrame = frameObj;
          if (!flushTimer) flushTimer = setTimeout(flushLatestFrame, 60);
          return;
        }
        pendingFrame = null; if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
        lastFrameSentAt = now; sendSse(frameObj);
      };
      const sendCdp = (method, params = {}) => { if (closed || ws.readyState !== WebSocket.OPEN) return -1; const id = cdpId++; try { ws.send(JSON.stringify({ id, method, params })); return id; } catch { return -1; } };
      const requestMeta = () => {
        const expr = `JSON.stringify({title:document.title||'',url:location.href||'',width:window.innerWidth||1440,height:window.innerHeight||900,scrollY:Math.round(window.scrollY||0),scrollHeight:Math.round(document.documentElement?.scrollHeight||900)})`;
        metaReqId = sendCdp('Runtime.evaluate', { expression: expr, returnByValue: true });
      };
      const cleanup = () => {
        if (closed) return; closed = true;
        clearInterval(metaTimer); clearInterval(pingTimer);
        if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
        liveTakeovers.delete(streamId);
        try { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ id: cdpId++, method: 'Page.stopScreencast', params: {} })); ws.close(); } catch {}
        try { res.end(); } catch {}
      };
      liveTakeovers.set(streamId, { streamId, targetId: target.id, ws, sendCdp, close: cleanup });
      const metaTimer = setInterval(async () => {
        if (closed) return;
        requestMeta();
        try { const curPages = await listBrowserPages(); sendSse({ type: 'tabs', tabs: curPages.map(({ id, title, url }) => ({ id, title, url })) }); } catch {}
      }, 2500);
      const pingTimer = setInterval(() => { if (!closed) try { res.write(': ping\n\n'); } catch { cleanup(); } }, 15000);
      ws.addEventListener('open', () => {
        sendCdp('Page.enable'); requestMeta();
        initShotId = sendCdp('Page.captureScreenshot', { format: 'jpeg', quality });
        sendCdp('Page.startScreencast', { format: 'jpeg', quality, maxWidth, maxHeight, everyNthFrame: 1 });
        sendSse({ type: 'ready', streamId, targetId: target.id, tabs: pages.map(({ id, title, url }) => ({ id, title, url })) });
      });
      ws.addEventListener('message', (ev) => {
        if (closed) return;
        let msg; try { msg = JSON.parse(String(ev.data)); } catch { return; }
        if (msg.method === 'Page.screencastFrame' && msg.params) {
          const p = msg.params;
          sendCdp('Page.screencastFrameAck', { sessionId: p.sessionId });
          if (p.metadata) {
            if (p.metadata.deviceWidth) lastMeta.width = Math.round(p.metadata.deviceWidth);
            if (p.metadata.deviceHeight) lastMeta.height = Math.round(p.metadata.deviceHeight);
            if (typeof p.metadata.scrollOffsetY === 'number') lastMeta.scrollY = Math.round(p.metadata.scrollOffsetY);
          }
          pushFrameZeroLag(p.data);
          return;
        }
        if (msg.method === 'Page.frameNavigated' || msg.method === 'Page.navigatedWithinDocument') { requestMeta(); return; }
        if (msg.id === initShotId && msg.result?.data) { pushFrameZeroLag(msg.result.data); return; }
        if (msg.id === metaReqId && msg.result?.result?.value) {
          try { lastMeta = { ...lastMeta, ...JSON.parse(msg.result.result.value) }; sendSse({ type: 'meta', meta: lastMeta }); } catch {}
        }
      });
      ws.addEventListener('error', () => { sendSse({ type: 'error', error: 'CDP stream error' }); cleanup(); });
      ws.addEventListener('close', cleanup);
      req.on('close', cleanup);
      return;
    }
    if (req.method === 'POST' && pathname === '/api/browser/input') {
      const body = await readJsonBody(req);
      const events = Array.isArray(body.events) ? body.events : [body];
      const cmds = [];
      for (const ev of events.slice(0, 40)) {
        for (const c of buildInputCdpCommands(ev)) cmds.push(c);
      }
      if (!cmds.length) { sendJson(res, 400, { ok: false, error: 'Invalid input event' }); return; }
      const session = body.streamId ? liveTakeovers.get(String(body.streamId)) : null;
      if (session && session.ws.readyState === WebSocket.OPEN) {
        for (const c of cmds) session.sendCdp(c.method, c.params);
        sendJson(res, 200, { ok: true, fast: true, count: cmds.length });
        return;
      }
      try {
        const { target } = await resolveBrowserTarget(body.targetId);
        await cdpRunBatch(target.wsUrl, cmds, 6000);
        sendJson(res, 200, { ok: true, fast: false, count: cmds.length });
      } catch (err) { sendJson(res, 502, { ok: false, error: String(err?.message || err) }); }
      return;
    }
    if (req.method === 'POST' && pathname === '/api/browser/navigate') {
      const body = await readJsonBody(req);
      let url = String(body.url || '').trim();
      if (!url) { sendJson(res, 400, { ok: false, error: 'Missing URL' }); return; }
      if (!/^https?:\/\//i.test(url)) {
        if (/^[a-z]+:/i.test(url)) { sendJson(res, 400, { ok: false, error: 'Only http/https allowed' }); return; }
        url = 'https://' + url;
      }
      try {
        const { target } = await resolveBrowserTarget(body.targetId);
        await cdpRunBatch(target.wsUrl, [{ method: 'Page.enable' }, { method: 'Page.navigate', params: { url } }, { waitMs: 900 }], 12000);
        const pages = await listBrowserPages();
        const refreshed = pages.find((p) => p.id === target.id) || target;
        sendJson(res, 200, { ok: true, ...(await capturePageState(refreshed, body.quality)), tabs: pages.map(({ id, title, url: u }) => ({ id, title, url: u })) });
      } catch (err) { sendJson(res, 502, { ok: false, error: String(err?.message || err) }); }
      return;
    }
    if (req.method === 'POST' && pathname === '/api/browser/tab') {
      const body = await readJsonBody(req);
      const action = String(body.action || '');
      try {
        if (action === 'new') {
          let targetUrl = String(body.url || 'about:blank').trim();
          if (targetUrl !== 'about:blank' && !/^https?:\/\//i.test(targetUrl)) targetUrl = 'https://' + targetUrl;
          let created = null;
          try { created = await cdpFetchJson(`/json/new?${encodeURIComponent(targetUrl)}`, 'PUT'); }
          catch {
            const ver = await cdpFetchJson('/json/version');
            const [resCreate] = await cdpRunBatch(ver.webSocketDebuggerUrl, [{ method: 'Target.createTarget', params: { url: targetUrl } }]);
            created = { id: resCreate?.targetId };
          }
          const pages = await listBrowserPages();
          const nt = pages.find((p) => p.id === created?.id) || pages[pages.length - 1];
          sendJson(res, 200, { ok: true, ...(nt ? await capturePageState(nt, body.quality) : {}), tabs: pages.map(({ id, title, url }) => ({ id, title, url })) });
          return;
        }
        if (action === 'close' && body.targetId) {
          await cdpFetchJson(`/json/close/${encodeURIComponent(body.targetId)}`, 'GET').catch(() => {});
          const pages = await listBrowserPages();
          sendJson(res, 200, { ok: true, ...(pages[0] ? await capturePageState(pages[0], body.quality) : { targetId: '', imageBase64: '', meta: {} }), tabs: pages.map(({ id, title, url }) => ({ id, title, url })) });
          return;
        }
        const { target } = await resolveBrowserTarget(body.targetId);
        if (action === 'activate') await cdpFetchJson(`/json/activate/${encodeURIComponent(target.id)}`, 'GET').catch(() => {});
        else if (action === 'reload') await cdpRunBatch(target.wsUrl, [{ method: 'Page.reload' }, { waitMs: 700 }]);
        else if (action === 'back' || action === 'forward') {
          const [hist] = await cdpRunBatch(target.wsUrl, [{ method: 'Page.getNavigationHistory' }]);
          const entries = Array.isArray(hist?.entries) ? hist.entries : [];
          const nextIdx = (Number(hist?.currentIndex ?? 0)) + (action === 'back' ? -1 : 1);
          if (entries[nextIdx]) await cdpRunBatch(target.wsUrl, [{ method: 'Page.navigateToHistoryEntry', params: { entryId: entries[nextIdx].id } }, { waitMs: 650 }]);
        }
        const pages = await listBrowserPages();
        const refreshed = pages.find((p) => p.id === target.id) || target;
        sendJson(res, 200, { ok: true, ...(await capturePageState(refreshed, body.quality)), tabs: pages.map(({ id, title, url }) => ({ id, title, url })) });
      } catch (err) { sendJson(res, 502, { ok: false, error: String(err?.message || err) }); }
      return;
    }
    if (req.method === 'POST' && pathname === '/api/browser/interact') {
      const body = await readJsonBody(req);
      const action = String(body.action || '');
      try {
        const { target } = await resolveBrowserTarget(body.targetId);
        const cmds = [];
        if (action === 'click') {
          const x = Math.max(0, Math.round(Number(body.x || 0))); const y = Math.max(0, Math.round(Number(body.y || 0)));
          cmds.push({ method: 'Input.dispatchMouseEvent', params: { type: 'mouseMoved', x, y } }, { method: 'Input.dispatchMouseEvent', params: { type: 'mousePressed', x, y, button: 'left', clickCount: 1 } }, { method: 'Input.dispatchMouseEvent', params: { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 } }, { waitMs: 450 });
        } else if (action === 'scroll') {
          cmds.push({ method: 'Input.dispatchMouseEvent', params: { type: 'mouseWheel', x: 720, y: 450, deltaX: 0, deltaY: Math.round(Number(body.deltaY || 450)) } }, { waitMs: 250 });
        } else if (action === 'type') {
          if (body.text) cmds.push({ method: 'Input.insertText', params: { text: String(body.text) } });
          if (body.pressEnter) cmds.push({ method: 'Input.dispatchKeyEvent', params: { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 } }, { method: 'Input.dispatchKeyEvent', params: { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 } }, { waitMs: 550 });
          else cmds.push({ waitMs: 200 });
        } else if (action === 'key') {
          const key = String(body.key || 'Enter');
          const vk = ({ Enter: 13, Escape: 27, Backspace: 8, Tab: 9, ArrowDown: 40, ArrowUp: 38 })[key] || 0;
          cmds.push({ method: 'Input.dispatchKeyEvent', params: { type: 'keyDown', key, code: key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk } }, { method: 'Input.dispatchKeyEvent', params: { type: 'keyUp', key, code: key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk } }, { waitMs: 300 });
        } else { sendJson(res, 400, { ok: false, error: 'Unsupported interaction' }); return; }
        await cdpRunBatch(target.wsUrl, cmds, 10000);
        const pages = await listBrowserPages();
        const refreshed = pages.find((p) => p.id === target.id) || target;
        sendJson(res, 200, { ok: true, ...(await capturePageState(refreshed, body.quality)), tabs: pages.map(({ id, title, url }) => ({ id, title, url })) });
      } catch (err) { sendJson(res, 502, { ok: false, error: String(err?.message || err) }); }
      return;
    }

    // Files & Artifacts Workbench
    if (req.method === 'GET' && pathname.startsWith('/api/files/session/')) {
      const sid = safeDecodeURIComponent(pathname.slice('/api/files/session/'.length));
      const session = store.sessions.find((s) => s.id === sid);
      sendJson(res, 200, session ? { ok: true, ...collectSessionFiles(session) } : { ok: true, attachments: [], touchedFiles: [], artifacts: [] });
      return;
    }
    if (req.method === 'GET' && pathname === '/api/files/list') {
      const rootId = String(urlObj.searchParams.get('root') || 'uploads');
      const sub = String(urlObj.searchParams.get('sub') || '');
      const resolved = resolveAllowedFile(rootId, sub, '');
      if (resolved.error) { sendJson(res, resolved.status || 400, { ok: false, error: resolved.error }); return; }
      if (!fs.statSync(resolved.realPath).isDirectory()) { sendJson(res, 400, { ok: false, error: 'Not a directory' }); return; }
      const skipDirs = new Set(['node_modules', '.git', '__pycache__', '.chunks', '.venv']);
      const entries = [];
      for (const ent of fs.readdirSync(resolved.realPath, { withFileTypes: true })) {
        if (ent.name === '.' || ent.name === '..' || (ent.isDirectory() && skipDirs.has(ent.name))) continue;
        const full = path.join(resolved.realPath, ent.name);
        if (isSensitivePath(full)) continue;
        try {
          const st = fs.statSync(full);
          entries.push({ name: ent.name, isDir: st.isDirectory(), size: st.isDirectory() ? 0 : st.size, mtime: st.mtimeMs, sub: path.relative(resolved.root.realPath, full).split(path.sep).join('/'), absPath: full, isImage: !st.isDirectory() && isImageMimeOrExt('', ent.name) });
        } catch {}
      }
      entries.sort((a, b) => (a.isDir !== b.isDir ? (a.isDir ? -1 : 1) : b.mtime - a.mtime));
      const curSub = path.relative(resolved.root.realPath, resolved.realPath).split(path.sep).join('/');
      sendJson(res, 200, { ok: true, root: rootId, sub: curSub === '.' ? '' : curSub, entries: entries.slice(0, 300) });
      return;
    }
    if (req.method === 'GET' && pathname === '/api/files/view') {
      const rootId = urlObj.searchParams.get('root') || '';
      const sub = urlObj.searchParams.get('sub') || '';
      const abs = urlObj.searchParams.get('abs') || '';
      const resolved = resolveAllowedFile(rootId, sub, abs);
      if (resolved.error) { sendJson(res, resolved.status || 400, { ok: false, error: resolved.error }); return; }
      const st = fs.statSync(resolved.realPath);
      if (!st.isFile()) { sendJson(res, 400, { ok: false, error: 'Not a file' }); return; }
      const name = path.basename(resolved.realPath);
      const ext = path.extname(name).toLowerCase();
      const qs = abs ? `abs=${encodeURIComponent(resolved.realPath)}` : `root=${encodeURIComponent(rootId)}&sub=${encodeURIComponent(sub)}`;
      const downloadUrl = `./api/files/download?${qs}`;
      if (isImageMimeOrExt('', name) && ext !== '.svg') {
        sendJson(res, 200, { ok: true, kind: 'image', name, ext, size: st.size, mtime: st.mtimeMs, absPath: resolved.realPath, previewUrl: `./api/files/download?${qs}&inline=1`, downloadUrl });
        return;
      }
      if (TEXT_EXTS.has(ext) || st.size <= 32768) {
        const readLen = Math.min(st.size, MAX_PREVIEW_BYTES);
        const fd = fs.openSync(resolved.realPath, 'r');
        const buf = Buffer.alloc(readLen);
        fs.readSync(fd, buf, 0, readLen, 0); fs.closeSync(fd);
        if (!buf.subarray(0, Math.min(readLen, 2048)).includes(0)) {
          sendJson(res, 200, { ok: true, kind: 'text', name, ext, size: st.size, mtime: st.mtimeMs, absPath: resolved.realPath, truncated: st.size > MAX_PREVIEW_BYTES, content: buf.toString('utf8'), downloadUrl });
          return;
        }
      }
      sendJson(res, 200, { ok: true, kind: 'binary', name, ext, size: st.size, mtime: st.mtimeMs, absPath: resolved.realPath, downloadUrl });
      return;
    }
    if (req.method === 'GET' && pathname === '/api/files/download') {
      const resolved = resolveAllowedFile(urlObj.searchParams.get('root') || '', urlObj.searchParams.get('sub') || '', urlObj.searchParams.get('abs') || '');
      if (resolved.error) { sendJson(res, resolved.status || 400, { ok: false, error: resolved.error }); return; }
      const st = fs.statSync(resolved.realPath);
      if (!st.isFile()) { sendJson(res, 404, { ok: false, error: 'Not found' }); return; }
      const name = sanitizeFilename(path.basename(resolved.realPath));
      const ext = path.extname(name).toLowerCase();
      const safeInline = urlObj.searchParams.get('inline') === '1' && isImageMimeOrExt('', name) && ext !== '.svg';
      const headers = { 'Content-Type': safeInline ? (MIME_MAP[ext] || 'application/octet-stream') : 'application/octet-stream', 'Content-Length': String(st.size), 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" };
      if (!safeInline) headers['Content-Disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(name)}`;
      res.writeHead(200, headers);
      fs.createReadStream(resolved.realPath).pipe(res);
      return;
    }

    sendJson(res, 404, { ok: false, error: 'Not found' });
  } catch (err) {
    console.error('[server error]', err);
    if (!res.headersSent) sendJson(res, 500, { ok: false, error: String(err?.message || err) });
    else try { res.end(); } catch {}
  }
});

function writeWsTextFrame(socket, str) {
  if (!socket || socket.destroyed) return;
  const payload = Buffer.from(String(str), 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) header = Buffer.from([0x81, len]);
  else if (len < 65536) { header = Buffer.alloc(4); header[0] = 0x81; header[1] = 126; header.writeUInt16BE(len, 2); }
  else { header = Buffer.alloc(10); header[0] = 0x81; header[1] = 127; header.writeBigUInt64BE(BigInt(len), 2); }
  try { socket.write(Buffer.concat([header, payload])); } catch {}
}

function attachSimpleWsParser(socket, onText, onClose) {
  let buf = Buffer.alloc(0);
  socket.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 2) {
      const opcode = buf[0] & 0x0f;
      const masked = (buf[1] & 0x80) !== 0;
      let payloadLen = buf[1] & 0x7f;
      let offset = 2;
      if (payloadLen === 126) { if (buf.length < 4) return; payloadLen = buf.readUInt16BE(2); offset = 4; }
      else if (payloadLen === 127) { if (buf.length < 10) return; payloadLen = Number(buf.readBigUInt64BE(2)); offset = 10; }
      const maskLen = masked ? 4 : 0;
      if (payloadLen > 1024 * 1024) { socket.destroy(); return; }
      if (buf.length < offset + maskLen + payloadLen) return;
      let payload = buf.subarray(offset + maskLen, offset + maskLen + payloadLen);
      if (masked) {
        const mask = buf.subarray(offset, offset + 4);
        const unmasked = Buffer.allocUnsafe(payloadLen);
        for (let i = 0; i < payloadLen; i++) unmasked[i] = payload[i] ^ mask[i & 3];
        payload = unmasked;
      }
      buf = buf.subarray(offset + maskLen + payloadLen);
      if (opcode === 0x8) { try { socket.end(Buffer.from([0x88, 0x00])); } catch {} onClose(); return; }
      if (opcode === 0x9) { try { socket.write(Buffer.concat([Buffer.from([0x8a, Math.min(125, payload.length)]), payload.subarray(0, 125)])); } catch {} continue; }
      if (opcode === 0x1) onText(payload.toString('utf8'));
    }
  });
  socket.on('close', onClose);
  socket.on('error', onClose);
}

server.on('upgrade', async (req, socket, head) => {
  try {
    const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = urlObj.pathname.replace(/^\/(workbench|agy-v2|agy)(?=\/|$)/, '') || '/';
    if (!checkAuth(req, urlObj)) { socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n'); socket.destroy(); return; }

    if (pathname === '/ws/video' && CONFIG.go2rtcUrl) {
      const stream = urlObj.searchParams.get('stream') === 'chrome_hd' ? 'chrome_hd' : 'chrome';
      const upUrl = new URL(CONFIG.go2rtcUrl);
      const upSock = net.connect(Number(upUrl.port || 1984), upUrl.hostname, () => {
        upSock.write([`GET /api/ws?src=${encodeURIComponent(stream)} HTTP/1.1`, `Host: ${upUrl.host}`, 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Key: ${req.headers['sec-websocket-key'] || ''}`, `Sec-WebSocket-Version: ${req.headers['sec-websocket-version'] || '13'}`, '', ''].join('\r\n'));
        if (head && head.length) upSock.write(head);
        upSock.pipe(socket); socket.pipe(upSock);
      });
      const killBoth = () => { try { upSock.destroy(); } catch {} try { socket.destroy(); } catch {} };
      upSock.on('error', killBoth); socket.on('error', killBoth); upSock.on('close', killBoth); socket.on('close', killBoth);
      return;
    }

    if (pathname === '/ws/browser') {
      const wsKey = req.headers['sec-websocket-key'];
      if (!wsKey) { socket.destroy(); return; }
      let resolved;
      try { resolved = await resolveBrowserTarget(urlObj.searchParams.get('targetId') || ''); }
      catch { socket.write('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n'); socket.destroy(); return; }
      const { target, pages } = resolved;
      if (!target.wsUrl) { socket.write('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n'); socket.destroy(); return; }
      const accept = crypto.createHash('sha1').update(wsKey + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
      socket.write(['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Accept: ${accept}`, '', ''].join('\r\n'));
      const cdpWs = new WebSocket(target.wsUrl);
      let cdpId = 1; let closed = false; let metaReqId = -1;
      let lastMeta = { title: target.title, url: target.url, width: 1280, height: 800, scrollY: 0, scrollHeight: 800 };
      const sendCdp = (method, params = {}) => { if (closed || cdpWs.readyState !== WebSocket.OPEN) return -1; const id = cdpId++; try { cdpWs.send(JSON.stringify({ id, method, params })); return id; } catch { return -1; } };
      const requestMeta = () => { metaReqId = sendCdp('Runtime.evaluate', { expression: `JSON.stringify({title:document.title||'',url:location.href||'',width:window.innerWidth||1280,height:window.innerHeight||800,scrollY:Math.round(window.scrollY||0),scrollHeight:Math.round(document.documentElement?.scrollHeight||800)})`, returnByValue: true }); };
      const cleanup = () => { if (closed) return; closed = true; clearInterval(metaTimer); try { cdpWs.close(); } catch {} try { socket.destroy(); } catch {} };
      const metaTimer = setInterval(async () => {
        if (closed) return;
        requestMeta();
        try { const cur = await listBrowserPages(); writeWsTextFrame(socket, JSON.stringify({ type: 'tabs', tabs: cur.map(({ id, title, url }) => ({ id, title, url })) })); } catch {}
      }, 2500);
      cdpWs.addEventListener('open', () => { sendCdp('Page.enable'); requestMeta(); writeWsTextFrame(socket, JSON.stringify({ type: 'ready', targetId: target.id, tabs: pages.map(({ id, title, url }) => ({ id, title, url })) })); });
      cdpWs.addEventListener('message', (ev) => {
        if (closed) return;
        let msg; try { msg = JSON.parse(String(ev.data)); } catch { return; }
        if (msg.method === 'Page.frameNavigated' || msg.method === 'Page.navigatedWithinDocument') { requestMeta(); return; }
        if (msg.id === metaReqId && msg.result?.result?.value) { try { lastMeta = { ...lastMeta, ...JSON.parse(msg.result.result.value) }; writeWsTextFrame(socket, JSON.stringify({ type: 'meta', meta: lastMeta })); } catch {} }
      });
      cdpWs.addEventListener('close', cleanup); cdpWs.addEventListener('error', cleanup);
      attachSimpleWsParser(socket, (rawText) => {
        if (closed) return;
        let data; try { data = JSON.parse(rawText); } catch { return; }
        for (const ev of (Array.isArray(data.events) ? data.events : [data]).slice(0, 40)) {
          for (const c of buildInputCdpCommands(ev)) sendCdp(c.method, c.params);
        }
      }, cleanup);
      return;
    }
    socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n'); socket.destroy();
  } catch { try { socket.destroy(); } catch {} }
});

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  server.listen(PORT, HOST, () => {
    console.log(`[pocket-agent] listening on http://${HOST}:${PORT} (data=${DATA_DIR}, adapter=${CONFIG.adapter}, engine=${CONFIG.executionMode}, perm=${store.permissionMode || 'auto'})`);
    if (CONFIG.adapter === 'agy' && CONFIG.executionMode !== 'cli') {
      setTimeout(() => {
        acpDaemon.ensureReady().catch((err) => {
          console.warn('[acp warmup skipped]', err?.message || err);
        });
      }, 400).unref?.();
    }
  });
  const shutdown = () => {
    try { acpDaemon.stop(); } catch {}
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
