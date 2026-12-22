// 📄 디지털 템플릿 부서 — 팔리는 인쇄형/디지털 템플릿을 HTML로 생성(→ PDF로 판매).
// 결정론(0원). 리서치 근거: 노션·PPT·플래너 템플릿 판매가 유망(국내 월 370만원 사례).
// 실물 파일(PDF)로 떨어지므로 크몽·텀블벅·자체몰에서 바로 판매 가능.

export const TEMPLATE_TYPES = {
  habit:   { label: '습관 트래커 (월간)', desc: '31일 × 습관 체크 그리드' },
  weekly:  { label: '주간 플래너', desc: '요일별 할 일·우선순위·메모' },
  budget:  { label: '가계부 (월간)', desc: '수입·지출·카테고리 합계' },
  content: { label: '콘텐츠 기획표', desc: 'SNS/블로그 발행 캘린더+아이디어' },
  reading: { label: '독서 기록장', desc: '책·평점·문장·생각 정리' },
};

export function listTemplateTypes() {
  return Object.entries(TEMPLATE_TYPES).map(([id, t]) => ({ id, ...t }));
}

const esc = s => String(s == null ? '' : s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

function shell(title, brand, body) {
  return `<!DOCTYPE html><html lang="ko"><head><meta charset="UTF-8"><title>${esc(title)}</title>
<style>
@page{size:A4;margin:14mm;} *{box-sizing:border-box;}
body{font-family:"Malgun Gothic",sans-serif;color:#222;margin:0;}
.hd{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:3px solid #1f7a55;padding-bottom:8px;margin-bottom:14px;}
.hd h1{margin:0;font-size:22pt;} .hd .brand{color:#1f7a55;font-weight:bold;font-size:11pt;}
.sub{color:#777;font-size:9pt;margin-top:2px;}
table{width:100%;border-collapse:collapse;} td,th{border:1px solid #cfd8d3;padding:7px 6px;font-size:9.5pt;vertical-align:top;}
th{background:#eef4f1;color:#1f7a55;} .fill{height:26px;} .big{height:60px;}
.foot{margin-top:14px;color:#aaa;font-size:8pt;text-align:right;}
</style></head><body>
<div class="hd"><div><h1>${esc(title)}</h1><div class="sub">DATE ____ . ____ . ____</div></div><div class="brand">${esc(brand)}</div></div>
${body}
<div class="foot">ⓒ ${esc(brand)} · 개인 사용 및 재판매 조건은 판매 페이지 참조</div>
</body></html>`;
}

function habit(brand) {
  let days = ''; for (let d = 1; d <= 31; d++) days += `<td style="text-align:center;color:#aaa;font-size:8pt">${d}</td>`;
  let rows = '';
  for (let i = 0; i < 8; i++) { let cells = ''; for (let d = 1; d <= 31; d++) cells += '<td></td>'; rows += `<tr><td class="fill" style="min-width:120px"></td>${cells}</tr>`; }
  return shell('MONTHLY HABIT TRACKER', brand, `<table><tr><th style="text-align:left">습관 / 목표</th>${days}</tr>${rows}</table>
  <p style="margin-top:12px;font-size:9.5pt;color:#555">이번 달 목표: ______________________________________________  ·  달성 시 나에게 주는 보상: ____________________</p>`);
}
function weekly(brand) {
  const days = ['월', '화', '수', '목', '금', '토', '일'];
  let rows = days.map(d => `<tr><th style="width:60px">${d}</th><td class="big"></td><td style="width:120px"></td></tr>`).join('');
  return shell('WEEKLY PLANNER', brand, `<table><tr><th>요일</th><th>할 일 (우선순위 순)</th><th>메모</th></tr>${rows}</table>
  <table style="margin-top:12px"><tr><th style="width:50%">이번 주 최우선 3가지</th><th>돌아보기</th></tr><tr><td class="big">1.<br>2.<br>3.</td><td class="big"></td></tr></table>`);
}
function budget(brand) {
  let rows = ''; for (let i = 0; i < 16; i++) rows += `<tr><td class="fill" style="width:90px"></td><td></td><td style="width:110px"></td><td style="width:110px;text-align:right"></td></tr>`;
  return shell('MONTHLY BUDGET', brand, `<table><tr><th>날짜</th><th>내용</th><th>분류</th><th style="text-align:right">금액</th></tr>${rows}</table>
  <table style="margin-top:12px"><tr><th>총 수입</th><td class="fill"></td><th>총 지출</th><td class="fill"></td><th>잔액</th><td class="fill"></td></tr></table>`);
}
function content(brand) {
  let rows = ''; for (let i = 0; i < 12; i++) rows += `<tr><td class="fill" style="width:80px"></td><td style="width:90px"></td><td></td><td style="width:100px"></td><td style="width:70px;text-align:center"></td></tr>`;
  return shell('CONTENT PLAN', brand, `<table><tr><th>발행일</th><th>채널</th><th>주제 / 후킹</th><th>해시태그·링크</th><th>완료</th></tr>${rows}</table>
  <p style="margin-top:10px;font-size:9.5pt;color:#555">이번 달 콘텐츠 목표(조회·팔로워·전환): ____________________________________________</p>`);
}
function reading(brand) {
  let rows = ''; for (let i = 0; i < 6; i++) rows += `<tr><td class="fill" style="width:160px"></td><td style="width:70px;text-align:center">☆☆☆☆☆</td><td></td></tr>`;
  return shell('READING LOG', brand, `<table><tr><th>책 제목 / 저자</th><th>평점</th><th>기억할 문장 · 내 생각</th></tr>${rows}</table>`);
}

const BUILDERS = { habit, weekly, budget, content, reading };

export function makeTemplateHtml(type, { brand = '골든' } = {}) {
  const b = BUILDERS[type];
  if (!b) throw new Error('없는 템플릿 유형입니다: ' + type);
  return b(String(brand || '골든').trim());
}

// 판매 정보 — 디지털 템플릿용 가격 제안(전자책보다 저가·대량 판매형)
export function templateSalesInfo(type) {
  const t = TEMPLATE_TYPES[type];
  return {
    title: `${t ? t.label : '디지털 템플릿'} | 바로 인쇄·사용하는 PDF 템플릿`,
    priceKrw: 4900,
    bundleHint: '단품 4,900원 / 5종 묶음 14,900원 권장 (디지털은 저가·대량이 유리)',
    channels: ['크몽(디지털 콘텐츠)', '텀블벅', '자체 스마트스토어', '오늘의집·아이디어스'],
    note: '개인 사용 라이선스로 판매하고, 재판매·재배포 금지 문구를 판매 페이지에 명시하세요.',
  };
}
