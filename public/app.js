/* 골든 북 팩토리 — 프론트 */
'use strict';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const book = { id: null, outline: null, chapters: [], intro: '', outro: '', costUsd: 0 };
let author = '골든';
let curStep = 1;
const STEPS = [[1, '① 기획'], [2, '② 목차'], [3, '③ 집필'], [4, '④ 완성·내보내기']];

function nav() {
  $('stepNav').innerHTML = STEPS.map(([n, l]) => `<button class="pixelbtn small ${n === curStep ? 'primary' : ''}" onclick="gotoStep(${n})">${l}</button>`).join('')
    + `<span class="costnote">이 책 AI 비용 누적: $${book.costUsd}</span>`;
}
window.gotoStep = (n) => { curStep = n; document.querySelectorAll('.step').forEach(e => e.classList.remove('on')); $('step' + n).classList.add('on'); nav(); window.scrollTo(0, 0); };
function setStatus(t, spin, err) { const el = $('status'); el.className = 'status' + (err ? ' err' : ''); el.innerHTML = t ? esc(t) + (spin ? '<span class="dots"></span>' : '') : ''; }
function addCost(u) { if (u?.costUsd !== undefined) { book.costUsd = +u.costUsd.toFixed(4); nav(); } }

// ── ① 기획 → 목차 ──
async function makeOutline() {
  const topic = $('inTopic').value.trim();
  if (!topic) { setStatus('주제를 입력하세요.', false, true); return; }
  setStatus('기획자가 목차를 설계 중', true);
  $('btnOutline').disabled = true;
  const r = await fetch('/api/outline', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ topic, reader: $('inReader').value, chapters: Number($('inChapters').value) || 8, tone: $('inTone').value, extra: $('inExtra').value }) }).then(x => x.json()).catch(e => ({ ok: false, error: e.message }));
  $('btnOutline').disabled = false;
  addCost(r.usage);
  if (!r.ok) { setStatus(r.error || '목차 실패', false, true); return; }
  book.outline = r.outline;
  renderOutline();
  gotoStep(2);
  setStatus('목차 완성 — 제목·챕터를 다듬은 뒤 집필을 시작하세요.', false);
}

function renderOutline() {
  const o = book.outline;
  $('bkTitle').value = o.title;
  $('bkSubtitle').value = o.subtitle || '';
  $('bkPromise').value = o.promise || '';
  $('chList').innerHTML = o.chapters.map((c, i) => `
    <div class="chrow">
      <input data-ch="${i}" value="${esc(c.title)}">
      <div class="bl">${esc(c.goal)} — ${c.bullets.map(esc).join(' · ')}</div>
    </div>`).join('');
}
function syncOutline() {
  const o = book.outline;
  o.title = $('bkTitle').value.trim() || o.title;
  o.subtitle = $('bkSubtitle').value.trim();
  o.promise = $('bkPromise').value.trim() || o.promise;
  document.querySelectorAll('#chList input').forEach(inp => { o.chapters[Number(inp.dataset.ch)].title = inp.value.trim() || o.chapters[Number(inp.dataset.ch)].title; });
}

// ── ③ 집필 (SSE) ──
async function writeBook() {
  if (!book.outline) return;
  syncOutline();
  gotoStep(3);
  book.chapters = [];
  $('chapterViews').innerHTML = '';
  $('btnWrite').disabled = true;
  setStatus('집필 시작 — 챕터 수에 따라 5~15분 걸립니다. 이 창을 열어두세요.', false);
  try {
    const res = await fetch('/api/write', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ outline: book.outline }) });
    if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(j.error || 'HTTP ' + res.status); }
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let idx;
      while ((idx = buf.indexOf('\n\n')) >= 0) {
        const chunk = buf.slice(0, idx); buf = buf.slice(idx + 2);
        const line = chunk.split('\n').find(l => l.startsWith('data: '));
        if (!line) continue;
        try { handleWriteEvent(JSON.parse(line.slice(6))); } catch {}
      }
    }
  } catch (e) {
    setStatus('집필 오류: ' + e.message, false, true);
  } finally {
    $('btnWrite').disabled = false;
  }
}

function handleWriteEvent(ev) {
  const total = book.outline.chapters.length + 1;
  if (ev.type === 'progress') {
    addCost(ev.usage);
    const pct = Math.round((ev.index / total) * 100);
    $('pgFill').style.width = pct + '%';
    $('pgLabel').textContent = `${ev.index}/${total} · 쓰는 중: ${ev.label}`;
  } else if (ev.type === 'chapter') {
    addCost(ev.usage);
    book.chapters[ev.index] = { title: book.outline.chapters[ev.index].title, body: ev.body };
    const div = document.createElement('div');
    div.className = 'chview';
    div.innerHTML = `<h4>${ev.index + 1}. ${esc(book.outline.chapters[ev.index].title)} <span style="color:var(--dim);font-size:11px">(${ev.body.replace(/\s/g, '').length}자)</span></h4>${esc(ev.body).replace(/\n/g, '<br>')}`;
    $('chapterViews').appendChild(div);
  } else if (ev.type === 'introoutro') {
    addCost(ev.usage);
    book.intro = ev.intro; book.outro = ev.outro;
  } else if (ev.type === 'error') {
    setStatus(ev.message, false, true);
  } else if (ev.type === 'done') {
    addCost(ev.usage);
    $('pgFill').style.width = '100%';
    $('pgLabel').textContent = '집필 완료';
    if (book.chapters.filter(Boolean).length) {
      setStatus(`집필 완료 — 총 ${book.chapters.filter(Boolean).length}챕터. ④에서 검토·표지·내보내기를 진행하세요.`, false);
      prepStep4();
      gotoStep(4);
    }
  }
}

function fullText() {
  return [book.intro, ...book.chapters.filter(Boolean).map(c => c.title + '\n' + c.body), book.outro].join('\n\n');
}

// ── ④ 법률 검토 ──
async function legalAll() {
  setStatus('법률 위험 검사 중', true);
  const r = await fetch('/api/legal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: book.outline?.title || '', text: fullText(), kind: 'invest' }) }).then(x => x.json());
  const g = r.result;
  let html = `<div style="font-size:12px;margin-bottom:6px"><b class="${g.verdict === 'clear' ? '' : ''}" style="color:${g.verdict === 'clear' ? 'var(--green)' : g.verdict === 'review' ? 'var(--gold)' : 'var(--red)'}">${g.verdict === 'clear' ? '표현 단계 통과' : g.verdict === 'review' ? '검토 필요' : '수정 권고 (고위험)'}</b> — ${esc(g.profileLabel)} 기준 (${esc(g.law)})</div>`;
  if (g.findings?.length) html += g.findings.map(f => `<div class="rissue ${f.level === 'high' ? 'high' : 'mid'}"><b>${esc(f.label)}</b> — ${esc(f.why)}<br>👉 ${esc(f.fix)}${f.hits?.length ? `<br><span style="color:var(--dim)">발견: ${f.hits.map(h => `"${esc(h.word)}"`).join(', ')}</span>` : ''}</div>`).join('');
  else html += '<div style="color:var(--green);font-size:12px">걸리는 표현 없음. 사실관계·세율 연도만 직접 확인하세요.</div>';
  html += `<div class="formhint">${esc(g.disclaimer)}</div>`;
  $('legalOut').innerHTML = html;
  setStatus('검토 완료', false);
}

// ── 표지 ──
const COVER_STYLES = {
  dark: { bg1: '#101828', bg2: '#1a2440', title: '#ffffff', accent: '#d4af37', sub: '#c9d2e8' },
  light: { bg1: '#f5efe2', bg2: '#efe5d0', title: '#181818', accent: '#8a5a10', sub: '#5a5142' },
  bold: { bg1: '#8f1023', bg2: '#5f0a17', title: '#ffffff', accent: '#ffd24d', sub: '#f2c9cf' },
};
function renderCover() {
  const cv = $('coverCanvas');
  cv.width = 1600; cv.height = 2560;
  const ctx = cv.getContext('2d');
  const st = COVER_STYLES[$('cvStyle').value] || COVER_STYLES.dark;
  const g = ctx.createLinearGradient(0, 0, 0, 2560);
  g.addColorStop(0, st.bg1); g.addColorStop(1, st.bg2);
  ctx.fillStyle = g; ctx.fillRect(0, 0, 1600, 2560);
  ctx.strokeStyle = st.accent; ctx.lineWidth = 8;
  ctx.strokeRect(80, 80, 1440, 2400);
  ctx.textAlign = 'center';
  // 제목 (자동 줄바꿈)
  const title = $('cvTitle').value.trim() || '제목';
  const words = title.split(' ');
  const lines = [];
  let line = '';
  for (const w of words) {
    if ((line + ' ' + w).trim().length > 9) { if (line) lines.push(line.trim()); line = w; }
    else line = (line + ' ' + w).trim();
  }
  if (line) lines.push(line);
  const fs = lines.length >= 4 ? 130 : lines.length === 3 ? 150 : 170;
  ctx.fillStyle = st.title;
  ctx.font = `800 ${fs}px Pretendard, "Malgun Gothic"`;
  lines.slice(0, 5).forEach((ln, i) => ctx.fillText(ln, 800, 700 + i * (fs + 30)));
  // 부제
  const sub = $('cvSub').value.trim();
  if (sub) {
    ctx.fillStyle = st.sub;
    ctx.font = '500 64px Pretendard, "Malgun Gothic"';
    ctx.fillText(sub.slice(0, 30), 800, 700 + lines.length * (fs + 30) + 80);
  }
  // 액센트 바 + 저자
  ctx.fillStyle = st.accent;
  ctx.fillRect(600, 2200, 400, 10);
  ctx.font = '600 70px Pretendard, "Malgun Gothic"';
  ctx.fillStyle = st.title;
  ctx.fillText($('cvAuthor').value.trim() || author, 800, 2330);
}

function prepStep4() {
  $('cvTitle').value = book.outline?.title || '';
  $('cvSub').value = book.outline?.subtitle || '';
  $('cvAuthor').value = author;
  renderCover();
  legalAll();
}

// ── 내보내기 ──
async function exportFile(kind) {
  if (!book.chapters.filter(Boolean).length) {
    setStatus('집필된 챕터가 없습니다 — ② 목차에서 [✍ 집필 시작]을 먼저 진행하세요.', false, true);
    return;
  }
  syncOutline();
  const payload = {
    title: book.outline?.title, author: $('cvAuthor').value.trim() || author,
    intro: book.intro, chapters: book.chapters.filter(Boolean), outro: book.outro,
  };
  const res = await fetch('/api/export/' + kind, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  if (!res.ok) { setStatus('내보내기 실패', false, true); return; }
  const blob = await res.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = (book.outline?.title || 'book').replace(/[\\/:*?"<>|]/g, '') + (kind === 'epub' ? '.epub' : '_인쇄용.html');
  a.click();
  setStatus(kind === 'epub' ? 'EPUB 저장 완료 — 유페이퍼·리디 등록용' : 'HTML 저장 완료 — 열어서 Ctrl+P → "PDF로 저장"', false);
}

async function saveBook() {
  syncOutline();
  const r = await fetch('/api/books', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: book.id, outline: book.outline, chapters: book.chapters, intro: book.intro, outro: book.outro, costUsd: book.costUsd, ts: Date.now() }) }).then(x => x.json());
  if (r.ok) { book.id = r.id; setStatus('서재에 저장했습니다.', false); }
}

async function openBooks() {
  $('booksModal').classList.add('open');
  const r = await fetch('/api/books').then(x => x.json());
  $('booksList').innerHTML = r.books?.length ? r.books.map(b => `
    <div class="bookrow"><span class="t" data-id="${b.id}">${esc(b.title)}</span><span style="color:var(--dim);font-size:11px">${b.chapters}챕터 · ${new Date(b.ts).toLocaleDateString('ko-KR')}</span></div>`).join('') : '<div class="formhint">저장된 책이 없습니다.</div>';
  $('booksList').querySelectorAll('.t').forEach(el => {
    el.onclick = async () => {
      const r2 = await fetch('/api/books/' + el.dataset.id).then(x => x.json());
      if (!r2.ok) return;
      Object.assign(book, r2.book);
      renderOutline();
      $('chapterViews').innerHTML = book.chapters.filter(Boolean).map((c, i) => `<div class="chview"><h4>${i + 1}. ${esc(c.title)}</h4>${esc(c.body).replace(/\n/g, '<br>')}</div>`).join('');
      prepStep4();
      $('booksModal').classList.remove('open');
      gotoStep(4);
      nav();
    };
  });
}

// ── ⑦ 판매 키트 ──
let lastKit = null;
async function makeKit() {
  if (!book.chapters.filter(Boolean).length) { setStatus('집필이 끝난 책이 필요합니다.', false, true); return; }
  syncOutline();
  setStatus('판매 키트 생성 중 (30초~1분)', true);
  $('btnKit').disabled = true;
  const r = await fetch('/api/saleskit', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ outline: book.outline, chapters: book.chapters.filter(Boolean), intro: book.intro }),
  }).then(x => x.json()).catch(e => ({ ok: false, error: e.message }));
  $('btnKit').disabled = false;
  addCost(r.usage);
  if (!r.ok) { setStatus(r.error || '키트 생성 실패', false, true); return; }
  lastKit = r;
  $('kitBody').classList.remove('hidden');
  $('kitOut').textContent = r.engine === 'llm' ? 'AI 문안 완성 — 아래를 다듬어 쓰세요.' : `템플릿 문안(AI 키 없음)${r.note ? ' — ' + r.note : ''}`;
  $('ktTitle').value = r.kit.salesTitle || '';
  $('ktCatch').value = r.kit.catchphrase || '';
  $('ktDetail').value = (r.kit.detailPage || '') + (r.kit.faq?.length ? '\n\n[자주 묻는 질문]\n' + r.kit.faq.map(f => `Q. ${f.q}\nA. ${f.a}`).join('\n\n') : '');
  $('ktKeywords').value = (r.kit.keywords || []).join(', ');
  $('ktPrice').innerHTML = `<b style="color:var(--gold)">${r.price.low.toLocaleString()}원 (런칭가) → ${r.price.high.toLocaleString()}원 (정가)</b><br>${esc(r.price.rationale)}`;
  setStatus('판매 키트 완성', false);
}
async function downloadSample() {
  if (!book.chapters.filter(Boolean).length) { setStatus('집필된 챕터가 없습니다.', false, true); return; }
  syncOutline();
  const payload = {
    title: book.outline?.title, author: $('cvAuthor').value.trim() || author,
    intro: book.intro, chapters: book.chapters.filter(Boolean), outro: book.outro,
  };
  const res = await fetch('/api/export/sample', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  if (!res.ok) { setStatus('맛보기 생성 실패', false, true); return; }
  const blob = await res.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = (book.outline?.title || 'book').replace(/[\\/:*?"<>|]/g, '') + '_맛보기.epub';
  a.click();
  setStatus('맛보기 EPUB 저장 완료 — 무료 배포용입니다.', false);
}

// ── ⑧ 마케팅 부서 ──
async function makePromo() {
  if (!book.outline?.chapters?.length) { setStatus('목차가 필요합니다 — ①에서 목차 설계부터.', false, true); return; }
  syncOutline();
  setStatus('홍보 문구 생성 중 (30초 내외)', true);
  $('btnPromo').disabled = true;
  const r = await fetch('/api/promokit', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ outline: book.outline, chapters: book.chapters.filter(Boolean) }),
  }).then(x => x.json()).catch(e => ({ ok: false, error: e.message }));
  $('btnPromo').disabled = false;
  addCost(r.usage);
  if (!r.ok) { setStatus(r.error || '생성 실패', false, true); return; }
  $('promoBody').classList.remove('hidden');
  $('promoOut').textContent = r.engine === 'llm' ? 'AI 홍보 문구 완성 — 계정 톤에 맞게 다듬어 쓰세요.' : '템플릿 문구(AI 키 없음)';
  $('pmThreads').value = (r.promo.threadsPosts || []).map((p, i) => `[${i + 1}]\n${p}`).join('\n\n');
  $('pmBlog').value = r.promo.blogIntro || '';
  $('pmInsta').value = `카드 문구: ${r.promo.instaOverlay || ''}\n\n${r.promo.instaCaption || ''}`;
  setStatus('홍보 문구 세트 완성', false);
}

// ── ⑨ 판매 장부 ──
async function loadRevenue() {
  const r = await fetch('/api/revenue').then(x => x.json()).catch(() => null);
  if (!r?.ok) return;
  // 플랫폼 select + 등록 상태 칩
  if (!$('slPlatform').options.length) {
    $('slPlatform').innerHTML = r.platforms.map(p => `<option value="${p.id}">${esc(p.label)}</option>`).join('');
  }
  $('regRow').innerHTML = r.platforms.map(p => {
    const reg = r.registrations[p.id];
    const on = reg?.done;
    return `<button class="pixelbtn small" style="${on ? 'border-color:var(--green);color:var(--green)' : ''}" onclick="toggleReg('${p.id}', ${!on})">${on ? '✔' : '☐'} ${esc(p.label)}${reg?.priceKrw ? ' ' + Number(reg.priceKrw).toLocaleString() + '원' : ''}</button>`;
  }).join('') + '<span class="formhint" style="align-self:center">← 등록한 플랫폼 클릭해서 체크</span>';
  const t = r.totals;
  $('salesTotals').innerHTML = t.qty
    ? `누적 <b style="color:var(--gold)">${t.qty}건 · ${t.krw.toLocaleString()}원</b> — ` + Object.entries(t.byPlatform).map(([k, v]) => `${esc(k)} ${v.qty}건/${v.krw.toLocaleString()}원`).join(' · ')
    : '<span style="color:var(--dim)">판매가 나면 위 폼으로 기록하세요. 실입금 기준으로 적으면 순수익 집계가 됩니다.</span>';
  $('salesList').innerHTML = r.sales.map(s => `
    <div style="border-bottom:1px dashed var(--line);padding:4px 2px">
      ${new Date(s.ts).toLocaleDateString('ko-KR', { month: '2-digit', day: '2-digit' })} · ${esc(s.platform)} · ${s.qty}건 · ${s.amountKrw.toLocaleString()}원${s.note ? ' · ' + esc(s.note) : ''}
    </div>`).join('');
}
window.toggleReg = async (platform, done) => {
  let priceKrw;
  if (done) { const v = prompt('이 플랫폼 판매가(원)를 입력하세요 (숫자만, 건너뛰려면 비워두기)'); if (v) priceKrw = Number(v.replace(/[^\d]/g, '')); }
  await fetch('/api/revenue/registration', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ platform, done, priceKrw }) });
  loadRevenue();
};
async function addSale() {
  const r = await fetch('/api/revenue/sale', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ platform: $('slPlatform').value, qty: $('slQty').value, amountKrw: $('slAmount').value, bookTitle: book.outline?.title || '' }),
  }).then(x => x.json()).catch(e => ({ ok: false, error: e.message }));
  if (!r.ok) { setStatus(r.error || '기록 실패', false, true); return; }
  $('slAmount').value = '';
  setStatus('판매 기록 완료', false);
  loadRevenue();
}

// ── 설정 ──
async function openSettings() {
  $('settingsModal').classList.add('open');
  const s = await fetch('/api/settings').then(x => x.json());
  const h = await fetch('/api/health').then(x => x.json());
  $('setModel').innerHTML = h.models.map(m => `<option value="${m.id}" ${m.id === s.model ? 'selected' : ''}>${esc(m.label)}</option>`).join('');
  $('setAuthor').value = s.author || '';
  $('setBudget').value = s.dailyBudgetUsd ?? 2.5;
  $('spendState').innerHTML = `오늘 사용: <b style="color:var(--gold)">$${(s.todaySpendUsd ?? 0).toFixed(2)}</b> / 한도 $${s.dailyBudgetUsd ?? 2.5} (자정 리셋)`;
  $('setKey').value = '';
  $('keyState').innerHTML = s.hasKey ? `<span style="color:var(--green)">✔ 키 저장됨 (${esc(s.apiKeyMasked)})</span>` : '<span style="color:var(--red)">키 없음</span>';
}
async function saveSettings() {
  const body = { model: $('setModel').value, author: $('setAuthor').value, dailyBudgetUsd: Number($('setBudget').value) || 2.5 };
  if ($('setKey').value.trim()) body.apiKey = $('setKey').value.trim();
  const r = await fetch('/api/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(x => x.json());
  $('settingsMsg').innerHTML = r.ok ? '<span style="color:var(--green)">저장 완료</span>' : `<span style="color:var(--red)">${esc(r.error || '실패')}</span>`;
  if (r.ok) { author = r.author; badge(); setTimeout(() => $('settingsModal').classList.remove('open'), 600); }
}
async function badge() {
  const h = await fetch('/api/health').then(x => x.json()).catch(() => null);
  const b = $('engineBadge');
  if (!h) { b.textContent = '서버 연결 실패'; return; }
  author = h.author || author;
  if (h.hasKey) { b.className = 'enginebadge llm'; b.textContent = 'AI 엔진: ' + h.model; }
  else { b.className = 'enginebadge'; b.textContent = 'API 키 필요 (설정⚙)'; }
}

function init() {
  nav(); badge();
  $('btnOutline').onclick = makeOutline;
  $('btnWrite').onclick = writeBook;
  $('btnLegal').onclick = legalAll;
  ['cvStyle', 'cvTitle', 'cvSub', 'cvAuthor'].forEach(id => $(id).addEventListener('input', renderCover));
  $('btnCoverPng').onclick = () => {
    renderCover();
    const a = document.createElement('a');
    a.download = 'cover_1600x2560.png';
    a.href = $('coverCanvas').toDataURL('image/png');
    a.click();
  };
  $('btnEpub').onclick = () => exportFile('epub');
  $('btnHtml').onclick = () => exportFile('html');
  $('btnSaveBook').onclick = saveBook;
  $('btnKit').onclick = makeKit;
  $('btnPromo').onclick = makePromo;
  $('btnPromoCopy').onclick = async () => {
    await navigator.clipboard.writeText(`${$('pmThreads').value}\n\n[블로그 서두]\n${$('pmBlog').value}\n\n[인스타]\n${$('pmInsta').value}`);
    setStatus('홍보 문구 전체 복사 완료', false);
  };
  $('btnAddSale').onclick = addSale;
  loadRevenue();
  $('btnKitCopy').onclick = async () => {
    const text = `${$('ktTitle').value}\n${$('ktCatch').value}\n\n${$('ktDetail').value}\n\n키워드: ${$('ktKeywords').value}`;
    await navigator.clipboard.writeText(text);
    setStatus('상세페이지 문안 복사 완료 — 크몽 서비스 등록 화면에 붙여넣으세요.', false);
  };
  $('btnSample').onclick = downloadSample;
  $('btnBooks').onclick = openBooks;
  $('btnSettings').onclick = openSettings;
  $('btnSaveSettings').onclick = saveSettings;
  Promise.all([document.fonts.load('800 170px Pretendard')]).catch(() => {}).finally(renderCover);
}
document.addEventListener('DOMContentLoaded', init);
