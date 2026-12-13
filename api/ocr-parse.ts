declare const process: {
  env: Record<string, string | undefined>;
};

const VALID_PLATFORMS = ['로지', '아이콘', '오픈마일', '카카오T', '티맵', '기타어플'];

const OPENMILE_PATTERN =
  /헤이딜러|현대\s*인증\s*중고|오픈마일|openmile|(운행완료|기사배정|산재보험차감|고용보험차감|원천징수\s*차감)\s*-\s*\d{2,3}[가-힣]\d{4}|포인트출금/i;

const CANCELLED_EXPENSE_PATTERN =
  /승인\s*취소|결제\s*취소|매출\s*취소|거래\s*취소|전체\s*취소|부분\s*취소|취소\s*완료|취소\s*전표|환불|반품|무효/i;

const VALID_EXPENSE_CATEGORIES = [
  '대중교통',
  '숙박비',
  '식대',
  '주유·톨비(자비)',
  '차량공유',
  '통신비',
  '장비·소모품',
  '고정비',
  '보험료',
  '수수료·교육비',
  '업무추진비',
  '세금/원천징수',
  '기타',
];

const VALID_EVIDENCE_TYPES = ['신용카드', '체크카드', '현금영수증', '세금계산서', '계좌이체', '현금'];

function isOpenmileText(...texts: Array<string | undefined | null>): boolean {
  return texts.some((t) => OPENMILE_PATTERN.test(String(t || '')));
}

function sanitizeApiKey(raw?: string): string {
  return String(raw || '')
    .trim()
    .replace(/^['"]+|['"]+\$/g, '')
    .replace(/^GEMINI_API_KEY\s*=\s*/i, '')
    .trim();
}

function safeParseJson(rawText: string): any {
  const cleaned = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (!match) {
      throw new Error('AI 응답에서 JSON 데이터를 찾지 못했습니다.');
    }
    return JSON.parse(match[0]);
  }
}

function normalizeTime(val: any): string {
  const s = String(val || '').trim();
  if (!s) return '';
  const m = s.match(/(\d{1,2})\s*[:시]\s*(\d{1,2})?/);
  if (!m) return '';
  const hh = Number(m[1]);
  const mm = m[2] !== undefined ? Number(m[2]) : 0;
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return '';
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function normalizeDate(val: any, fallback: string): string {
  const s = String(val || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const full = s.match(/(\d{4})[./-]\s*(\d{1,2})[./-]\s*(\d{1,2})/);
  if (full) {
    return `${full[1]}-${String(Number(full[2])).padStart(2, '0')}-${String(Number(full[3])).padStart(2, '0')}`;
  }
  const shortYear = s.match(/^(\d{2})[./-](\d{1,2})[./-](\d{1,2})$/);
  if (shortYear) {
    return `20${shortYear[1]}-${String(Number(shortYear[2])).padStart(2, '0')}-${String(Number(shortYear[3])).padStart(2, '0')}`;
  }
  const md = s.match(/(\d{1,2})[./월-]\s*(\d{1,2})/);
  if (md) {
    const year = fallback.slice(0, 4);
    return `${year}-${String(Number(md[1])).padStart(2, '0')}-${String(Number(md[2])).padStart(2, '0')}`;
  }
  return fallback;
}

function normalizeGrossAmount(val: any): number {
  if (typeof val === 'number' && Number.isFinite(val)) {
    const n = Math.round(Math.abs(val));
    if (n > 0 && n < 1000) return n * 1000;
    return n;
  }
  const str = String(val || '').replace(/,/g, '').trim();
  const manMatch = str.match(/(\d+(?:\.\d+)?)\s*만/);
  if (manMatch) {
    return Math.round(Number(manMatch[1]) * 10000);
  }
  const digits = Number(str.replace(/[^0-9]/g, '')) || 0;
  if (digits > 0 && digits < 1000) return digits * 1000;
  return digits;
}

function normalizeSignedAmount(val: any): number {
  if (typeof val === 'number' && Number.isFinite(val)) {
    return Math.round(val);
  }
  const str = String(val || '').replace(/[\s,원]/g, '');
  const isNeg = str.startsWith('-');
  const digits = Number(str.replace(/[^0-9]/g, '')) || 0;
  return isNeg ? -digits : digits;
}

function normalizeDispatchItem(raw: any, todayKST: string) {
  const date = normalizeDate(raw?.date, todayKST);
  const startTime = normalizeTime(raw?.startTime);
  const endTime = normalizeTime(raw?.endTime);
  const departure = String(raw?.departure || '').trim();
  const destination = String(raw?.destination || '').trim();
  const grossAmount = normalizeGrossAmount(raw?.grossAmount);
  const memo = String(raw?.memo || '').trim();

  let platform = VALID_PLATFORMS.includes(raw?.platform) ? raw.platform : '로지';
  if (isOpenmileText(raw?.platform, departure, destination, memo)) {
    platform = '오픈마일';
  }

  const feeRateNum = Number(raw?.feeRate);
  const feeRate =
    platform === '기타어플' && Number.isFinite(feeRateNum) && feeRateNum >= 0 && feeRateNum <= 50
      ? feeRateNum
      : 20;

  // '완후'가 포함된 콜은 실제 마일리지/통장 입금이 확인되기 전까지 절대 입금 완료 처리하지 않음
  const hasWanhu = /완후/.test(`${memo} ${departure} ${destination} ${String(raw?.memo || '')}`);
  const isCashPaid =
    !hasWanhu && (Boolean(raw?.isCashPaid) || /\[현금\]|현금결제|현장현금|현금수령|현불/.test(memo));

  const uncertainSet = new Set<string>(
    Array.isArray(raw?.uncertainFields) ? raw.uncertainFields.map(String) : []
  );
  if (!departure) uncertainSet.add('departure');
  if (!destination) uncertainSet.add('destination');
  if (grossAmount <= 0) uncertainSet.add('grossAmount');

  return {
    platform,
    date,
    startTime,
    endTime,
    departure,
    destination,
    grossAmount,
    feeRate,
    memo,
    isCashPaid,
    uncertainFields: Array.from(uncertainSet),
  };
}

function normalizeExpenseBatchItem(raw: any, todayKST: string) {
  const date = normalizeDate(raw?.date, todayKST);
  const category = VALID_EXPENSE_CATEGORIES.includes(raw?.category) ? raw.category : '기타';
  const rawAmtStr = String(raw?.amount ?? 0).trim();
  const isNegative =
    rawAmtStr.startsWith('-') || (typeof raw?.amount === 'number' && raw.amount < 0);
  const amount = Math.round(Math.abs(Number(rawAmtStr.replace(/[^0-9.-]/g, '')) || 0));
  const merchant = String(raw?.merchant || raw?.memo || '').trim();
  const statusText = String(raw?.status || raw?.taxHint || '').trim();
  const evidenceType = VALID_EVIDENCE_TYPES.includes(raw?.evidenceType)
    ? raw.evidenceType
    : '신용카드';
  const taxHint = String(raw?.taxHint || '').trim();

  // 카드 승인취소·환불·마이너스 금액 차단
  const isCancelled =
    Boolean(raw?.isCancelled) ||
    isNegative ||
    CANCELLED_EXPENSE_PATTERN.test(`${merchant} ${statusText}`);

  const uncertainSet = new Set<string>(
    Array.isArray(raw?.uncertainFields) ? raw.uncertainFields.map(String) : []
  );
  if (amount <= 0) uncertainSet.add('amount');
  if (!merchant) uncertainSet.add('merchant');

  return {
    date,
    category,
    amount,
    merchant,
    evidenceType,
    taxHint,
    isCancelled,
    uncertainFields: Array.from(uncertainSet),
  };
}

function classifyMileageEntry(
  rawDesc: string,
  amount: number,
  platform = '아이콘'
): {
  kind: 'DEPOSIT_SETTLEMENT' | 'DEPOSIT_OTHER' | 'EXPENSE_DEDUCTION' | 'SKIP';
  expenseCategory?: string;
} {
  const desc = rawDesc.replace(/\s+/g, '');
  if (amount === 0) return { kind: 'SKIP' };

  if (amount > 0) {
    if (
      platform === '은행' ||
      platform === '오픈마일' ||
      desc.includes('후불입금') ||
      desc.includes('완)후불') ||
      desc.includes('운임입금') ||
      desc.includes('운행완료') ||
      desc.includes('타사입금') ||
      desc.includes('정산')
    ) {
      return { kind: 'DEPOSIT_SETTLEMENT' };
    }
    return { kind: 'DEPOSIT_OTHER' };
  }

  if (
    desc.includes('운행수수료') ||
    desc.includes('기사배정') ||
    desc === '출금' ||
    desc.includes('계좌출금') ||
    desc.includes('포인트출금')
  ) {
    return { kind: 'SKIP' };
  }
  if (desc.includes('산재보험') || desc.includes('고용보험')) {
    return { kind: 'EXPENSE_DEDUCTION', expenseCategory: '보험료' };
  }
  if (desc.includes('라이센스') || desc.includes('프로그램')) {
    return { kind: 'EXPENSE_DEDUCTION', expenseCategory: '고정비' };
  }
  if (desc.includes('원천징수')) {
    return { kind: 'EXPENSE_DEDUCTION', expenseCategory: '세금/원천징수' };
  }
  if (
    desc.includes('출금수수료') ||
    desc.includes('출금SMS') ||
    desc.includes('페널티') ||
    desc.includes('패널티')
  ) {
    return { kind: 'EXPENSE_DEDUCTION', expenseCategory: '수수료·교육비' };
  }
  return { kind: 'SKIP' };
}

function buildDispatchRules(todayKST: string): string {
  return `
[한국 탁송/대리 앱 배차·운행 내역 규칙]
오늘 날짜(KST)는 ${todayKST}이다.
1. 플랫폼 (최우선 판별 순서):
  - 화면 전체에 "오픈마일", "헤이딜러", "현대인증중고"(또는 "현대 인증중고") 오더/문구가 1건이라도 포함되어 있으면 반드시 "오픈마일" 내역서다. 해당 화면의 모든 행을 "오픈마일"로 통일해라(절대 "아이콘"으로 분류하지 말 것).
  - "I-Driver"/노란 배차팝업/상단 노란 "정산"+"운행내역" → "아이콘"
  - "상황실/이용개시번호/적요" 또는 연두색 "과거오더" → "로지"
  - 그 외 "카카오T" | "티맵" | "기타어플".
2. 날짜: 상단 조회 기간 연도를 MM-DD/MM/DD와 결합해 "YYYY-MM-DD". 없으면 올해(${todayKST.slice(0, 4)}).
3. 시각: 로지 과거오더 "배차"→startTime, "완료"→endTime. 아이콘 일자 아랫줄→startTime. 상태바 시계 금지.
4. 요금(grossAmount): 로지 과거오더("150-", "140-") 및 아이콘 운행내역("140", "195")는 천원 단위이므로 반드시 1,000을 곱해 원 단위 정수로 반환. 로지 상세의 "입금액(20%)"은 grossAmount로 쓰지 말 것.
5. 출발지/도착지: "탁/", "완후)", "++톨포]", "●홈서비스/톨포)" 등 업무 태그 제거 후 핵심 지역명만 추출. 말줄임("...")으로 안 보이면 ""로 두고 uncertainFields에 추가.
6. 메모 & 현금여부:
  - 로지 적요가 "현금"이거나 '현금수령', '현금완납', '현불' 등 현장에서 직접 현금을 받은 경우에만 memo 앞에 "[현금]"을 붙이고 isCashPaid: true.
  - 주의: 콜 내역이나 메모에 '완후'(완료 후불)라는 단어가 포함되어 있더라도 실제 입금 여부는 마일리지/계좌 내역으로 별도 확인해야 하므로 절대 isCashPaid를 true로 설정하지 말고 반드시 false로 반환할 것.
`.trim();
}

const OPENMILE_LEDGER_STYLE_RULE = `
[오픈마일 포인트(마일리지) 화면 전용 판별 지문 — 화면에 '오픈마일' 글자가 없어도 반드시 적용]
- 다음 시각적 UI나 문구 패턴 중 하나라도 보이면 무조건 ledgerPlatform을 "오픈마일"로 지정하라:
  1) 다크(검정) 배경 상단에 파란색 원형 'O' 로고 + '/ 포인트' 헤더, 파란 '포인트 출금 ->' 버튼, '날짜 별' / '오더 별' 토글 탭, 하단 '홈 / 오더목록 / 운행내역 / 내 계정' 탭바가 있는 화면
  2) 내역 문구가 '운행완료 - 차량번호(예: 150러6907)', '기사배정 - 차량번호', '산재보험차감 - 차량번호', '고용보험차감 - 차량번호', '원천징수 차감 - 차량번호', '포인트출금' 형식인 경우
- 오픈마일 포인트 내역 추출 규칙:
  * 날짜 헤더(예: '2026-08-30', '2026-08-27', '2026-08-26') 아래의 모든 행에 해당 날짜를 적용할 것.
  * 오른쪽 굵은 숫자(예: +110,000, -22,000, -555, -2,904, -500,000)가 amount이고, 그 아래 회색 숫자(예: 669,082)가 balance이다.
  * description에는 왼쪽 내역 텍스트(예: "운행완료 - 150러6907", "기사배정 - 150러6907", "산재보험차감 - 150러6907", "포인트출금")를 그대로 넣어라.
`.trim();

async function callGeminiEndpoint(url: string, apiKey: string, payload: any) {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { ok: res.ok, status: res.status, json };
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'POST 요청만 지원합니다.' });
  }

  const apiKey = sanitizeApiKey(process.env.GEMINI_API_KEY);
  if (!apiKey) {
    return res.status(500).json({
      ok: false,
      error: '서버에 GEMINI_API_KEY가 설정되지 않았습니다. Vercel 환경변수(Production & Preview)를 확인해 주세요.',
    });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const { mode, imageBase64, mimeType = 'image/jpeg' } = body;

    const validModes = [
      'dispatch',
      'receipt',
      'dispatch_list',
      'mileage_ledger',
      'expense_batch',
      'universal',
    ];
    if (!imageBase64 || !validModes.includes(mode)) {
      return res.status(400).json({
        ok: false,
        error: '유효한 mode와 imageBase64가 필요합니다.',
      });
    }

    const pureBase64 = String(imageBase64)
      .replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '')
      .trim();
    const todayKST = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().split('T')[0];

    let prompt = '';

    if (mode === 'universal') {
      prompt = `너는 한국 자동차 탁송·대리운전 기사의 만능 장부 분석기다.
오늘 날짜(KST)는 ${todayKST}이다.

먼저 이 이미지가 아래 3가지 중 어떤 화면인지 정확히 판별하고, 해당하는 배열에만 데이터를 빠짐없이 채워라(해당하지 않는 배열은 빈 배열 []).

[유형 A: 배차·운행 내역 (docType: "DISPATCH")]
- 콜 상세, 배차 수락 팝업, 로지 과거오더 표, 아이콘 운행내역 표, 오픈마일(헤이딜러·현대인증중고 포함)/카카오T/티맵 운행 내역
${buildDispatchRules(todayKST)}

[유형 B: 마일리지/포인트 입출금 내역 또는 은행 계좌 입출금 내역 (docType: "LEDGER")]
${OPENMILE_LEDGER_STYLE_RULE}
- 그 외 플랫폼 판별: 아이콘 노란색 "정산/입출금 내역"→"아이콘", 로지 연두색 "입출금내역"→"로지", 시중은행/카카오뱅크/토스뱅크/신한/국민/농협/기업 등의 계좌 입출금 내역→"은행"
- 금액(amount): 입금은 양수(+), 출금/차감은 음수(-) 정수. 줄바꿈 숫자("-400,00" + "0")는 반드시 합쳐서 -400000.
- balance: 잔액 정수(없으면 0).
- senderName: 은행 입금일 때 입금자명/거래처명(예: "홍길동", "(주)○○모터스"). 마일리지/포인트 내역이면 "".
- description: 내역명(예: "운행완료 - 150러6907", "기사배정 - 150러6907", "산재보험차감 - 150러6907", "완)후불입금", "산재보험", "원천징수", "라이센스결제", "운행수수료", 은행 적요 등).

[유형 C: 경비 영수증 · 교통/숙박 예약 스샷 · 카드/교통카드 이용내역 (docType: "EXPENSE")]
- 종이 영수증, 코레일톡(KTX/SRT), 티머니GO, 버스타고, 택시, 쏘카/그린카, 야놀자/여기어때, 통신요금, 카드사/간편결제 이용내역 목록
- 중요: "승인취소", "결제취소", "매출취소", "부분취소", "환불", "취소전표" 표시가 있거나 금액 앞에 마이너스(-)가 붙은 취소 내역 및 0원 건은 절대 expenses 배열에 포함하지 말고 완전히 제외해라.
- category는 반드시 아래 13개 중 1개:
  "대중교통" | "숙박비" | "식대" | "주유·톨비(자비)" | "차량공유" | "통신비" | "장비·소모품" | "고정비" | "보험료" | "수수료·교육비" | "업무추진비" | "세금/원천징수" | "기타"
- evidenceType은 반드시 아래 6개 중 1개:
  "신용카드" | "체크카드" | "현금영수증" | "세금계산서" | "계좌이체" | "현금"
- merchant: 상호명 또는 구간(예: "KTX 부산→광명", "문경휴게소", "SK에너지 주유소").
- taxHint: 세무 참고 20자 이내(없으면 "").

반드시 아래 형식의 순수 JSON 객체만 반환해라(마크다운 코드블록 및 설명 금지):
{
  "docType": "DISPATCH" | "LEDGER" | "EXPENSE",
  "ledgerPlatform": "아이콘" | "로지" | "오픈마일" | "은행" | "기타어플",
  "dispatches": [
    {
      "platform": "로지" | "아이콘" | "오픈마일" | "카카오T" | "티맵" | "기타어플",
      "date": "YYYY-MM-DD",
      "startTime": "HH:MM 또는 빈문자열",
      "endTime": "HH:MM 또는 빈문자열",
      "departure": "출발지",
      "destination": "도착지",
      "grossAmount": 0,
      "feeRate": 20,
      "memo": "요약 메모",
      "isCashPaid": false,
      "uncertainFields": []
    }
  ],
  "ledgerEntries": [
    {
      "date": "YYYY-MM-DD",
      "amount": 0,
      "balance": 0,
      "description": "내역명",
      "senderName": "입금자명 또는 빈문자열"
    }
  ],
  "expenses": [
    {
      "date": "YYYY-MM-DD",
      "category": "대중교통",
      "amount": 0,
      "merchant": "상호명/구간",
      "evidenceType": "신용카드",
      "taxHint": "",
      "isCancelled": false,
      "uncertainFields": []
    }
  ]
}`;
    } else if (mode === 'dispatch') {
      prompt = `너는 한국 자동차 탁송/대리운전 배차 앱 스크린샷 전문 분석기다.
${buildDispatchRules(todayKST)}

반드시 아래 형식의 순수 JSON 객체만 반환해라(마크다운 코드블록 및 설명 금지):
{
  "platform": "로지" | "아이콘" | "오픈마일" | "카카오T" | "티맵" | "기타어플",
  "date": "YYYY-MM-DD",
  "startTime": "HH:MM 또는 빈문자열",
  "endTime": "HH:MM 또는 빈문자열",
  "departure": "정제된 출발지",
  "destination": "정제된 도착지",
  "grossAmount": 숫자(원 단위 정수),
  "feeRate": 20,
  "memo": "핵심 메모 1줄 요약",
  "isCashPaid": false,
  "uncertainFields": []
}`;
    } else if (mode === 'receipt') {
      prompt = `너는 한국 탁송 기사의 경비 영수증(주유, 하이패스/톨비, 식대, 대중교통/복귀교통비) 전문 분석기다.
이미지에서 아래 항목을 추출해 반드시 순수 JSON 객체만 반환해라(마크다운 코드블록 금지).
{
  "category": "주유비" | "톨비" | "식대" | "복귀교통비",
  "amount": 숫자(총 결제금액 정수, 콤마 제외, 모르면 0),
  "paymentMethod": "카드" | "현금",
  "suggestedCostType": "ADVANCE" | "SELF",
  "uncertainFields": []
}`;
    } else if (mode === 'dispatch_list') {
      prompt = `너는 한국 자동차 탁송/대리운전 배차 앱의 콜 내역 전문 분석기다.
${buildDispatchRules(todayKST)}

이미지에 있는 모든 운행 기록을 위에서 아래 순서대로 빠짐없이 items 배열에 담아 반환해라(취소 건 제외).
반드시 순수 JSON 객체만 반환해라:
{
  "items": [
    {
      "platform": "로지" | "아이콘" | "오픈마일" | "카카오T" | "티맵" | "기타어플",
      "date": "YYYY-MM-DD",
      "startTime": "HH:MM 또는 빈문자열",
      "endTime": "HH:MM 또는 빈문자열",
      "departure": "정제된 출발지",
      "destination": "정제된 도착지",
      "grossAmount": 0,
      "feeRate": 20,
      "memo": "핵심 메모 1줄 요약",
      "isCashPaid": false,
      "uncertainFields": []
    }
  ]
}`;
    } else if (mode === 'mileage_ledger') {
      prompt = `너는 한국 자동차 탁송/대리 앱의 '입출금 내역' 및 은행 입금 내역 스크린샷 전문 분석기다.
오늘 날짜(KST)는 ${todayKST}이다.
${OPENMILE_LEDGER_STYLE_RULE}
"오픈마일", "헤이딜러", "현대인증중고" 문구가 있거나 위 오픈마일 포인트 화면 스타일이면 반드시 platform을 "오픈마일"로 반환해라.
입금은 양수(+), 출금은 음수(-) 정수로 반환하고, 줄바꿈 숫자는 반드시 합쳐서 읽어라.
반드시 순수 JSON 객체만 반환해라:
{
  "platform": "아이콘" | "로지" | "오픈마일" | "은행" | "기타어플",
  "entries": [
    {
      "date": "YYYY-MM-DD",
      "amount": 0,
      "balance": 0,
      "description": "내역명",
      "senderName": "입금자명 또는 빈문자열"
    }
  ]
}`;
    } else if (mode === 'expense_batch') {
      prompt = `너는 한국 자동차 탁송·대리운전 기사의 종합소득세 신고용 경비 영수증 및 카드·교통 이용내역 전문 분석기다.
오늘 날짜(KST)는 ${todayKST}이다.
"승인취소", "결제취소", "매출취소", "부분취소", "환불", 마이너스(-) 금액 및 0원 건은 절대 포함하지 말고 화면의 정상 결제 항목만 추출해라.
category: "대중교통"|"숙박비"|"식대"|"주유·톨비(자비)"|"차량공유"|"통신비"|"장비·소모품"|"고정비"|"보험료"|"수수료·교육비"|"업무추진비"|"세금/원천징수"|"기타"
evidenceType: "신용카드"|"체크카드"|"현금영수증"|"세금계산서"|"계좌이체"|"현금"
반드시 순수 JSON 객체만 반환해라:
{
  "items": [
    {
      "date": "YYYY-MM-DD",
      "category": "대중교통",
      "amount": 0,
      "merchant": "상호명 또는 구간",
      "evidenceType": "신용카드",
      "taxHint": "",
      "isCancelled": false,
      "uncertainFields": []
    }
  ]
}`;
    }

    const requestPayload = {
      contents: [
        {
          role: 'user',
          parts: [
            { text: prompt },
            { inlineData: { mimeType, data: pureBase64 } },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
      },
    };

    const proto = 'https';
    const aiStudioHost = ['generativelanguage', 'googleapis', 'com'].join('.');
    const vertexHost = ['aiplatform', 'googleapis', 'com'].join('.');
    const aiStudioUrl =
      proto + '://' + aiStudioHost + '/v1beta/models/gemini-2.5-flash:generateContent';
    const vertexExpressUrl =
      proto + '://' + vertexHost + '/v1/publishers/google/models/gemini-2.5-flash:generateContent';

    let result = await callGeminiEndpoint(aiStudioUrl, apiKey, requestPayload);

    if (!result.ok && apiKey.startsWith('AQ.') && [400, 401, 403].includes(result.status)) {
      const vertexResult = await callGeminiEndpoint(vertexExpressUrl, apiKey, requestPayload);
      if (vertexResult.ok) {
        result = vertexResult;
      } else {
        const aiMsg = result.json?.error?.message || `AI Studio 오류 (${result.status})`;
        const vxMsg = vertexResult.json?.error?.message || `Vertex 오류 (${vertexResult.status})`;
        return res.status(502).json({ ok: false, error: `${aiMsg} / ${vxMsg}` });
      }
    }

    if (!result.ok) {
      const msg = result.json?.error?.message || `Gemini API 오류 (${result.status})`;
      return res.status(502).json({ ok: false, error: msg });
    }

    const rawText = result.json?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    if (!rawText.trim()) {
      return res.status(502).json({
        ok: false,
        error: 'AI가 이미지를 판독하지 못했습니다. 조금 더 선명한 사진이나 스샷으로 시도해 주세요.',
      });
    }

    const parsed = safeParseJson(rawText);

    if (mode === 'universal') {
      const docType = ['DISPATCH', 'LEDGER', 'EXPENSE'].includes(parsed?.docType)
        ? parsed.docType
        : 'DISPATCH';

      const rawDispatches = (Array.isArray(parsed?.dispatches) ? parsed.dispatches : [])
        .map((it: any) => normalizeDispatchItem(it, todayKST))
        .filter((it: any) => it.grossAmount > 0 || it.departure || it.destination);

      const isOpenmileDispatchSheet = rawDispatches.some(
        (it: any) =>
          it.platform === '오픈마일' || isOpenmileText(it.departure, it.destination, it.memo)
      );

      const dispatches = isOpenmileDispatchSheet
        ? rawDispatches.map((it: any) => ({ ...it, platform: '오픈마일' }))
        : rawDispatches;

      const rawLedgerList = Array.isArray(parsed?.ledgerEntries) ? parsed.ledgerEntries : [];
      const hasOpenmileLedger = rawLedgerList.some((e: any) =>
        isOpenmileText(e?.description, e?.senderName)
      );

      let ledgerPlatform = String(parsed?.ledgerPlatform || '아이콘');
      if (
        ledgerPlatform !== '은행' &&
        (isOpenmileText(ledgerPlatform) || hasOpenmileLedger || isOpenmileDispatchSheet)
      ) {
        ledgerPlatform = '오픈마일';
      }

      const ledgerEntries = rawLedgerList.map((e: any) => {
        const date = normalizeDate(e?.date, todayKST);
        const amount = normalizeSignedAmount(e?.amount);
        const balance = Number(String(e?.balance ?? 0).replace(/[^0-9]/g, '')) || 0;
        const description = String(e?.description || '').trim();
        const senderName = String(e?.senderName || '').trim();
        const entryPlatform = isOpenmileText(description) ? '오픈마일' : ledgerPlatform;
        const classified = classifyMileageEntry(description, amount, entryPlatform);
        return {
          platform: entryPlatform,
          date,
          amount,
          balance,
          description,
          senderName,
          kind: classified.kind,
          expenseCategory: classified.expenseCategory || '',
        };
      });

      const expenses = (Array.isArray(parsed?.expenses) ? parsed.expenses : [])
        .map((it: any) => normalizeExpenseBatchItem(it, todayKST))
        .filter((it: any) => !it.isCancelled && (it.amount > 0 || it.merchant));

      return res.status(200).json({
        ok: true,
        data: { docType, ledgerPlatform, dispatches, ledgerEntries, expenses },
      });
    }

    if (mode === 'dispatch') {
      return res.status(200).json({ ok: true, data: normalizeDispatchItem(parsed, todayKST) });
    }

    if (mode === 'dispatch_list') {
      const rawItems = Array.isArray(parsed?.items)
        ? parsed.items
        : parsed && (parsed.departure || parsed.destination || parsed.grossAmount)
        ? [parsed]
        : [];
      const normalized = rawItems.map((it: any) => normalizeDispatchItem(it, todayKST));
      const isOpenmileSheet = normalized.some(
        (it: any) =>
          it.platform === '오픈마일' || isOpenmileText(it.departure, it.destination, it.memo)
      );
      const items = isOpenmileSheet
        ? normalized.map((it: any) => ({ ...it, platform: '오픈마일' }))
        : normalized;
      return res.status(200).json({ ok: true, data: { items } });
    }

    if (mode === 'mileage_ledger') {
      const rawEntries = Array.isArray(parsed?.entries) ? parsed.entries : [];
      const hasOpenmileRow = rawEntries.some((e: any) =>
        isOpenmileText(e?.description, e?.senderName)
      );
      let platform = String(parsed?.platform || '아이콘');
      if (platform !== '은행' && (isOpenmileText(platform) || hasOpenmileRow)) {
        platform = '오픈마일';
      }
      const entries = rawEntries.map((e: any) => {
        const date = normalizeDate(e?.date, todayKST);
        const amount = normalizeSignedAmount(e?.amount);
        const balance = Number(String(e?.balance ?? 0).replace(/[^0-9]/g, '')) || 0;
        const description = String(e?.description || '').trim();
        const senderName = String(e?.senderName || '').trim();
        const classified = classifyMileageEntry(description, amount, platform);
        return {
          date,
          amount,
          balance,
          description,
          senderName,
          kind: classified.kind,
          expenseCategory: classified.expenseCategory || '',
        };
      });
      return res.status(200).json({ ok: true, data: { platform, entries } });
    }

    if (mode === 'expense_batch') {
      const rawItems = Array.isArray(parsed?.items)
        ? parsed.items
        : parsed && (parsed.amount || parsed.merchant)
        ? [parsed]
        : [];
      const items = rawItems
        .map((it: any) => normalizeExpenseBatchItem(it, todayKST))
        .filter((it: any) => !it.isCancelled && (it.amount > 0 || it.merchant));
      return res.status(200).json({ ok: true, data: { items } });
    }

    const validCategories = ['주유비', '톨비', '식대', '복귀교통비'];
    const category = validCategories.includes(parsed?.category) ? parsed.category : '주유비';
    const amount = Number(String(parsed?.amount ?? 0).replace(/[^0-9]/g, '')) || 0;
    const paymentMethod = parsed?.paymentMethod === '현금' ? '현금' : '카드';
    const suggestedCostType = parsed?.suggestedCostType === 'SELF' ? 'SELF' : 'ADVANCE';
    const uncertainFields = Array.isArray(parsed?.uncertainFields) ? parsed.uncertainFields : [];
    if (amount <= 0 && !uncertainFields.includes('amount')) uncertainFields.push('amount');

    return res.status(200).json({
      ok: true,
      data: { category, amount, paymentMethod, suggestedCostType, uncertainFields },
    });
  } catch (err: any) {
    return res.status(500).json({
      ok: false,
      error: err?.message || 'OCR 분석 중 서버 오류가 발생했습니다.',
    });
  }
}
