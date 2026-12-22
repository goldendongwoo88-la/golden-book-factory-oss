// 판매 키트 — 상세페이지 문안(AI, 무키 시 템플릿) + 가격 제안(룰 기반) + 맛보기 구성
import { z } from 'zod';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { getSettings, estimateCostUsd } from './config.js';

const KitSchema = z.object({
  salesTitle: z.string(),        // 판매 플랫폼용 제목 (전환 유도형, 30자 내)
  catchphrase: z.string(),       // 한 줄 카피
  detailPage: z.string(),        // 상세페이지 전문 (크몽 서비스 설명란용)
  faq: z.array(z.object({ q: z.string(), a: z.string() })).min(3).max(5),
  keywords: z.array(z.string()).max(10),
});

const KIT_SAFETY = `[상세페이지 표현 금지 — 표시광고법·자본시장법]
- 수익 보장·수익률 제시("따라 하면 월 ○○", "○% 수익") 금지
- "최고", "1위", "유일" 같은 검증 불가 최상급 금지
- 특정 종목·코인 추천을 암시하는 문구 금지
- 사실만 쓴다: 분량·챕터 수·다루는 범위·대상 독자·차례
- 환불은 "플랫폼 환불 규정에 따름"으로 안내`;

export async function makeSalesKit(client, { outline, chapters, intro }, usage) {
  const s = getSettings();
  const toc = outline.chapters.map((c, i) => `${i + 1}. ${c.title}`).join('\n');
  const res = await client.messages.parse({
    model: s.model, max_tokens: 8000,
    system: [{ type: 'text', text: `너는 크몽·유페이퍼에서 전자책을 파는 상세페이지 카피라이터다. 팔리는 상세페이지 구조: 문제 공감 → 이 책의 약속 → 목차 소개 → "이런 분께 추천" → 구성·분량 안내 → FAQ → 면책·환불.\n${KIT_SAFETY}`, cache_control: { type: 'ephemeral' } }],
    messages: [{
      role: 'user',
      content: `책 정보:\n제목: ${outline.title}\n부제: ${outline.subtitle || '-'}\n약속: ${outline.promise}\n타깃: ${outline.targetReader}\n차례:\n${toc}\n\n분량: ${chapters.length}챕터, 공백 제외 약 ${chapters.reduce((a, c) => a + (c.body || '').replace(/\s/g, '').length, 0).toLocaleString()}자\n서문 발췌: ${(intro || '').slice(0, 400)}\n\n판매 키트를 만들어라. detailPage는 위 구조대로, 줄바꿈 포함 순수 텍스트로.`,
    }],
    output_config: { format: zodOutputFormat(KitSchema) },
  });
  if (usage) {
    for (const k of ['input_tokens', 'output_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens']) usage.usage[k] = (usage.usage[k] || 0) + (res.usage?.[k] || 0);
    usage.calls++;
    usage.costUsd = +estimateCostUsd(s.model, usage.usage).toFixed(4);
  }
  return res.parsed_output;
}

// 무키 템플릿 키트 — 목차 데이터만으로 기계적으로 조립
export function templateKit({ outline, chapters }) {
  const toc = outline.chapters.map((c, i) => `${i + 1}장. ${c.title}`).join('\n');
  const chars = chapters.reduce((a, c) => a + (c.body || '').replace(/\s/g, '').length, 0);
  return {
    salesTitle: outline.title.slice(0, 30),
    catchphrase: outline.promise || `${outline.targetReader}를 위한 실전 안내서`,
    detailPage: [
      `${outline.title}`,
      outline.subtitle ? `— ${outline.subtitle}` : '',
      '',
      `이 책은 이런 분을 생각하며 썼습니다: ${outline.targetReader}`,
      outline.promise ? `다 읽고 나면: ${outline.promise}` : '',
      '',
      '[차례]',
      toc,
      '',
      `[구성] 총 ${chapters.length}챕터 · 공백 제외 약 ${chars.toLocaleString()}자`,
      '',
      '[이런 분께 추천합니다]',
      ...outline.chapters.slice(0, 3).map(c => `· ${c.goal}`),
      '',
      '[안내] 본 전자책은 일반 정보 제공 목적이며 개별 자문이 아닙니다. 환불은 플랫폼 환불 규정을 따릅니다.',
    ].filter(x => x !== '').join('\n'),
    faq: [
      { q: '초보자도 읽을 수 있나요?', a: `${outline.targetReader} 기준으로 용어부터 풀어 설명합니다.` },
      { q: '분량이 어느 정도인가요?', a: `총 ${chapters.length}챕터, 공백 제외 약 ${chars.toLocaleString()}자입니다.` },
      { q: '환불이 되나요?', a: '구매하신 플랫폼의 전자책 환불 규정을 따릅니다.' },
    ],
    keywords: [outline.title.split(' ')[0], '전자책', 'PDF', outline.targetReader?.slice(0, 10)].filter(Boolean),
  };
}

// ── 마케팅 부서: 홍보 문구 키트 (스레드 3종 + 블로그 서두 + 인스타 카드) ──
const PromoSchema = z.object({
  threadsPosts: z.array(z.string()).min(3).max(3),  // ①티저 ②문제 공감 ③맛보기 배포 안내
  blogIntro: z.string(),                             // 블로그 홍보글 서두 300~500자
  instaOverlay: z.string(),                          // 카드 이미지 위 문구 8~14자
  instaCaption: z.string(),                          // 인스타 캡션 (해시태그 포함)
});

export async function makePromoKit(client, { outline, price }, usage) {
  const s = getSettings();
  const res = await client.messages.parse({
    model: s.model, max_tokens: 6000,
    system: [{ type: 'text', text: `너는 전자책을 SNS로 파는 마케터다. 채널: 스레드(짧고 훅), 네이버 블로그(공감 서사), 인스타(카드뉴스).\n규칙: 수익 보장·최상급 표현 금지. 본인이 만든 책을 파는 것임이 자연스럽게 드러나게(몰래 광고 금지). 맛보기(무료 1챕터)로 유도하는 구조. 가격은 제공된 값만.\n${KIT_SAFETY}`, cache_control: { type: 'ephemeral' } }],
    messages: [{
      role: 'user',
      content: `책: ${outline.title}\n부제: ${outline.subtitle || '-'}\n약속: ${outline.promise}\n타깃: ${outline.targetReader}\n차례 요약: ${outline.chapters.slice(0, 6).map(c => c.title).join(' / ')}\n판매가: ${price ? price.low.toLocaleString() + '원(런칭가)' : '미정'}\n\n홍보 키트를 만들어라. 스레드 3종은 각각 (1)티저 (2)타깃 문제 공감 (3)무료 맛보기 배포 안내.`,
    }],
    output_config: { format: zodOutputFormat(PromoSchema) },
  });
  if (usage) {
    for (const k of ['input_tokens', 'output_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens']) usage.usage[k] = (usage.usage[k] || 0) + (res.usage?.[k] || 0);
    usage.calls++;
    usage.costUsd = +estimateCostUsd(s.model, usage.usage).toFixed(4);
  }
  return res.parsed_output;
}

export function templatePromo({ outline, price }) {
  const p = price ? `${price.low.toLocaleString()}원` : '판매 페이지 참고';
  return {
    threadsPosts: [
      `"${outline.title}" 전자책을 냈습니다.\n${outline.promise}\n${outline.targetReader}라면 차례만 봐도 감이 올 거예요.`,
      `${outline.targetReader}가 가장 많이 하는 고민을 ${outline.chapters.length}개 챕터로 정리했습니다.\n첫 챕터는 무료로 풀어요. 필요한 분 가져가세요.`,
      `무료 맛보기(서문+1챕터) 배포 중입니다.\n끝까지 읽어보고 맞는 분만 전체판(${p}) 보시면 됩니다.`,
    ],
    blogIntro: `${outline.targetReader}분들이 매번 비슷한 지점에서 막히는 걸 보고, 그 과정을 처음부터 끝까지 정리한 전자책을 만들었습니다. "${outline.title}" — ${outline.promise} 이 글 아래에 무료 맛보기(서문+1챕터)를 공유합니다. 읽어보고 맞는 분만 전체판을 보시면 됩니다.`,
    instaOverlay: '이 책 한 권으로 정리',
    instaCaption: `${outline.title}\n\n${outline.promise}\n무료 맛보기는 프로필 링크에서.\n\n#전자책 #${(outline.title.split(' ')[0] || '실용서')} #자기계발`,
  };
}

// 가격 제안 — 분량·챕터 수 기반 룰 (숫자 근거 포함)
export function priceSuggestion({ chapters }) {
  const chars = chapters.reduce((a, c) => a + (c.body || '').replace(/\s/g, '').length, 0);
  let low, high, tier;
  if (chars < 22000) { low = 9900; high = 14900; tier = '입문 요약형'; }
  else if (chars < 40000) { low = 14900; high = 19900; tier = '표준 실용서'; }
  else { low = 19900; high = 29900; tier = '심화 실용서'; }
  return {
    chars, chaptersCount: chapters.length, low, high, tier,
    rationale: `공백 제외 ${chars.toLocaleString()}자 · ${chapters.length}챕터 → 크몽 전자책 "${tier}" 구간. `
      + `런칭 첫 2주는 ${low.toLocaleString()}원으로 후기 5개 이상을 모으고, 이후 ${high.toLocaleString()}원 정가로 전환하는 2단계를 권합니다. `
      + `(시장가는 변하므로 등록 전 크몽에서 같은 주제 상위 5개 가격을 한 번 확인하세요)`,
  };
}
