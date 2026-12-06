import type { VercelRequest, VercelResponse } from '@vercel/node';

type ParseMode = 'dispatch' | 'receipt';

interface OcrRequestBody {
  mode?: ParseMode;
  imageBase64?: string; // 'data:image/jpeg;base64,...' 또는 순수 base64 문자열
  mimeType?: string;
}

const VALID_PLATFORMS = ['로지', '아이콘', '오픈마일', '카카오T', '티맵', '기타어플'] as const;
const VALID_CATEGORIES = ['주유비', '톨비', '식대', '복귀교통비'] as const;

const getTodayKSTDate = () => {
  const now = new Date();
  const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  return kst.toISOString().split('T')[0];
};

const sanitizeDigits = (val: unknown): number => {
  if (typeof val === 'number' && Number.isFinite(val)) return Math.max(0, Math.round(val));
  if (typeof val === 'string') {
    const cleaned = val.replace(/[^0-9]/g, '');
    return cleaned ? Number(cleaned) : 0;
  }
  return 0;
};

const normalizeDate = (val: unknown, fallbackDate: string): string => {
  if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val.trim())) {
    return val.trim();
  }
  return fallbackDate;
};

const normalizeTime = (val: unknown): string => {
  if (typeof val === 'string' && /^([01]\d|2[0-3]):([0-5]\d)$/.test(val.trim())) {
    return val.trim();
  }
  return '';
};

const stripDataUrlPrefix = (raw: string, fallbackMime: string) => {
  const trimmed = raw.trim();
  const match = trimmed.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (match) {
    return { mimeType: match[1], base64: match[2] };
  }
  return { mimeType: fallbackMime || 'image/jpeg', base64: trimmed };
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'POST 요청만 지원합니다.' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({
      ok: false,
      error: '서버 환경변수 GEMINI_API_KEY가 설정되지 않았습니다.',
    });
  }

  try {
    const body: OcrRequestBody =
      typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const mode: ParseMode = body.mode === 'receipt' ? 'receipt' : 'dispatch';

    if (!body.imageBase64 || typeof body.imageBase64 !== 'string') {
      return res.status(400).json({ ok: false, error: '이미지 데이터가 누락되었습니다.' });
    }

    const { mimeType, base64 } = stripDataUrlPrefix(
      body.imageBase64,
      body.mimeType || 'image/jpeg'
    );

    // 2MB 초과 base64 방어 (프론트에서 1024px 압축 전송 권장)
    if (base64.length > 3_000_000) {
      return res.status(413).json({
        ok: false,
        error: '이미지 용량이 너무 큽니다. 해상도를 낮춰 다시 시도해 주세요.',
      });
    }

    const todayKST = getTodayKSTDate();

    const dispatchPrompt = `
당신은 한국 탁송·대리 운전 배차 내역 스크린샷을 분석하는 OCR 데이터 추출기입니다.
기준 오늘 날짜(KST): ${todayKST}

이미지에서 다음 정보를 추출해 JSON으로만 반환하세요.
1. type: 반드시 "dispatch"
2. platform: "로지", "아이콘", "오픈마일", "카카오T", "티맵", "기타어플" 중 가장 적합한 값 (확실하지 않으면 "기타어플")
3. date: 운행 날짜 "YYYY-MM-DD" (연도가 없으면 기준 날짜의 연도 사용, 날짜 표기가 없으면 "${todayKST}")
4. startTime: 출발 시각 "HH:mm" (없으면 "")
5. departure: 출발지 지명/단지명 (없으면 "")
6. destination: 도착지 지명/단지명 (없으면 "")
7. grossAmount: 총 탁송료 숫자 (쉼표·원 기호 제거한 정수, 없으면 0)
8. feeRate: 수수료율 숫자 (기본 20, 화면에 명확히 표기된 경우만 해당 숫자)
9. uncertainFields: 글자가 흐리거나 빛 번짐·잘림 등으로 오인식 가능성이 있는 필드명 배열 ("platform", "date", "startTime", "departure", "destination", "grossAmount" 중 선택)
`.trim();

    const receiptPrompt = `
당신은 한국 탁송·대리 기사의 주유·톨비·식대·복귀교통비 영수증 사진을 분석하는 OCR 데이터 추출기입니다.
기준 오늘 날짜(KST): ${todayKST}

이미지에서 다음 정보를 추출해 JSON으로만 반환하세요.
1. type: 반드시 "receipt"
2. date: 결제 날짜 "YYYY-MM-DD" (없으면 "${todayKST}")
3. category: "주유비", "톨비", "식대", "복귀교통비" 중 가장 적합한 값
4. merchantName: 가맹점/상호/주유소명 (없으면 "")
5. amount: 총 결제 금액 숫자 (쉼표·원 기호 제거한 정수, 없으면 0)
6. paymentMethod: 영수증에 신용카드·체크·승인번호·카드번호가 있으면 "카드", 현금/현금영수증 위주면 "현금"
7. suggestedCostType: 주유비 또는 톨비면 "ADVANCE"(고객/거래처 대납 청구 우선), 식대 또는 복귀교통비면 "SELF"(기사 본인 경비 우선)
8. uncertainFields: 오인식 가능성이 있는 필드명 배열 ("date", "category", "amount", "paymentMethod" 중 선택)
`.trim();

    const responseSchema =
      mode === 'dispatch'
        ? {
            type: 'OBJECT',
            properties: {
              type: { type: 'STRING' },
              platform: { type: 'STRING', enum: [...VALID_PLATFORMS] },
              date: { type: 'STRING' },
              startTime: { type: 'STRING' },
              departure: { type: 'STRING' },
              destination: { type: 'STRING' },
              grossAmount: { type: 'INTEGER' },
              feeRate: { type: 'INTEGER' },
              uncertainFields: { type: 'ARRAY', items: { type: 'STRING' } },
            },
            required: [
              'type',
              'platform',
              'date',
              'startTime',
              'departure',
              'destination',
              'grossAmount',
              'feeRate',
              'uncertainFields',
            ],
          }
        : {
            type: 'OBJECT',
            properties: {
              type: { type: 'STRING' },
              date: { type: 'STRING' },
              category: { type: 'STRING', enum: [...VALID_CATEGORIES] },
              merchantName: { type: 'STRING' },
              amount: { type: 'INTEGER' },
              paymentMethod: { type: 'STRING', enum: ['카드', '현금'] },
              suggestedCostType: { type: 'STRING', enum: ['SELF', 'ADVANCE'] },
              uncertainFields: { type: 'ARRAY', items: { type: 'STRING' } },
            },
            required: [
              'type',
              'date',
              'category',
              'merchantName',
              'amount',
              'paymentMethod',
              'suggestedCostType',
              'uncertainFields',
            ],
          };

    const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
      apiKey
    )}`;

    const geminiRes = await fetch(geminiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              { text: mode === 'dispatch' ? dispatchPrompt : receiptPrompt },
              {
                inlineData: {
                  mimeType,
                  data: base64,
                },
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
          responseSchema,
        },
      }),
    });

    if (!geminiRes.ok) {
      const errText = await geminiRes.text();
      return res.status(502).json({
        ok: false,
        error: `Gemini Vision API 오류 (${geminiRes.status}): ${errText.slice(0, 200)}`,
      });
    }

    const geminiJson = await geminiRes.json();
    const rawText =
      geminiJson?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';

    let parsed: any = {};
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return res.status(502).json({
        ok: false,
        error: 'AI 응답을 JSON으로 파싱하지 못했습니다.',
      });
    }

    const uncertainFields = Array.isArray(parsed.uncertainFields)
      ? parsed.uncertainFields.filter((f: unknown) => typeof f === 'string')
      : [];

    if (mode === 'dispatch') {
      const platform = (VALID_PLATFORMS as readonly string[]).includes(parsed.platform)
        ? parsed.platform
        : '기타어플';
      const grossAmount = sanitizeDigits(parsed.grossAmount);
      const feeRate =
        typeof parsed.feeRate === 'number' && parsed.feeRate >= 0 && parsed.feeRate <= 100
          ? Math.round(parsed.feeRate)
          : 20;

      if (grossAmount <= 0 && !uncertainFields.includes('grossAmount')) {
        uncertainFields.push('grossAmount');
      }

      return res.status(200).json({
        ok: true,
        data: {
          type: 'dispatch',
          platform,
          date: normalizeDate(parsed.date, todayKST),
          startTime: normalizeTime(parsed.startTime),
          departure: typeof parsed.departure === 'string' ? parsed.departure.trim() : '',
          destination: typeof parsed.destination === 'string' ? parsed.destination.trim() : '',
          grossAmount,
          feeRate,
          uncertainFields,
        },
      });
    }

    const category = (VALID_CATEGORIES as readonly string[]).includes(parsed.category)
      ? parsed.category
      : '주유비';
    const amount = sanitizeDigits(parsed.amount);
    const paymentMethod: '카드' | '현금' =
      parsed.paymentMethod === '현금' ? '현금' : '카드';
    const suggestedCostType: 'SELF' | 'ADVANCE' =
      parsed.suggestedCostType === 'SELF'
        ? 'SELF'
        : category === '식대' || category === '복귀교통비'
        ? 'SELF'
        : 'ADVANCE';

    if (amount <= 0 && !uncertainFields.includes('amount')) {
      uncertainFields.push('amount');
    }

    return res.status(200).json({
      ok: true,
      data: {
        type: 'receipt',
        date: normalizeDate(parsed.date, todayKST),
        category,
        merchantName:
          typeof parsed.merchantName === 'string' ? parsed.merchantName.trim() : '',
        amount,
        paymentMethod,
        suggestedCostType,
        uncertainFields,
      },
    });
  } catch (err: any) {
    return res.status(500).json({
      ok: false,
      error: err?.message || 'OCR 분석 중 서버 오류가 발생했습니다.',
    });
  }
}
