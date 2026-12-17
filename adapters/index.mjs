import { agyAdapter } from './agy.mjs';
import { claudeAdapter } from './claude.mjs';
import { codexAdapter } from './codex.mjs';
import { geminiAdapter } from './gemini.mjs';

export const ADAPTERS = {
  agy: agyAdapter,
  claude: claudeAdapter,
  codex: codexAdapter,
  gemini: geminiAdapter,
};

export function getAdapter(id) {
  const key = String(id || 'agy').toLowerCase().trim();
  return ADAPTERS[key] || agyAdapter;
}

export function listAdapters() {
  return Object.values(ADAPTERS).map((a) => ({
    id: a.id,
    label: a.label,
    defaultBin: a.defaultBin,
    defaultModel: a.defaultModel,
  }));
}
