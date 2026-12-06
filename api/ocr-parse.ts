declare const process: {
  env: Record<string, string | undefined>;
};

const VALID_PLATFORMS = ['로지', '아이콘', '오픈마일', '카카오T', '티맵', '기타어플'];

function sanitizeApiKey(raw?: string): string {
  return String(raw || '')
    .trim()
    .replace(/^['"]+|['"]+\$/g, '')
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
  const m = s.match(/(\d{4})[./-](\d{1,2})[./-](\d{1,2})/);
  if (m) {
    return `${m[1]}-${String(Number(m[2])).padStart(2, '0')}-${String(Number(m[3])).padStart(2, '0')}`;
  }
  return fallback;
}

function normalizeGrossAmount(val: any): number {
  if (typeof val === 'number' && Number.isFinite(val)) {
    const n = Math.round(val);
    // 로지 목록 등 천원 단위(예: 100 -> 100,000원, 70 -> 70,000원) 안전 보정
    if (n > 0 && n < 1000) return n * 1000;
    return Math.max(0, n);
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

function normalizeDispatchItem(raw: any, todayKST: string) {
  const platform = VALID_PLATFORMS.includes(raw?.platform) ? raw.platform : '로지';
  const date = normalizeDate(raw?.date, todayKST);
  const startTime = normalizeTime(raw?.startTime);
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
    departure,
    destination,
    grossAmount,
    feeRate,
    memo,
    uncertainFields: Array.from(uncertainSet),
  };
}

function buildDispatchRules(todayKST: string): string {
  return `
[한국 탁송/대리 앱 스크린샷 판별 및 정제 규칙]
오늘 날짜(KST)는 ${todayKST}이다. 연도나 날짜가 이미지에 없으면 오늘 날짜(${todayKST})를 사용한다.

1. 플랫폼(platform) 자동 판별:
- 왼쪽 상단 "I-Driver" 로고, 노란 헤더("배차 하시겠습니까?"), 검정 배경에 초록 라벨("출발/도착/요금/기타") → 반드시 "아이콘"
- "상황실 / 발주사 이용개시번호 / 요금 / 입금액 / 적요 / 출발지 / 도착지 / 오더번호" 상세 화면, 또는 상단 "정산·메뉴·환경설정" + "오더·배차·완료" 탭 목록 화면 → 반드시 "로지"
- "오픈마일", "카카오T", "티맵" 표기가 있으면 해당 값, 판별 불가 시 "기타어플"

2. 탁송료(grossAmount) 오인식 절대 금지 규칙:
- 로지 상세 화면의 "입금액"(예: 38,000원, 20,000원)은 수수료(20%)다. 절대 grossAmount로 쓰지 말고 반드시 "요금"(예: 190,000원, 100,000원)을 사용한다.
- 로지 목록 화면(출발지|도착지|요금 표)에서 요금 칸에 "100", "70", "150"처럼 3자리 이하 숫자가 적혀 있으면 천원 단위다. 반드시 1,000을 곱해 원 단위(100000, 70000, 150000)로 반환한다.
- 콤마와 "원"을 제외한 순수 정수만 반환한다.

3. 출발지(departure) / 도착지(destination) 정제 규칙:
- 앞뒤 업무 접두어와 태그("탁송)", "T)탁)", "완후)", "즉후/탁송)", "후불/", "16시출)", "", "#주유2만", "좌천역픽업/세미/", "●홈서비스/톨포/", 차량번호 등)는 주소에서 제거하고 핵심 지역명/장소명만 간결하게 남긴다.
- 예시1: "탁송)후불/좌천역픽업/세미/KCar부산직영점 상세:부산 기장군 장안읍 반룡리 897-1" → "부산 기장 KCar부산직영점"
- 예시2: "인천 계양구 동양동)●홈서비스/톨포/인천 계양구 동양동 622-13 (LG홈타운) 101동" → "인천 계양구 동양동"
- 예시3: "T)탁)완후)16시출)경남 진주시 천수로 244" → "경남 진주 천수로 244"
- 예시4: "탁)완후)사천동금동.가양라끄빌5차@/벤츠103로3591" → "사천 동금동 가양라끄빌5차"
- 예시5: "부산석대동원파크지하주차장/톨포" → "부산 석대동 동원파크"
- 목록 화면에서 칸이 좁아 출발지 지역명이 잘려 안 보이면(예: "즉후/탁송)#주유2만") 억지로 지어내지 말고 departure를 ""로 두고 uncertainFields에 "departure"를 넣는다.

4. 출발 시각(startTime) 추출 규칙:
- 적요의 "[K Car 1833-5005 15:15]", "[②도레미서비스 1555-2117 14:23]", 도착지 앞 "", 출발지 앞 "16시출)" 등에서 24시간제 "HH:MM"을 추출한다(예: "16시출" → "16:00").
- 휴대폰 맨 위 상태바 시계(예: "SKT 3:16", "SKT 1:39", "SKT 2:27")는 배차 시각이 아니므로 절대 사용하지 않는다. 배차 시각이 없으면 "".

5. 메모(memo) 요약 규칙:
- 발주사/상황실명(K Car, 도레미서비스 등), 결제방식(후불/법인후불/완후/즉후), 톨포 여부, 차량정보(42주8107 LF쏘나타, 벤츠 103로3591, 47저3076 그랜저), 특이사항(원천징수 3.3% 차감, #주유2만 등)이 있으면 45자 이내로 간결하게 한 줄 요약한다. 없으면 "".
`.trim();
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
  if (!apiKey.startsWith('AIza')) {
    return res.status(500).json({
      ok: false,
      error: `GEMINI_API_KEY 형식이 올바르지 않습니다(AIza로 시작해야 함, 현재 길이: ${apiKey.length}). Vercel 환경변수를 삭제 후 다시 등록해 주세요.`,
    });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const { mode, imageBase64, mimeType = 'image/jpeg' } = body;

    const validModes = ['dispatch', 'receipt', 'dispatch_list'];
    if (!imageBase64 || !validModes.includes(mode)) {
      return res.status(400).json({
        ok: false,
        error: 'mode(dispatch / receipt / dispatch_list)와 imageBase64가 필요합니다.',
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
  "departure": "정제된 출발지",
  "destination": "정제된 도착지",
  "grossAmount": 숫자(원 단위 정수),
  "feeRate": 20,
  "memo": "핵심 메모 1줄 요약",
  "uncertainFields": ["확신이 낮거나 잘린 필드명 배열: platform, date, startTime, departure, destination, grossAmount 중 선택"]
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
      prompt = `너는 한국 자동차 탁송/대리운전 배차 앱의 콜 내역(단건 상세 화면, 배차 수락 팝업, 배차/완료 목록 화면 모두 포함) 전문 분석기다.
${buildDispatchRules(todayKST)}

이미지에 운행 건이 1건만 있든(상세 화면·배차 팝업), 여러 건이 나열되어 있든(배차/완료 목록) 취소 건을 제외한 모든 운행 기록을 위에서 아래 순서대로 items 배열에 담아 반환해라.
목록 상단에 날짜가 한 번만 적혀 있으면 아래 모든 항목에도 같은 날짜를 적용해라.

반드시 아래 형식의 순수 JSON 객체만 반환해라(마크다운 코드블록 및 설명 금지):
{
  "items": [
    {
      "platform": "로지" | "아이콘" | "오픈마일" | "카카오T" | "티맵" | "기타어플",
      "date": "YYYY-MM-DD",
      "startTime": "HH:MM 또는 빈문자열",
      "departure": "정제된 출발지",
      "destination": "정제된 도착지",
      "grossAmount": 숫자(원 단위 정수),
      "feeRate": 20,
      "memo": "핵심 메모 1줄 요약",
      "uncertainFields": ["확신이 낮거나 잘린 필드명 배열"]
    }
  ]
}`;
    }

    const geminiRes = await fetch(
      `[https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=$](https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=$){encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: prompt },
                { inline_data: { mime_type: mimeType, data: pureBase64 } },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: 'application/json',
          },
        }),
      }
    );

    const rawBodyText = await geminiRes.text();
    let geminiJson: any = null;
    try {
      geminiJson = JSON.parse(rawBodyText);
    } catch {
      return res.status(502).json({
        ok: false,
        error: `Gemini 서버 응답 오류 (${geminiRes.status})`,
      });
    }

    if (!geminiRes.ok) {
      const msg = geminiJson?.error?.message || `Gemini API 오류 (${geminiRes.status})`;
      return res.status(502).json({ ok: false, error: msg });
    }

    const rawText = geminiJson?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    if (!rawText.trim()) {
      return res.status(502).json({
        ok: false,
        error: 'AI가 이미지를 판독하지 못했습니다. 조금 더 선명한 스샷으로 시도해 주세요.',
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

    // receipt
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
