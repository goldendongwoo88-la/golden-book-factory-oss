// 집필 엔진 — 기획 → 목차 → 챕터 → 마무리
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { getSettings, estimateCostUsd } from './config.js';

export function makeClient() {
  const s = getSettings();
  return s.apiKey ? new Anthropic({ apiKey: s.apiKey, maxRetries: 2, timeout: 300_000 }) : null;
}
export function koError(e) {
  if (e instanceof Anthropic.AuthenticationError) return 'API 키가 올바르지 않습니다.';
  if (e instanceof Anthropic.RateLimitError) return '요청 한도 초과 — 잠시 후 다시 시도하세요.';
  if (/credit balance is too low/i.test(e?.message || '')) return '⚠ API 크레딧 소진 — console.anthropic.com → [Billing] → [Buy credits]에서 충전하면 바로 살아납니다.';
  if (e instanceof Anthropic.APIError) return `API 오류(${e.status}): ${e.message}`;
  return e?.message || '오류';
}
export function newUsage() { return { calls: 0, usage: {}, costUsd: 0 }; }
function track(box, model, usage) {
  if (!usage) return;
  for (const k of ['input_tokens', 'output_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens']) box.usage[k] = (box.usage[k] || 0) + (usage[k] || 0);
  box.calls++;
  box.costUsd = +estimateCostUsd(model, box.usage).toFixed(4);
}

const SAFETY = `[법적 안전 원칙 — 전자책 전용, 위반 금지]
- 특정 종목·코인의 매수/매도 시점 단정 금지 ("지금 ○○ 들어가라", "○○ 지금이 기회"). 산업·제도·방법론 설명까지만.
- 수익률 보장·단정 금지 ("따라 하면 월 ○○ 번다", "원금 보장").
- 세무·법률은 일반론까지만 쓰고, 개별 적용 문장 뒤에는 "개인 상황에 따라 다르므로 세무사/전문가 상담"을 붙인다.
- 세율·한도·제도 수치는 반드시 연도를 명시하고, 확실하지 않으면 수치를 쓰지 말고 "최신 기준은 국세청·금융감독원에서 확인"으로 안내한다. 낡은 세율표를 단정적으로 싣는 것이 최악이다.
- 의료·건강 효능 단정 금지. 타인 저작물(책·강의·기사) 요약 재판매 금지 — 본인의 정리와 경험으로만.
- 유료 리딩방·오픈채팅 유도 문구 금지.`;

const STYLE = `[문체]
- 실용서 존댓말("~합니다", "~해 보세요"). 한 문단 2~4문장. 소제목 활용.
- 챕터마다: 도입(왜 중요한지 1문단) → 본론(단계·예시·표현은 구체적으로) → "이 장의 핵심 정리" 3~5줄.
- 마크다운 기호(#, *, -)를 쓰지 않는다. 소제목은 줄 단독 + 다음 줄부터 본문. 강조하고 싶은 한 문장은 [강조]...[/강조]로 감싼다(챕터당 1~3개).
- 표가 필요하면 "항목: 값" 나열로 푼다.
- AI 티 나는 문구 금지: "이 글에서는 ~을 알아보겠습니다", "결론적으로" 남발.`;

// ── 목차 ──
const OutlineSchema = z.object({
  title: z.string(),
  subtitle: z.string(),
  targetReader: z.string(),
  promise: z.string(),                 // 이 책을 읽고 나면 무엇이 달라지는가
  chapters: z.array(z.object({
    title: z.string(),
    goal: z.string(),                  // 이 챕터가 해결하는 문제
    bullets: z.array(z.string()).min(2).max(6),
  })).min(6).max(14),
  disclaimerNeeded: z.boolean(),       // 금융·건강 등 면책 고지 필요 여부
});

export async function makeOutline(client, { topic, reader, chapters, tone, extra }, usage) {
  const s = getSettings();
  const res = await client.messages.parse({
    model: s.model, max_tokens: 8000,
    system: [{ type: 'text', text: `너는 판매용 실용 전자책 기획자다. 크몽·리디 같은 곳에서 팔리는 책은 "구체적 문제 하나를 끝까지 해결"하는 책이다. 넓고 얕은 개론서는 안 팔린다.\n${SAFETY}`, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: `주제: ${topic}\n타깃 독자: ${reader || '초보자'}\n챕터 수: ${chapters || 8}개 내외\n톤: ${tone || '친절한 실용서'}\n추가 요청: ${extra || '없음'}\n\n목차를 설계하라. 제목은 검색·구매 전환을 노린 구체형(숫자·결과 포함)으로.` }],
    output_config: { format: zodOutputFormat(OutlineSchema) },
  });
  track(usage, s.model, res.usage);
  return res.parsed_output;
}

// ── 챕터 집필 ──
export async function writeChapter(client, { outline, index, prevSummary }, usage) {
  const s = getSettings();
  const ch = outline.chapters[index];
  const res = await client.messages.create({
    model: s.model, max_tokens: 16000,
    system: [{ type: 'text', text: `너는 "${outline.title}"을 쓰는 전문 작가다.\n책의 약속: ${outline.promise}\n타깃 독자: ${outline.targetReader}\n${STYLE}\n${SAFETY}`, cache_control: { type: 'ephemeral' } }],
    messages: [{
      role: 'user',
      content: `지금까지의 흐름 요약: ${prevSummary || '(첫 챕터)'}\n\n이번 챕터 ${index + 1}: ${ch.title}\n목표: ${ch.goal}\n다룰 내용: ${ch.bullets.join(' / ')}\n\n공백 포함 2,000~3,200자로 이 챕터 전문을 써라. 챕터 제목은 다시 쓰지 말고 본문부터. 마지막에 "이 장의 핵심 정리" 3~5줄 포함.`,
    }],
  });
  track(usage, s.model, res.usage);
  const text = res.content.filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
  return text;
}

// ── 서문/맺음말 ──
export async function writeIntroOutro(client, { outline }, usage) {
  const s = getSettings();
  const res = await client.messages.create({
    model: s.model, max_tokens: 6000,
    system: [{ type: 'text', text: `너는 "${outline.title}"의 작가다.\n${STYLE}\n${SAFETY}` }],
    messages: [{ role: 'user', content: `목차: ${outline.chapters.map((c, i) => `${i + 1}. ${c.title}`).join(' / ')}\n\n(1) "들어가며" 600~900자 — 독자의 문제 공감 → 이 책이 주는 것 → 읽는 법.\n(2) "마치며" 400~600자 — 실행 촉구 + 응원.\n\n형식: "===들어가며===" 줄 다음에 서문, "===마치며===" 줄 다음에 맺음말.` }],
  });
  track(usage, s.model, res.usage);
  const text = res.content.filter(b => b.type === 'text').map(b => b.text).join('\n');
  const intro = (text.split(/===들어가며===/)[1] || '').split(/===마치며===/)[0]?.trim() || '';
  const outro = (text.split(/===마치며===/)[1] || '').trim();
  return { intro, outro };
}

export function defaultDisclaimer(outline) {
  const base = `본 전자책의 내용은 일반적인 정보 제공을 목적으로 하며, 특정 상품의 매매 권유나 개별 자문이 아닙니다. 제도·세율 등은 발행 시점 기준이며 이후 변경될 수 있으므로 실제 적용 전 반드시 공식 기관(국세청·금융감독원 등)과 전문가(세무사·변호사 등)에게 확인하시기 바랍니다. 이 책의 내용을 따른 결과에 대한 최종 판단과 책임은 독자 본인에게 있습니다.\n\n무단 복제·전재·재배포를 금합니다.`;
  return base;
}
