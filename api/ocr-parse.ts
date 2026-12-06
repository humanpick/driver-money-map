declare const process: {
  env: Record<string, string | undefined>;
};

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'POST 요청만 지원합니다.' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ ok: false, error: '서버에 GEMINI_API_KEY가 설정되지 않았습니다.' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const { mode, imageBase64, mimeType = 'image/jpeg' } = body;

    if (!imageBase64 || (mode !== 'dispatch' && mode !== 'receipt')) {
      return res.status(400).json({ ok: false, error: 'mode(dispatch/receipt)와 imageBase64가 필요합니다.' });
    }

    const pureBase64 = String(imageBase64).replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '');

    const todayKST = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().split('T')[0];

    const prompt =
      mode === 'dispatch'
        ? `너는 한국 자동차 탁송/대리운전 배차 앱 스크린샷 분석기다.
이미지에서 아래 항목을 추출해 반드시 순수 JSON 객체만 반환해라(마크다운 코드블록 금지).
오늘 날짜(KST)는 ${todayKST}이다. 연도가 안 보이면 올해로 추정해라.
{
  "platform": "로지" | "아이콘" | "오픈마일" | "카카오T" | "티맵" | "기타어플",
  "date": "YYYY-MM-DD",
  "startTime": "HH:MM" (24시간제, 없으면 ""),
  "departure": "출발지 핵심 지역명/장소",
  "destination": "도착지 핵심 지역명/장소",
  "grossAmount": 숫자(원 단위 정수, 콤마 제외, 모르면 0),
  "feeRate": 숫자(기본 20),
  "uncertainFields": ["확신이 낮은 필드명 배열: platform, date, startTime, departure, destination, grossAmount 중 선택"]
}`
        : `너는 한국 탁송 기사의 경비 영수증(주유, 하이패스/톨비, 식대, 대중교통/복귀교통비) 분석기다.
이미지에서 아래 항목을 추출해 반드시 순수 JSON 객체만 반환해라(마크다운 코드블록 금지).
{
  "category": "주유비" | "톨비" | "식대" | "복귀교통비",
  "amount": 숫자(총 결제금액 정수, 콤마 제외, 모르면 0),
  "paymentMethod": "카드" | "현금",
  "suggestedCostType": "ADVANCE" (주유비·톨비 등 고객 대납 청구 성격) | "SELF" (식대·복귀교통비 등 기사 본인 경비),
  "uncertainFields": ["확신이 낮은 필드명 배열: category, amount, paymentMethod 중 선택"]
}`;

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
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

    const geminiJson = await geminiRes.json();
    if (!geminiRes.ok) {
      const msg = geminiJson?.error?.message || `Gemini API 오류 (${geminiRes.status})`;
      return res.status(502).json({ ok: false, error: msg });
    }

    const rawText = geminiJson?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    const parsed = JSON.parse(cleaned);

    return res.status(200).json({ ok: true, data: parsed });
  } catch (err: any) {
    return res.status(500).json({ ok: false, error: err?.message || 'OCR 분석 중 서버 오류가 발생했습니다.' });
  }
}
