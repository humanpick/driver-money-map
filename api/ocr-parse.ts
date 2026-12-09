declare const process: {
  env: Record<string, string | undefined>;
};

const VALID_PLATFORMS = ['로지', '아이콘', '오픈마일', '카카오T', '티맵', '기타어플'];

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
  const platform = VALID_PLATFORMS.includes(raw?.platform) ? raw.platform : '로지';
  const date = normalizeDate(raw?.date, todayKST);
  const startTime = normalizeTime(raw?.startTime);
  const endTime = normalizeTime(raw?.endTime);
  const departure = String(raw?.departure || '').trim();
  const destination = String(raw?.destination || '').trim();
  const grossAmount = normalizeGrossAmount(raw?.grossAmount);
  const feeRateNum = Number(raw?.feeRate);
  const feeRate =
    platform === '기타어플' && Number.isFinite(feeRateNum) && feeRateNum >= 0 && feeRateNum <= 50
      ? feeRateNum
      : 20;
  const memo = String(raw?.memo || '').trim();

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
    uncertainFields: Array.from(uncertainSet),
  };
}

function normalizeExpenseBatchItem(raw: any, todayKST: string) {
  const date = normalizeDate(raw?.date, todayKST);
  const category = VALID_EXPENSE_CATEGORIES.includes(raw?.category) ? raw.category : '기타';
  const amount = Math.round(Math.abs(Number(String(raw?.amount ?? 0).replace(/[^0-9.-]/g, '')) || 0));
  const merchant = String(raw?.merchant || raw?.memo || '').trim();
  const evidenceType = VALID_EVIDENCE_TYPES.includes(raw?.evidenceType)
    ? raw.evidenceType
    : '신용카드';
  const taxHint = String(raw?.taxHint || '').trim();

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
    uncertainFields: Array.from(uncertainSet),
  };
}

function buildDispatchRules(todayKST: string): string {
  return `
[한국 탁송/대리 앱 스크린샷 판별 및 정제 규칙]
오늘 날짜(KST)는 ${todayKST}이다.

1. 플랫폼(platform) 자동 판별:
- "I-Driver" 로고, 노란 배차 팝업("배차 하시겠습니까?"), 또는 상단 "조회·배차·완료·메뉴·정산(노란색)" + "일별수입·입출금내역·운행내역" 화면 → 반드시 "아이콘"
- "상황실 / 발주사 이용개시번호 / 요금 / 입금액 / 적요" 상세창, "정산·메뉴·환경설정 + 오더·배차·완료" 화면, 또는 상단 "일별수입·월별수입·입출금내역·과거오더(연두색)" + "날짜·배차·완료·출발지·도착지·요금·적요" 표 → 반드시 "로지"
- "오픈마일", "카카오T", "티맵" 표기가 있으면 해당 값, 판별 불가 시 "기타어플"

2. 날짜(date) 및 연도 추출 규칙:
- 상단 조회 기간 입력칸에 "2026-08-01 ~ 2026-08-31", "2026-09-01", "2026-10-..." 등 연도가 보이면 반드시 그 연도를 각 행의 MM-DD / MM/DD와 결합해 "YYYY-MM-DD"로 만든다.
- 연도가 전혀 안 보이면 올해(${todayKST.slice(0, 4)})를 사용한다. 날짜 자체가 없으면 "${todayKST}".

3. 출발 시각(startTime) / 도착 시각(endTime) 추출 규칙:
- 로지 과거오더 표: "배차" 열 → startTime("HH:MM"), "완료" 열 → endTime("HH:MM") 둘 다 추출한다.
- 아이콘 운행내역 표: "일자" 열의 아랫줄 시각 → startTime("HH:MM"), endTime은 "".
- 로지 상세창/아이콘 팝업: 적요 "[K Car ... 15:15]", "", "16시출)" 등에서 startTime 추출.
- 휴대폰 맨 위 상태바 시계는 절대 사용하지 않는다.

4. 탁송료(grossAmount) 오인식 절대 금지 규칙:
- 로지 과거오더 표의 요금 열("150-", "140-", "138-", "50-", "10-")은 하이픈(-)이 붙은 천원 단위다. 반드시 1,000을 곱해 원 단위로 반환한다.
- 아이콘 운행내역 표의 파란 요금 열("140", "143", "195", "35", "40", "80") 및 로지 배차목록 요금도 천원 단위다. 반드시 1,000을 곱해 원 단위 정수로 반환한다.
- 로지 상세 화면의 "입금액"(20% 수수료)은 절대 grossAmount로 쓰지 말고 반드시 "요금"을 사용한다.

5. 출발지(departure) / 도착지(destination) 정제 규칙:
- 앞뒤 업무 태그("탁/", "탁)", "T)탁)", "완후)", "즉후/탁송)", "후불탁송/", "탁/@/", "++톨포]", "톨포]", "적요)", "*/#", "!", "*", "●홈서비스/톨포)" 등)는 주소에서 제거하고 핵심 지역명/장소명만 남긴다.
- 표 칸이 좁아 말줄임("...")으로 지역명이 아예 안 보이는 경우는 억지로 추측하지 말고 ""로 두고 uncertainFields에 넣는다.
- 지역명이 일부만 보이고 잘린 경우는 보이는 지역명을 적되 uncertainFields에도 추가한다.

6. 메모(memo) 요약 규칙:
- 로지 과거오더의 "적요" 열("현금", "후완")은 메모 맨 앞에 "[현금]" 또는 "[후완]"으로 표기한다.
- 로지 과거오더 화면 하단에 고정 표시된 "상황실명/전화번호/오더번호"는 모든 행에 복붙하지 마라.
- 그 외 주유 조건, 톨포, 홈서비스, 1톤, 카드, 차량번호, 원천징수 3.3% 등 핵심 조건이 있으면 45자 이내로 요약한다.
`.trim();
}

function classifyMileageEntry(rawDesc: string, amount: number): {
  kind: 'DEPOSIT_SETTLEMENT' | 'DEPOSIT_OTHER' | 'EXPENSE_DEDUCTION' | 'SKIP';
  expenseCategory?: string;
} {
  const desc = rawDesc.replace(/\s+/g, '');
  if (amount === 0) return { kind: 'SKIP' };

  if (amount > 0) {
    if (desc.includes('후불입금') || desc.includes('완)후불') || desc.includes('운임입금')) {
      return { kind: 'DEPOSIT_SETTLEMENT' };
    }
    return { kind: 'DEPOSIT_OTHER' };
  }

  if (desc.includes('운행수수료') || desc === '출금' || desc.includes('계좌출금')) {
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

    const validModes = ['dispatch', 'receipt', 'dispatch_list', 'mileage_ledger', 'expense_batch'];
    if (!imageBase64 || !validModes.includes(mode)) {
      return res.status(400).json({
        ok: false,
        error:
          'mode(dispatch / receipt / dispatch_list / mileage_ledger / expense_batch)와 imageBase64가 필요합니다.',
      });
    }

    const pureBase64 = String(imageBase64).replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '').trim();
    const todayKST = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().split('T')[0];

    let prompt = '';

    if (mode === 'dispatch') {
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
  "uncertainFields": ["확신이 낮거나 잘린 필드명 배열: platform, date, startTime, endTime, departure, destination, grossAmount 중 선택"]
}`;
    } else if (mode === 'receipt') {
      prompt = `너는 한국 탁송 기사의 경비 영수증(주유, 하이패스/톨비, 식대, 대중교통/복귀교통비) 전문 분석기다.
이미지에서 아래 항목을 추출해 반드시 순수 JSON 객체만 반환해라(마크다운 코드블록 금지).
{
  "category": "주유비" | "톨비" | "식대" | "복귀교통비",
  "amount": 숫자(총 결제금액 정수, 콤마 제외, 모르면 0),
  "paymentMethod": "카드" | "현금",
  "suggestedCostType": "ADVANCE" (주유비·톨비 등 고객 대납 청구 성격) | "SELF" (식대·복귀교통비 등 기사 본인 경비),
  "uncertainFields": ["확신이 낮은 필드명 배열: category, amount, paymentMethod 중 선택"]
}`;
    } else if (mode === 'dispatch_list') {
      prompt = `너는 한국 자동차 탁송/대리운전 배차 앱의 콜 내역(단건 상세, 배차 수락 팝업, 배차 목록, 로지 과거오더, 아이콘 운행내역 모두 포함) 전문 분석기다.
${buildDispatchRules(todayKST)}

이미지에 있는 모든 운행 기록을 위에서 아래 순서대로 빠짐없이 items 배열에 담아 반환해라(취소 건 제외).
행 수가 많아도 끝까지 한 건도 누락하지 마라.

반드시 아래 형식의 순수 JSON 객체만 반환해라(마크다운 코드블록 및 설명 금지):
{
  "items": [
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
      "uncertainFields": ["확신이 낮거나 잘린 필드명 배열"]
    }
  ]
}`;
    } else if (mode === 'mileage_ledger') {
      prompt = `너는 한국 자동차 탁송/대리 앱(아이콘 I-Driver, 로지 등)의 '입출금 내역(마일리지·적립금)' 및 은행 입금 내역 스크린샷 전문 분석기다.
오늘 날짜(KST)는 ${todayKST}이다.

[추출 규칙]
1. 플랫폼 판별: 상단 노란색 "정산 / 입출금 내역" 화면이면 "아이콘", 연두색 "입출금내역" 화면이면 "로지", 은행 앱이면 "은행".
2. 연도 추출: 상단 조회 기간의 연도를 각 행의 MM/DD와 결합해 "YYYY-MM-DD"로 반환한다.
3. 금액(amount) 부호 및 줄바꿈 보정:
   - 파란색 입금은 양수(+), 빨간색 출금/차감은 음수(-) 정수로 반환한다.
   - 좁은 칸 때문에 "-400,00" 다음 줄에 "0"이 내려온 경우 반드시 합쳐서 -400000으로 읽는다.
4. 잔액(balance): 각 행의 잔액 숫자를 정수로 반환한다(없으면 0).
5. 내역(description): 화면의 내역명을 정확히 추출한다.

반드시 아래 형식의 순수 JSON 객체만 반환해라(마크다운 코드블록 및 설명 금지):
{
  "platform": "아이콘" | "로지" | "은행" | "기타어플",
  "entries": [
    {
      "date": "YYYY-MM-DD",
      "amount": 숫자(입금 양수, 출금 음수 정수),
      "balance": 숫자(잔액 정수, 모르면 0),
      "description": "내역명"
    }
  ]
}`;
    } else if (mode === 'expense_batch') {
      prompt = `너는 한국 자동차 탁송·대리운전 기사의 종합소득세 신고용 경비 영수증 및 카드·교통 이용내역 전문 분석기다.
오늘 날짜(KST)는 ${todayKST}이다.

[지원 이미지 유형]
- 종이 영수증 사진 1건 (식당, 휴게소, 숙박/모텔, 택시, 시외버스 승차권, 편의점, 주유소, 주차장, 마트/철물점 장비 구매 등)
- 모바일 결제/예약 스샷 (코레일톡 KTX/SRT, 티머니GO, 버스타고, 카카오T, 쏘카/그린카, 야놀자/여기어때, SKT/KT/LGU+ 통신요금 청구서, 카드 승인 문자/알림)
- 카드사 앱, 교통카드(K-패스/레일플러스/티머니), 간편결제(네이버페이/카카오페이/쿠팡) 이용내역 목록 스샷 (여러 건 전부 추출)

[분류 규칙 - 반드시 아래 13개 중 정확히 1개 선택]
1. "대중교통": KTX, SRT, 무궁화/ITX, 고속/시외버스, 시내/광역버스, 지하철, 택시, 카카오T, 티머니, 레일플러스, K-패스
2. "숙박비": 모텔, 호텔, 게스트하우스, 야놀자, 여기어때, 사우나/찜질방(출장 숙박)
3. "식대": 식당, 휴게소, 국밥/김밥/분식, 카페/커피, 편의점 식음료
4. "주유·톨비(자비)": 주유소, 전기차 충전, 한국도로공사/하이패스/민자고속도로 통행료, 주차장
5. "차량공유": 쏘카, 그린카, 투루카, 단기 렌터카
6. "통신비": SKT, KT, LGU+, 알뜰폰 휴대폰 요금, 데이터 요금
7. "장비·소모품": 다이소, 쿠팡, 차량용 충전기, 거치대, 점프스타터, 보조배터리, 장갑, 작업복/근무복, 세차/타이어수리키트 등 업무 용품
8. "고정비": 로지, 아이콘, 오픈마일 등 배차 프로그램비·라이센스·월정액
9. "보험료": 탁송보험, 대리운전보험, 산재보험, 고용보험, KB/DB/삼성/현대 등 업무 보험
10. "수수료·교육비": 출금수수료, 이체수수료, SMS수수료, 면허/안전교육비, 협회비, 페널티
11. "업무추진비": 거래처/매매상사/상황실 식사·선물·경조사비
12. "세금/원천징수": 3.3% 원천징수, 사업소득세 납부 내역
13. "기타": 위 항목에 해당하지 않는 기타 업무 지출

[추출 규칙]
- 취소된 결제("승인취소", "취소", "환불", 금액 0원)는 items에 넣지 마라.
- 목록 스샷이면 화면에 보이는 모든 정상 결제 행을 빠짐없이 순서대로 추출해라.
- 날짜: 상단 조회 기간이나 영수증 거래일시에서 연도를 정확히 읽어 "YYYY-MM-DD"로 만든다(연도가 안 보이면 ${todayKST.slice(0, 4)}).
- 금액: 반드시 실제 결제 총액(할인 후 최종 결제금액)을 원 단위 양수 정수로 추출한다.
- merchant: 상호명 또는 승차 구간을 간결하게 적는다(예: "KTX 부산→광명", "문경휴게소", "SKT 통신요금").
- evidenceType: 반드시 "신용카드" | "체크카드" | "현금영수증" | "세금계산서" | "계좌이체" | "현금" 중 선택.
- taxHint: 세무상 확인이 필요한 경우만 20자 이내 짧은 팁(예: "대납 청구건이면 경비 제외", "3만원초과 적격증빙 확인", "기납부세액(경비제외)"). 정상이면 "".

반드시 아래 형식의 순수 JSON 객체만 반환해라(마크다운 코드블록 및 설명 금지):
{
  "items": [
    {
      "date": "YYYY-MM-DD",
      "category": "대중교통" | "숙박비" | "식대" | "주유·톨비(자비)" | "차량공유" | "통신비" | "장비·소모품" | "고정비" | "보험료" | "수수료·교육비" | "업무추진비" | "세금/원천징수" | "기타",
      "amount": 숫자(원 단위 양수 정수),
      "merchant": "상호명 또는 구간/내용",
      "evidenceType": "신용카드" | "체크카드" | "현금영수증" | "세금계산서" | "계좌이체" | "현금",
      "taxHint": "짧은 세무 참고 또는 빈문자열",
      "uncertainFields": ["확신이 낮은 필드명 배열: date, amount, category, merchant 중 선택"]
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
        return res.status(502).json({
          ok: false,
          error: `${aiMsg} / ${vxMsg}`,
        });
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

    if (mode === 'dispatch') {
      const normalized = normalizeDispatchItem(parsed, todayKST);
      return res.status(200).json({ ok: true, data: normalized });
    }

    if (mode === 'dispatch_list') {
      const rawItems = Array.isArray(parsed?.items)
        ? parsed.items
        : parsed && (parsed.departure || parsed.destination || parsed.grossAmount)
        ? [parsed]
        : [];
      const items = rawItems.map((it: any) => normalizeDispatchItem(it, todayKST));
      return res.status(200).json({ ok: true, data: { items } });
    }

    if (mode === 'mileage_ledger') {
      const platform = String(parsed?.platform || '아이콘');
      const rawEntries = Array.isArray(parsed?.entries) ? parsed.entries : [];
      const entries = rawEntries.map((e: any) => {
        const date = normalizeDate(e?.date, todayKST);
        const amount = normalizeSignedAmount(e?.amount);
        const balance = Number(String(e?.balance ?? 0).replace(/[^0-9]/g, '')) || 0;
        const description = String(e?.description || '').trim();
        const classified = classifyMileageEntry(description, amount);
        return {
          date,
          amount,
          balance,
          description,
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
        .filter((it: any) => it.amount > 0 || it.merchant);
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
