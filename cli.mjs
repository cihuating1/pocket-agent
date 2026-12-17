#!/usr/bin/env node
/**
 * PocketAgent Zero-Config Launcher
 * - Auto-detects installed agent CLIs (agy, claude, codex, gemini)
 * - Auto-generates a strong Console Token and config.local.json on first run
 * - Optional `--tunnel` flag spawns a Cloudflare Quick Tunnel for instant phone access (no VPS required!)
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import readline from 'node:readline/promises';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { listAdapters, getAdapter } from './adapters/index.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const args = new Set(process.argv.slice(2));

if (args.has('-h') || args.has('--help')) {
  console.log(`
PocketAgent — Zero-dependency mobile-first workbench for AI coding CLIs

Usage:
  node cli.mjs [options]

Options:
  --setup      Re-run interactive configuration wizard
  --tunnel     Expose locally via Cloudflare Quick Tunnel (requires cloudflared)
  --lan        Bind to 0.0.0.0 so phones on the same Wi-Fi/Tailscale can connect
  --port=NUM   Override listening port (default: 3296)
  -h, --help   Show this help message
`);
  process.exit(0);
}

function whichBin(bin) {
  const cmd = process.platform === 'win32' ? 'where' : 'which';
  const r = spawnSync(cmd, [bin], { encoding: 'utf8', shell: false });
  if (r.status === 0 && r.stdout.trim()) return r.stdout.trim().split(/\r?\n/)[0];
  return '';
}

function getLocalNetworkUrls(port) {
  const urls = [];
  const ifaces = os.networkInterfaces();
  for (const list of Object.values(ifaces)) {
    for (const info of list || []) {
      if (info.family === 'IPv4' && !info.internal) {
        urls.push(`http://${info.address}:${port}/`);
      }
    }
  }
  return urls;
}

function parsePortFlag() {
  for (const a of process.argv.slice(2)) {
    if (a.startsWith('--port=')) {
      const n = Number(a.slice('--port='.length));
      if (Number.isInteger(n) && n > 0 && n < 65536) return n;
    }
  }
  return null;
}

async function ensureConfig(cfgPath, forceSetup) {
  if (fs.existsSync(cfgPath) && !forceSetup) {
    try {
      return JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    } catch {}
  }

  const adapters = listAdapters();
  const detected = adapters.map((a) => ({ ...a, foundPath: whichBin(a.defaultBin) }));
  const firstFound = detected.find((a) => a.foundPath) || detected[0];

  console.log('\n🚀 PocketAgent — First-Run Setup\n');
  console.log('Detected CLI agents on this machine:');
  for (const a of detected) {
    console.log(`  ${a.foundPath ? '✓' : '·'} ${a.id.padEnd(7)} (${a.name}) ${a.foundPath ? '-> ' + a.foundPath : 'not found in PATH'}`);
  }

  let selectedAdapter = firstFound.id;
  let workdir = process.cwd();
  let port = parsePortFlag() || 3296;
  let cdpUrl = 'http://127.0.0.1:9222';

  if (process.stdin.isTTY && forceSetup) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    try {
      const aAns = (await rl.question(`\nDefault CLI adapter [${selectedAdapter}] (agy/claude/codex/gemini): `)).trim();
      if (aAns) selectedAdapter = getAdapter(aAns).id;
      const wAns = (await rl.question(`Workspace directory [${workdir}]: `)).trim();
      if (wAns) workdir = path.resolve(wAns);
      const pAns = (await rl.question(`Port [${port}]: `)).trim();
      if (pAns && Number(pAns) > 0) port = Number(pAns);
      const cAns = (await rl.question(`Chrome CDP URL (leave blank to disable) [${cdpUrl}]: `)).trim();
      cdpUrl = cAns || '';
    } finally {
      rl.close();
    }
  }

  const adp = getAdapter(selectedAdapter);
  const token = crypto.randomBytes(18).toString('base64url');
  const cfg = {
    port,
    host: args.has('--lan') ? '0.0.0.0' : '127.0.0.1',
    appTitle: 'PocketAgent',
    adapter: adp.id,
    cliBin: adp.defaultBin,
    workdir,
    addDirs: [],
    proxyUrl: '',
    consoleToken: token,
    cdpUrl,
    go2rtcUrl: '',
    iceServers: [],
    adapterBins: {},
    defaultModel: adp.defaultModel,
    fileRoots: [{ id: 'workspace', label: path.basename(workdir) || 'Workspace', path: workdir }],
    slashCommands: [
      { cmd: '/status', label: 'System Status', desc: 'Inspect host CPU, memory, and disk usage', prompt: 'Check the current host CPU, memory, and disk usage and summarize concisely.' },
      { cmd: '/compact', label: 'Compact Context', desc: 'Summarize and start a fresh session', action: 'compact' },
      { cmd: '/browser', label: 'Live Browser', desc: 'Open the live browser workbench', action: 'open_browser' },
      { cmd: '/files', label: 'Files & Artifacts', desc: 'Open workspace & session artifacts', action: 'open_files' },
    ],
  };

  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n', { mode: 0o600 });
  console.log(`\n✓ Created ${cfgPath}`);
  console.log(`✓ Default engine : ${adp.name} (${adp.id})`);
  console.log(`✓ Console Token  : ${token}\n`);
  return cfg;
}

async function main() {
  const isNpxCache = __dirname.includes('_npx') || __dirname.includes(`${path.sep}node_modules${path.sep}`);
  const defaultBaseDir = isNpxCache ? path.join(os.homedir(), '.pocket-agent') : __dirname;
  if (isNpxCache) fs.mkdirSync(defaultBaseDir, { recursive: true });
  const cfgPath = process.env.AGY_CONFIG_PATH || path.join(defaultBaseDir, 'config.local.json');
  const dataDir = process.env.AGY_DATA_DIR || path.join(defaultBaseDir, 'data');
  const cfg = await ensureConfig(cfgPath, args.has('--setup'));

  const port = parsePortFlag() || Number(process.env.AGY_WEB_PORT || cfg.port || 3296);
  const host = args.has('--lan') ? '0.0.0.0' : (process.env.AGY_WEB_HOST || cfg.host || '127.0.0.1');

  const env = {
    ...process.env,
    AGY_CONFIG_PATH: cfgPath,
    AGY_DATA_DIR: dataDir,
    AGY_WEB_PORT: String(port),
    AGY_WEB_HOST: host,
  };

  console.log(`PocketAgent starting on http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${port}/`);
  if (cfg.consoleToken) console.log(`Console Token: ${cfg.consoleToken}`);
  if (host === '0.0.0.0') {
    const lanUrls = getLocalNetworkUrls(port);
    if (lanUrls.length) console.log(`LAN / Tailscale URLs:\n  ${lanUrls.join('\n  ')}`);
  }

  const children = [];
  const serverProc = spawn(process.execPath, [path.join(__dirname, 'server.mjs')], {
    env,
    stdio: 'inherit',
  });
  children.push(serverProc);

  if (args.has('--tunnel')) {
    const cfBin = whichBin('cloudflared');
    if (!cfBin) {
      console.error('\n[tunnel] cloudflared not found in PATH. Install it from https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/ or use Tailscale.\n');
    } else {
      console.log('\n[tunnel] Starting Cloudflare Quick Tunnel…');
      const tun = spawn(cfBin, ['tunnel', '--url', `http://127.0.0.1:${port}`], {
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      children.push(tun);
      let printed = false;
      const onChunk = (buf) => {
        const s = buf.toString('utf8');
        const m = s.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
        if (m && !printed) {
          printed = true;
          console.log(`\n🌐 Public Mobile URL (Cloudflare Quick Tunnel):\n   ${m[0]}/\n   Token: ${cfg.consoleToken || '(set in config.local.json)'}\n`);
        }
      };
      tun.stdout.on('data', onChunk);
      tun.stderr.on('data', onChunk);
    }
  }

  const shutdown = () => {
    for (const c of children) { try { c.kill('SIGTERM'); } catch {} }
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  serverProc.on('exit', (code) => {
    for (const c of children) { if (c !== serverProc) try { c.kill('SIGTERM'); } catch {} }
    process.exit(code ?? 0);
  });
}

main().catch((err) => {
  console.error('[pocket-agent error]', err?.message || err);
  process.exit(1);
});
