// 설정 — golden-book-factory
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.join(HERE, '..');
export const DATA_DIR = path.join(ROOT, 'data');
export const BOOKS_DIR = path.join(DATA_DIR, 'books');
try { process.loadEnvFile(path.join(ROOT, '.env')); } catch { /* */ }

const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');

export const MODELS = {
  'claude-sonnet-5': { label: 'Sonnet 5 (기본 · 절약 — 책 1권 ~$1~2)', inPerM: 3.0, outPerM: 15.0 },
  'claude-opus-5':   { label: 'Opus 5 (최고 품질 — 책 1권 ~$2~4)', inPerM: 5.0, outPerM: 25.0 },
};
export const DEFAULT_MODEL = 'claude-sonnet-5';

const DEFAULTS = { model: DEFAULT_MODEL, apiKey: '', author: '골든', dailyBudgetUsd: 2.5 };

function readJsonSafe(f, fb) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return fb; } }
export function getSettings() {
  const s = { ...DEFAULTS, ...readJsonSafe(SETTINGS_FILE, {}) };
  if (!s.apiKey && process.env.ANTHROPIC_API_KEY) s.apiKey = process.env.ANTHROPIC_API_KEY.trim();
  if (!MODELS[s.model]) s.model = DEFAULT_MODEL;
  return s;
}
export function saveSettings(patch) {
  const saved = readJsonSafe(SETTINGS_FILE, {});
  const next = { ...saved };
  for (const k of ['model', 'author', 'dailyBudgetUsd']) if (patch[k] !== undefined && patch[k] !== null && patch[k] !== '') next[k] = patch[k];
  if (typeof patch.apiKey === 'string' && patch.apiKey.length > 0) next.apiKey = patch.apiKey === '__CLEAR__' ? '' : patch.apiKey.trim();
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(next, null, 2), 'utf8');
  return getSettings();
}
export function maskKey(k) { return !k ? '' : k.length <= 12 ? k.slice(0, 3) + '***' : k.slice(0, 10) + '…' + k.slice(-4); }

// ── 일일 AI 예산 가드 — 자정(로컬) 리셋, 초과 시 호출 차단 (집필은 챕터 단위로 검사) ──
const SPEND_FILE = path.join(DATA_DIR, 'spend.json');
function todayStr() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function loadSpend() {
  try { const j = JSON.parse(fs.readFileSync(SPEND_FILE, 'utf8')); if (j.date === todayStr()) return j; } catch {}
  return { date: todayStr(), usd: 0 };
}
export function todaySpendUsd() { return +(loadSpend().usd || 0).toFixed(4); }
export function addSpend(usd) {
  const s = loadSpend();
  s.usd = +((s.usd || 0) + (Number(usd) || 0)).toFixed(4);
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(SPEND_FILE, JSON.stringify(s), 'utf8');
  return s.usd;
}
export function assertBudget(estUsd = 0.05) {
  const limit = Number(getSettings().dailyBudgetUsd) || 2.5;
  const spent = todaySpendUsd();
  if (spent + estUsd > limit) {
    throw new Error(`오늘 AI 예산($${limit}) 한도 — 현재 $${spent.toFixed(2)} 사용. 자정에 리셋되며, 더 쓰려면 ⚙설정에서 한도를 올리세요.`);
  }
}
export function estimateCostUsd(model, usage) {
  const p = MODELS[model] || MODELS[DEFAULT_MODEL];
  const inTok = (usage.input_tokens || 0) + (usage.cache_creation_input_tokens || 0) * 1.25 + (usage.cache_read_input_tokens || 0) * 0.1;
  return (inTok * p.inPerM + (usage.output_tokens || 0) * p.outPerM) / 1_000_000;
}
