// 골든 북 팩토리 — 로컬 서버 (포트 8487)
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getSettings, saveSettings, maskKey, MODELS, BOOKS_DIR, assertBudget, addSpend, todaySpendUsd } from './src/config.js';
import { makeClient, makeOutline, writeChapter, writeIntroOutro, defaultDisclaimer, newUsage, koError } from './src/book.js';
import { buildEpub, buildPrintHtml } from './src/epub.js';
import { legalCheck } from './src/legal.js';
import { makeSalesKit, templateKit, priceSuggestion, makePromoKit, templatePromo } from './src/saleskit.js';
import * as Revenue from './src/revenue.js';
import { listTemplateTypes, makeTemplateHtml, templateSalesInfo } from './src/template.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(HERE, 'public')));

const PORT = Number(process.env.PORT || 8487);
const HOST = process.env.HOST || '127.0.0.1';

app.get('/api/health', (req, res) => {
  const s = getSettings();
  res.json({ ok: true, hasKey: !!s.apiKey, model: s.model, author: s.author, models: Object.entries(MODELS).map(([id, m]) => ({ id, label: m.label })) });
});
app.get('/api/settings', (req, res) => {
  const s = getSettings();
  res.json({ model: s.model, author: s.author, dailyBudgetUsd: Number(s.dailyBudgetUsd) || 2.5, todaySpendUsd: todaySpendUsd(), apiKeyMasked: maskKey(s.apiKey), hasKey: !!s.apiKey });
});
app.post('/api/settings', (req, res) => {
  try { const s = saveSettings(req.body || {}); res.json({ ok: true, model: s.model, author: s.author, dailyBudgetUsd: Number(s.dailyBudgetUsd) || 2.5, todaySpendUsd: todaySpendUsd(), apiKeyMasked: maskKey(s.apiKey), hasKey: !!s.apiKey }); }
  catch (e) { res.status(400).json({ ok: false, error: e.message }); }
});

// ── 목차 ──
app.post('/api/outline', async (req, res) => {
  const client = makeClient();
  if (!client) return res.json({ ok: false, needKey: true, error: '전자책 집필은 AI 키가 필요합니다 (설정⚙).' });
  const usage = newUsage();
  try {
    assertBudget(0.05);
    const outline = await makeOutline(client, req.body || {}, usage);
    addSpend(usage.costUsd);
    res.json({ ok: true, outline, usage });
  } catch (e) { res.json({ ok: false, error: koError(e), usage }); }
});

// ── 집필 (SSE 진행) ──
let writing = false;
app.post('/api/write', async (req, res) => {
  const client = makeClient();
  if (!client) return res.status(400).json({ error: 'AI 키가 필요합니다.' });
  if (writing) return res.status(429).json({ error: '이미 집필 중입니다.' });
  const { outline } = req.body || {};
  if (!outline?.chapters?.length) return res.status(400).json({ error: '목차가 없습니다.' });
  writing = true;
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  const send = (o) => { try { res.write(`data: ${JSON.stringify(o)}\n\n`); } catch {} };
  const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch {} }, 15000);
  const usage = newUsage();
  try {
    const chapters = [];
    let prevSummary = '';
    let prevCost = 0;
    for (let i = 0; i < outline.chapters.length; i++) {
      assertBudget(0.15); // 챕터마다 검사 — 한도에 걸리면 여기까지 쓴 챕터는 화면에 남는다
      send({ type: 'progress', index: i, total: outline.chapters.length, label: outline.chapters[i].title, usage });
      const body = await writeChapter(client, { outline, index: i, prevSummary }, usage);
      addSpend(usage.costUsd - prevCost); prevCost = usage.costUsd;
      chapters.push({ title: outline.chapters[i].title, body });
      prevSummary = (prevSummary + ` [${i + 1}장] ` + body.slice(0, 200)).slice(-1200);
      send({ type: 'chapter', index: i, body, usage });
    }
    send({ type: 'progress', index: outline.chapters.length, total: outline.chapters.length, label: '서문·맺음말', usage });
    const { intro, outro } = await writeIntroOutro(client, { outline }, usage);
    addSpend(usage.costUsd - prevCost);
    send({ type: 'introoutro', intro, outro, usage });
    send({ type: 'done', usage });
  } catch (e) {
    send({ type: 'error', message: koError(e) });
    send({ type: 'done' });
  } finally {
    clearInterval(ping);
    writing = false;
    try { res.end(); } catch {}
  }
});

// ── 법률 검토 ──
app.post('/api/legal', (req, res) => {
  const { title = '', text = '', kind = 'invest' } = req.body || {};
  res.json({ ok: true, result: legalCheck({ title, body: text, kind }) });
});

// ── 내보내기 ──
app.post('/api/export/epub', (req, res) => {
  try {
    const buf = buildEpub(withDefaults(req.body));
    res.setHeader('Content-Type', 'application/epub+zip');
    res.setHeader('Content-Disposition', `attachment; filename="book.epub"`);
    res.send(buf);
  } catch (e) { res.status(400).json({ ok: false, error: e.message }); }
});
app.post('/api/export/html', (req, res) => {
  try {
    const html = buildPrintHtml(withDefaults(req.body));
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="book-print.html"`);
    res.send(html);
  } catch (e) { res.status(400).json({ ok: false, error: e.message }); }
});
function withDefaults(b) {
  const s = getSettings();
  return {
    title: b?.title || '제목 없음',
    author: b?.author || s.author,
    intro: b?.intro || '',
    chapters: (b?.chapters || []).filter(c => c?.title),
    outro: b?.outro || '',
    disclaimer: b?.disclaimer ?? defaultDisclaimer(),
  };
}

// ── 판매 키트 ──
app.post('/api/saleskit', async (req, res) => {
  const { outline, chapters, intro } = req.body || {};
  if (!outline?.chapters?.length || !chapters?.length) {
    return res.status(400).json({ ok: false, error: '집필이 끝난 책이 필요합니다.' });
  }
  const price = priceSuggestion({ chapters });
  const client = makeClient();
  const usage = newUsage();
  if (!client) return res.json({ ok: true, kit: templateKit({ outline, chapters }), price, engine: 'template', usage });
  try {
    assertBudget(0.08);
    const kit = await makeSalesKit(client, { outline, chapters, intro }, usage);
    addSpend(usage.costUsd);
    res.json({ ok: true, kit, price, engine: 'llm', usage });
  } catch (e) {
    res.json({ ok: true, kit: templateKit({ outline, chapters }), price, engine: 'template', usage, note: 'AI 실패로 템플릿 사용: ' + koError(e) });
  }
});

// 마케팅 부서: 홍보 문구 키트 (스레드 3종 + 블로그 서두 + 인스타 카드)
app.post('/api/promokit', async (req, res) => {
  const { outline, chapters } = req.body || {};
  if (!outline?.chapters?.length) return res.status(400).json({ ok: false, error: '목차가 필요합니다.' });
  const price = chapters?.length ? priceSuggestion({ chapters }) : null;
  const client = makeClient();
  const usage = newUsage();
  if (!client) return res.json({ ok: true, promo: templatePromo({ outline, price }), engine: 'template', usage });
  try {
    assertBudget(0.06);
    const promo = await makePromoKit(client, { outline, price }, usage);
    addSpend(usage.costUsd);
    res.json({ ok: true, promo, engine: 'llm', usage });
  } catch (e) {
    res.json({ ok: true, promo: templatePromo({ outline, price }), engine: 'template', usage, note: 'AI 실패로 템플릿 사용: ' + koError(e) });
  }
});

// 판매 장부
app.get('/api/revenue', (req, res) => {
  try { res.json({ ok: true, ...Revenue.summary() }); }
  catch (e) { res.json({ ok: false, error: e.message }); }
});
app.post('/api/revenue/registration', (req, res) => {
  try { res.json({ ok: true, registrations: Revenue.setRegistration(String(req.body?.platform || ''), req.body || {}) }); }
  catch (e) { res.status(400).json({ ok: false, error: e.message }); }
});
app.post('/api/revenue/sale', (req, res) => {
  try { res.json({ ok: true, row: Revenue.addSale(req.body || {}) }); }
  catch (e) { res.status(400).json({ ok: false, error: e.message }); }
});

// 맛보기 EPUB — 서문 + 1챕터 + 전체 목차 + 구매 안내
app.post('/api/export/sample', (req, res) => {
  try {
    const b = withDefaults(req.body);
    if (!b.chapters.length) throw new Error('챕터가 없습니다.');
    const toc = b.chapters.map((c, i) => `${i + 1}장. ${c.title}`).join('\n');
    const sample = {
      title: `${b.title} — 무료 맛보기`,
      author: b.author,
      intro: b.intro,
      chapters: [b.chapters[0]],
      outro: [
        `여기까지가 무료 맛보기입니다.`,
        ``,
        `전체판은 총 ${b.chapters.length}챕터로 구성되어 있습니다.`,
        ``,
        `[전체 차례]`,
        toc,
        ``,
        `전체판은 판매 페이지에서 만나보실 수 있습니다.`,
      ].join('\n'),
      disclaimer: b.disclaimer,
    };
    const buf = buildEpub(sample);
    res.setHeader('Content-Type', 'application/epub+zip');
    res.setHeader('Content-Disposition', 'attachment; filename="sample.epub"');
    res.send(buf);
  } catch (e) { res.status(400).json({ ok: false, error: e.message }); }
});

// ── 보관 ──
// 📄 디지털 템플릿 부서 — 인쇄형 PDF 템플릿(0원, 결정론)
app.get('/api/templates', (req, res) => res.json({ ok: true, types: listTemplateTypes() }));
app.get('/api/template/render', (req, res) => {
  try {
    const s = getSettings();
    const html = makeTemplateHtml(String(req.query.type || ''), { brand: s.brand });
    res.type('html').send(html);
  } catch (e) { res.status(400).json({ ok: false, error: e.message }); }
});
app.get('/api/template/sales', (req, res) => res.json({ ok: true, ...templateSalesInfo(String(req.query.type || '')) }));

app.get('/api/books', (req, res) => {
  fs.mkdirSync(BOOKS_DIR, { recursive: true });
  const rows = fs.readdirSync(BOOKS_DIR).filter(f => f.endsWith('.json')).map(f => {
    try { const j = JSON.parse(fs.readFileSync(path.join(BOOKS_DIR, f), 'utf8')); return { id: j.id, title: j.outline?.title || j.title, ts: j.ts, chapters: j.chapters?.length || 0 }; } catch { return null; }
  }).filter(Boolean).sort((a, b) => b.ts - a.ts);
  res.json({ ok: true, books: rows });
});
app.get('/api/books/:id', (req, res) => {
  try { res.json({ ok: true, book: JSON.parse(fs.readFileSync(path.join(BOOKS_DIR, req.params.id + '.json'), 'utf8')) }); }
  catch { res.status(404).json({ ok: false }); }
});
app.post('/api/books', (req, res) => {
  fs.mkdirSync(BOOKS_DIR, { recursive: true });
  const b = req.body || {};
  b.id = b.id || 'b' + Date.now().toString(36);
  b.ts = b.ts || Date.now();
  fs.writeFileSync(path.join(BOOKS_DIR, b.id + '.json'), JSON.stringify(b, null, 2), 'utf8');
  res.json({ ok: true, id: b.id });
});

app.listen(PORT, HOST, () => {
  console.log('');
  console.log('  ◆ 골든 북 팩토리 가동 ◆');
  console.log(`  브라우저에서 열기 → http://localhost:${PORT}`);
  console.log('');
});
