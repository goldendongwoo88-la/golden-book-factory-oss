// 판매 장부 — 플랫폼 등록 상태 + 판매 기록 + 합계 (전수 기록 원칙)
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './config.js';

const FILE = path.join(DATA_DIR, 'revenue.json');
const PLATFORMS = ['kmong', 'upaper', 'ridi', 'direct'];
export const PLATFORM_LABELS = { kmong: '크몽', upaper: '유페이퍼(서점)', ridi: '리디/브런치', direct: '자체 판매' };

function load() { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return { registrations: {}, sales: [] }; } }
function save(d) { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(d, null, 2), 'utf8'); }

export function setRegistration(platform, patch) {
  if (!PLATFORMS.includes(platform)) throw new Error('알 수 없는 플랫폼');
  const d = load();
  const cur = d.registrations[platform] || {};
  d.registrations[platform] = {
    done: typeof patch.done === 'boolean' ? patch.done : (cur.done || false),
    priceKrw: patch.priceKrw !== undefined ? Math.max(0, Number(patch.priceKrw) || 0) : (cur.priceKrw || null),
    url: typeof patch.url === 'string' ? patch.url.slice(0, 300) : (cur.url || ''),
    ts: Date.now(),
  };
  save(d);
  return d.registrations;
}

export function addSale({ platform, qty, amountKrw, note, bookTitle }) {
  if (!PLATFORMS.includes(platform)) throw new Error('플랫폼을 선택하세요.');
  const q = Math.max(1, Math.round(Number(qty) || 1));
  const amt = Math.max(0, Number(amountKrw) || 0);
  const d = load();
  const row = {
    id: 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
    ts: Date.now(), platform, qty: q, amountKrw: amt,
    bookTitle: String(bookTitle || '').slice(0, 80),
    note: String(note || '').slice(0, 120),
  };
  d.sales.unshift(row);
  d.sales = d.sales.slice(0, 1000);
  save(d);
  return row;
}

export function summary() {
  const d = load();
  const byPlatform = {};
  let totalQty = 0, totalKrw = 0;
  for (const s of d.sales) {
    totalQty += s.qty; totalKrw += s.amountKrw;
    const b = byPlatform[s.platform] = byPlatform[s.platform] || { qty: 0, krw: 0 };
    b.qty += s.qty; b.krw += s.amountKrw;
  }
  return {
    registrations: d.registrations,
    sales: d.sales.slice(0, 30),
    totals: { qty: totalQty, krw: totalKrw, byPlatform },
    platforms: PLATFORMS.map(p => ({ id: p, label: PLATFORM_LABELS[p] })),
  };
}
