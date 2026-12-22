// 발행 전 법률 위험 검토 — woosurimi-trend-api/src/legalCheck.js 의 ESM 스냅샷 + 뷰티 전용 규칙 추가.
// ⚠️ 법률 자문이 아님. 자주 문제가 되는 표현을 찾아 보여줄 뿐이며, 통과 = 안전이 아님.
// AI를 쓰지 않는 이유: 발행 직전 즉시 응답 + "정확히 어느 낱말인지" 표시가 필요해서.

const PROFILES = {
  gossip: {
    label: '연예 가십 · 방송 · 뷰티',
    law: '정보통신망 이용촉진 및 정보보호 등에 관한 법률 제70조',
    penalty: '사실 적시 명예훼손 3년 이하 징역 또는 3천만원 이하 벌금, 거짓이면 7년 이하 징역 또는 5천만원 이하 벌금. 사실이어도 비방 목적이면 처벌됩니다.',
    rules: [
      {
        id: 'surgery', level: 'high', label: '성형·시술 단정',
        find: /(성형|코성형|눈성형|양악|쌍꺼풀|보톡스|필러|지방흡입|시술)/g,
        near: /(했|한 듯|받은 듯|의혹|전후|비교|티가|확실|분명|명백|인정|바꿨|손댔|맞은)/,
        why: '본인이나 소속사가 인정하지 않은 성형·시술을 단정하면 거짓 사실 적시가 되어 형이 더 무겁습니다. 의료법 문제도 겹칩니다.',
        fix: '본인이 직접 밝힌 경우가 아니면 다루지 마세요. 다룬다면 출처를 밝히고 전언체("~라는 반응", "시술 여부는 확인되지 않았다")로 쓰세요.',
      },
      {
        id: 'body', level: 'high', label: '신체 변화 단정',
        find: /(살 ?빠[졌진지]|살 ?쪘|살 ?찐|살이 ?빠|살이 ?쪘|폭삭|늙었|망가졌|성괴|얼굴 갈아|몸매 논란|얼굴이? ?작아[졌진]|턱선이? ?갸름해[졌진]|안 ?처졌|주름 하나 없|다이어트 성공한 듯)/g,
        why: '신체 평가는 모욕죄·명예훼손 위험이 있습니다. 뷰티 글은 특히 "메이크업·피부 표현·분위기"까지만 평가해야 안전합니다.',
        fix: '신체가 아니라 스타일을 평가하세요: "피부 표현이 좋다", "분위기가 달라졌다"는 OK.',
      },
      {
        id: 'affair', level: 'high', label: '사생활 단정',
        find: /(열애설|불륜|외도|이혼설|임신설|동거|양다리|환승연애설)/g,
        why: '본인·소속사 공식 입장이 없는 사생활 단정은 명예훼손 + 사생활 침해입니다.',
        fix: '공식 입장이 나온 것만, 출처를 적어서. "~라는 말이 돈다"도 적시로 봅니다.',
      },
      {
        id: 'crime', level: 'high', label: '범죄 관련 단정',
        find: /(마약|도박|음주운전|학폭|탈세|횡령|사기|성추행|성폭행|폭행)/g,
        near: /(했|혐의|의혹|들통|적발|밝혀|드러|정황|저질)/,
        why: '확정 판결 전에는 무죄 추정입니다. 단정하면 허위사실 적시가 될 수 있습니다.',
        fix: "수사·재판 단계 그대로: '입건', '기소', '1심 선고'. '했다'로 끝내지 마세요.",
      },
      {
        id: 'rumor', level: 'mid', label: '출처 없는 전언',
        find: /(카더라|찌라시|라는 소문|익명 관계자|한 매체에 따르면|측근에 따르면)/g,
        why: '출처가 특정되지 않으면 인용이 아니라 본인 주장으로 봅니다.',
        fix: '매체 이름을 정확히 밝히세요. 못 밝히면 그 문장을 빼세요.',
      },
      {
        id: 'photo', level: 'high', label: '사진 사용',
        find: /(캡처|캡쳐|스틸컷|화보 사진|인스타 사진 출처|짤)/g,
        why: '연예인 사진은 저작권(찍은 사람)+초상권(찍힌 사람) 이중 위험. 방송 캡처는 방송사 저작물, 화장품 제품컷은 브랜드 저작물입니다.',
        fix: '직접 만든 이미지(AI 생성·인포그래픽)나 권리 확인된 이미지만 쓰세요.',
      },
      {
        id: 'medical', level: 'mid', label: '시술·성분 효과 단정',
        find: /(받으면 반드시|무조건 좋아|효과 100|확실히 개선|부작용 없|없어집니다|사라집니다)/g,
        why: '의학적 효과 단정은 의료법·표시광고법 위험이 있습니다.',
        fix: '"~로 알려졌어요", "~라는 후기가 많아요"로 완화하고 부작용·주의사항을 함께 적으세요.',
      },
      {
        id: 'wealth', level: 'mid', label: '재산 단정',
        find: /(재산 \d|자산 \d+억 확정|억대 자산가다|연봉 \d+억이다)/g,
        why: '매체 보도 없는 재산 수치 단정은 사생활 침해 소지가 있습니다.',
        fix: '"억대 자산가라는" 식 전언체 + 매체 보도로 확인된 건만 쓰세요.',
      },
    ],
  },
  invest: {
    label: '투자 · 경제',
    law: '자본시장과 금융투자업에 관한 법률',
    penalty: '미등록 투자자문업은 3년 이하 징역 또는 1억원 이하 벌금.',
    rules: [
      {
        id: 'timing', level: 'high', label: '매매 시점 단정',
        find: /((?:지금|오늘|이번 주|당장)[^.!?\n]{0,15}(?:사세요|사야|매수|매도|들어가|담으|올라탈|진입))|(들어갈 타이밍|손절하세요|익절하세요|물타기|풀매수|풀매도|몰빵|지금이 기회|막차)/g,
        why: '특정 시점의 매매 권유는 투자자문에 해당합니다.',
        fix: "'이런 지표가 이렇게 움직였습니다'처럼 사실만 적으세요.",
      },
      {
        id: 'target', level: 'high', label: '목표가·수익률 제시',
        find: /(목표가|목표주가|얼마까지 간다|배 간다|두 배|수익률 \d+%|\d+% 수익|원금 보장|손실 없)/g,
        why: '수익 약속·암시는 자본시장법 + 유사수신 문제까지 걸립니다.',
        fix: '예측을 단정하지 말고 근거와 출처만 적으세요.',
      },
      {
        id: 'recommend', level: 'high', label: '종목 추천',
        find: /(추천 종목|유망주|급등주|이 종목|이 코인|주목할 종목|담아야|사야 할)/g,
        why: '특정 종목 지목 권유가 투자자문의 핵심 요건입니다.',
        fix: '종목 걸고 권하지 마세요. 산업·정책 흐름 설명까지가 안전합니다.',
      },
      {
        id: 'solicit', level: 'high', label: '유료방 유도',
        find: /(리딩방|단톡방|텔레그램|오픈채팅|유료방|VIP방|입장료|회비|가입비|1:1 상담)/g,
        why: '유료 리딩방 홍보 통로가 되면 함께 규율됩니다.',
        fix: '유료 상담·리딩방 문구를 빼세요.',
      },
      {
        id: 'guarantee', level: 'mid', label: '단정적 표현',
        find: /(무조건|반드시 오|절대 안 떨어|확실히 오|100%)/g,
        why: '시장 예측 단정어는 부당광고로 볼 수 있습니다.',
        fix: "'~할 가능성이 있습니다'로 바꾸세요.",
      },
    ],
  },
};

const DISCLOSURE = {
  received: /(제공받|협찬|지원받|무상|대여받|초청받|체험단|서포터즈|원고료|수수료를 받)/,
  marked: /(협찬|광고|유료광고|대가를 받|제공받아 작성|소정의 수수료)/,
};

function checkOne(text, rule) {
  const hits = [];
  const t = String(text);
  for (const m of t.matchAll(rule.find)) {
    if (rule.near) {
      const around = t.slice(Math.max(0, m.index - 40), m.index + 60);
      if (!rule.near.test(around)) continue;
    }
    hits.push({ word: m[0], context: t.slice(Math.max(0, m.index - 25), m.index + 35).replace(/\s+/g, ' ').trim() });
    if (hits.length >= 4) break;
  }
  return hits;
}

export function legalCheck({ title = '', body = '', kind = 'gossip' }) {
  const text = `${title}\n${body}`;
  if (!text.trim()) return { ok: false, why: '검토할 글이 없습니다.' };
  const profile = PROFILES[kind] || PROFILES.gossip;
  const findings = [];
  for (const rule of profile.rules) {
    const hits = checkOne(text, rule);
    if (hits.length) findings.push({ id: rule.id, level: rule.level, label: rule.label, why: rule.why, fix: rule.fix, hits });
  }
  if (DISCLOSURE.received.test(text) && !DISCLOSURE.marked.test(text)) {
    findings.push({
      id: 'disclosure', level: 'high', label: '대가성 표기 누락',
      why: '제공받았다는 내용이 있는데 표시가 보이지 않습니다. 표시광고법 위반이 될 수 있습니다.',
      fix: "글 첫머리나 끝에 '이 글은 ○○로부터 제품을 제공받아 작성했습니다'를 눈에 띄게 넣으세요.",
      hits: [],
    });
  }
  findings.sort((a, b) => (a.level === b.level ? 0 : a.level === 'high' ? -1 : 1));
  const high = findings.filter(f => f.level === 'high').length;
  return {
    ok: true, profile: kind, profileLabel: profile.label, law: profile.law, penalty: profile.penalty,
    findings, high,
    verdict: high ? 'hold' : findings.length ? 'review' : 'clear',
    disclaimer: '이 검사는 법률 자문이 아닙니다. 자주 문제가 되는 표현을 찾아 보여줄 뿐이고, 통과했다고 안전하다는 뜻이 아닙니다. 규칙 기반이라 놓치는 것도 있습니다.',
  };
}
