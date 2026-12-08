// 새 행사를 만들 때 들어가는 기본값. 관리자 「참여 설정」·「경품」에서 행사마다 고친다.
export const DEFAULT_CFG = {
  gate: true,                       // 뽑기 전에 미션 화면을 보여 줄지
  missions: [
    { type: 'check', t: '포토존에서 사진 찍기', d: '행사장 포토존에서 사진을 찍어 주세요.', url: '' },
    { type: 'link', t: '인스타그램 팔로우', d: 'QR을 찍어 공식 인스타그램을 팔로우해 주세요.', url: '' },
    { type: 'survey', t: '만족도 조사', d: '짧은 설문에 답해 주세요. (1분)', url: '' },
  ],
  survey: {
    qs: ['오늘 행사는 전반적으로 만족스러우셨나요?', '전시된 제품·브랜드는 마음에 드셨나요?', '다음 행사에도 다시 오고 싶으신가요?'],
    memo: true,
    memoQ: '하고 싶은 말이 있다면 남겨 주세요 (선택)',
  },
  pin: '',                          // 스태프 확인 숫자(비우면 안 물어봄)
  sound: true,
  vol: 0.8,
  cover: 'LUCKY KUJI',              // 쿠지 종이 겉면 글씨
  theme: 'abai',                    // 화면 색: abai(초록 결·검정·흰색) / neon(보라 네온)
  logo: 'assets/abai-logo.png',     // 첫 화면·쿠지 종이에 쓰는 로고(비우면 행사 이름 글씨)
  pattern: true,                    // 속초 BI 무늬 꾸밈
  idle: 90,                         // 손을 안 대면 몇 초 뒤 첫 화면으로
  thanks: '스태프에게 이 화면을 보여 주세요!',
};

export const DEFAULT_PRIZES = [
  { grade: 'A', name: 'A상 경품', qty: 1, tier: 'top' },
  { grade: 'B', name: 'B상 경품', qty: 2, tier: 'top' },
  { grade: 'C', name: 'C상 경품', qty: 3 },
  { grade: 'D', name: 'D상 경품', qty: 5 },
  { grade: 'E', name: 'E상 경품', qty: 10 },
  { grade: 'F', name: 'F상 경품', qty: 20 },
  { grade: 'LAST', name: '라스트원상', qty: 1, last: true },
];

export const cfgOf = (c) => {
  const out = { ...DEFAULT_CFG, ...(c || {}) };
  out.survey = { ...DEFAULT_CFG.survey, ...((c || {}).survey || {}) };
  if (!Array.isArray(out.missions)) out.missions = DEFAULT_CFG.missions;
  return out;
};

// 「A」→「A상」, 라스트원상처럼 이미 긴 이름은 그대로
export const gradeLabel = (g) => (/^[A-Za-z0-9]{1,2}$/.test(g || '') ? `${g}상` : g === 'LAST' ? 'LAST ONE' : g || '?');
