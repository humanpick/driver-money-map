import React, { useState, useRef } from 'react';
import {
  Camera,
  X,
  AlertTriangle,
  Trash2,
  PlusCircle,
  CheckCircle2,
  Download,
  Info,
} from 'lucide-react';

export const TAX_EXPENSE_CATEGORIES = [
  { value: '대중교통', label: '대중교통 (KTX·버스·지하철·택시)', taxAccount: '여비교통비' },
  { value: '숙박비', label: '숙박비 (출장 모텔·호텔)', taxAccount: '여비교통비(숙박)' },
  { value: '식대', label: '식대 (휴게소·식당·음료)', taxAccount: '복리후생비(식대)' },
  { value: '주유·톨비(자비)', label: '주유·톨비 (기사 본인부담·톨포)', taxAccount: '차량유지비/통행료' },
  { value: '차량공유', label: '차량공유 (쏘카·그린카)', taxAccount: '여비교통비(차량임차)' },
  { value: '통신비', label: '통신비 (휴대폰·데이터 요금)', taxAccount: '통신비' },
  { value: '장비·소모품', label: '장비·소모품 (충전기·거치대·근무복)', taxAccount: '소모품비' },
  { value: '고정비', label: '고정비 (프로그램비·라이센스)', taxAccount: '지급수수료(프로그램)' },
  { value: '보험료', label: '보험료 (탁송·대리·산재·고용보험)', taxAccount: '보험료' },
  { value: '수수료·교육비', label: '수수료·교육비 (출금수수료·안전교육)', taxAccount: '지급수수료/교육비' },
  { value: '업무추진비', label: '업무추진비 (거래처 식사·경조사)', taxAccount: '업무추진비(접대비)' },
  { value: '세금/원천징수', label: '세금/원천징수 (3.3% 기납부세액)', taxAccount: '기납부세액(경비제외·환급용)' },
  { value: '기타', label: '기타 업무 경비', taxAccount: '잡비/기타경비' },
];

const EVIDENCE_TYPES = ['신용카드', '체크카드', '현금영수증', '세금계산서', '계좌이체', '현금'];
const EXPENSE_PLATFORMS = ['공통', '로지', '아이콘', '오픈마일', '카카오T', '티맵', '기타어플'];

export interface ExpenseRecordItem {
  id: string;
  date: string;
  category: string;
  amount: number;
  memo: string;
  platform?: string;
}

interface ParsedExpenseItem {
  tempId: string;
  selected: boolean;
  isDuplicate: boolean;
  duplicateReason?: string;
  date: string;
  category: string;
  platform: string;
  amount: string;
  merchant: string;
  evidenceType: string;
  taxHint: string;
  uncertainFields: string[];
}

interface ExpenseReceiptUploadProps {
  supabase: any;
  userId: string;
  existingExpenses: ExpenseRecordItem[];
  onExpensesSaved: (newExpenses: ExpenseRecordItem[]) => void;
}

const getTodayKST = () => {
  const now = new Date();
  const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  return kst.toISOString().split('T')[0];
};

const formatComma = (val: string | number) => {
  if (val === '' || val === null || val === undefined) return '';
  const numStr = String(val).replace(/[^0-9]/g, '');
  if (!numStr) return '';
  return Number(numStr).toLocaleString('ko-KR');
};

const toNumber = (val: string | number): number => {
  if (typeof val === 'number') return val;
  if (!val) return 0;
  return Number(String(val).replace(/[^0-9]/g, '')) || 0;
};

const normalizeKey = (str: string) =>
  str
    .replace(/\[[^\]]+\]/g, '')
    .replace(/\s+/g, '')
    .replace(/[^가-힣a-zA-Z0-9]/g, '')
    .slice(0, 5);

const getTaxAccountName = (category: string): string => {
  const found = TAX_EXPENSE_CATEGORIES.find((c) => c.value === category);
  if (found) return found.taxAccount;
  if (category === '수수료/기타') return '지급수수료/기타';
  return '잡비/기타경비';
};

const parseEvidenceAndMemo = (rawMemo: string): { evidence: string; cleanMemo: string } => {
  const m = (rawMemo || '').match(/^\[(신용카드|체크카드|현금영수증|세금계산서|계좌이체|현금)\]\s*(.*)$/);
  if (m) return { evidence: m[1], cleanMemo: m[2] };
  return { evidence: '미지정', cleanMemo: rawMemo || '' };
};

const prepareReceiptSlices = (
  file: File,
  maxWidth = 1280,
  quality = 0.85
): Promise<Array<{ base64: string; mimeType: string }>> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxWidth / img.width);
        const targetW = Math.max(1, Math.round(img.width * scale));
        const targetH = Math.max(1, Math.round(img.height * scale));

        const isVeryTall = targetH > targetW * 2.6;
        if (!isVeryTall) {
          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('이미지 캔버스 초기화 실패'));
            return;
          }
          ctx.drawImage(img, 0, 0, targetW, targetH);
          let dataUrl = canvas.toDataURL('image/jpeg', quality);
          if (dataUrl.length > 2_800_000) {
            dataUrl = canvas.toDataURL('image/jpeg', 0.65);
          }
          resolve([{ base64: dataUrl, mimeType: 'image/jpeg' }]);
          return;
        }

        const headerH = Math.min(Math.round(targetW * 0.5), Math.round(targetH * 0.18));
        const bodySliceH = Math.round(targetW * 2.0);
        const overlap = Math.round(bodySliceH * 0.15);
        const slices: Array<{ base64: string; mimeType: string }> = [];

        let y = 0;
        let safety = 0;
        while (y < targetH && safety < 10) {
          safety++;
          const isFirst = y === 0;
          const drawBodyH = Math.min(bodySliceH, targetH - y);
          const canvasH = isFirst ? drawBodyH : headerH + drawBodyH;

          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = canvasH;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('분할 캔버스 초기화 실패'));
            return;
          }

          if (!isFirst) {
            ctx.drawImage(img, 0, 0, img.width, headerH / scale, 0, 0, targetW, headerH);
            ctx.drawImage(
              img,
              0,
              y / scale,
              img.width,
              drawBodyH / scale,
              0,
              headerH,
              targetW,
              drawBodyH
            );
          } else {
            ctx.drawImage(img, 0, 0, img.width, drawBodyH / scale, 0, 0, targetW, drawBodyH);
          }

          let dataUrl = canvas.toDataURL('image/jpeg', quality);
          if (dataUrl.length > 2_600_000) {
            dataUrl = canvas.toDataURL('image/jpeg', 0.65);
          }
          slices.push({ base64: dataUrl, mimeType: 'image/jpeg' });

          if (y + drawBodyH >= targetH) break;
          y += Math.max(120, bodySliceH - overlap);
        }

        resolve(slices);
      };
      img.onerror = () => reject(new Error('이미지 로드 실패'));
      img.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error('파일 읽기 실패'));
    reader.readAsDataURL(file);
  });
};

export default function ExpenseReceiptUpload({
  supabase,
  userId,
  existingExpenses,
  onExpensesSaved,
}: ExpenseReceiptUploadProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [loading, setLoading] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [saving, setSaving] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [items, setItems] = useState<ParsedExpenseItem[]>([]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    e.target.value = '';

    setLoading(true);
    const collected: ParsedExpenseItem[] = [];
    const errors: string[] = [];
    const today = getTodayKST();

    try {
      for (let fIdx = 0; fIdx < files.length; fIdx++) {
        const file = files[fIdx];
        let slices: Array<{ base64: string; mimeType: string }> = [];
        try {
          slices = await prepareReceiptSlices(file);
        } catch (imgErr: any) {
          errors.push(`${file.name}: ${imgErr?.message || '이미지 준비 실패'}`);
          continue;
        }

        let foundInFile = 0;

        for (let sIdx = 0; sIdx < slices.length; sIdx++) {
          setProgressText(
            slices.length > 1
              ? `긴 이용내역 분할 분석 중... (${fIdx + 1}/${files.length}장 · 구간 ${sIdx + 1}/${slices.length})`
              : files.length > 1
              ? `영수증·스샷 분석 중... (${fIdx + 1}/${files.length}장)`
              : 'AI가 영수증·결제내역 분석 중...'
          );

          try {
            const { base64, mimeType } = slices[sIdx];
            const res = await fetch('/api/ocr-parse', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ mode: 'expense_batch', imageBase64: base64, mimeType }),
            });

            const rawText = await res.text();
            let json: any = null;
            try {
              json = JSON.parse(rawText);
            } catch {
              errors.push(`${file.name}: 서버 응답 오류 (${res.status})`);
              continue;
            }

            if (!res.ok || !json?.ok) {
              errors.push(`${file.name}: ${json?.error || `오류 (${res.status})`}`);
              continue;
            }

            const rawItems = Array.isArray(json?.data?.items) ? json.data.items : [];
            foundInFile += rawItems.length;

            rawItems.forEach((raw: any, idx: number) => {
              const date =
                typeof raw.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.date)
                  ? raw.date
                  : today;
              const validCat = TAX_EXPENSE_CATEGORIES.some((c) => c.value === raw.category)
                ? raw.category
                : '기타';
              const amountNum = toNumber(raw.amount);
              const merchant = String(raw.merchant || '').trim();
              const evidenceType = EVIDENCE_TYPES.includes(raw.evidenceType)
                ? raw.evidenceType
                : '신용카드';
              const taxHint = String(raw.taxHint || '').trim();
              const mKey = normalizeKey(merchant);

              const exactSliceDup =
                slices.length > 1 &&
                collected.some(
                  (c) =>
                    c.date === date &&
                    toNumber(c.amount) === amountNum &&
                    normalizeKey(c.merchant) === mKey
                );
              if (exactSliceDup) return;

              const existsInDb = existingExpenses.some((ex) => {
                if (ex.date !== date || ex.amount !== amountNum || amountNum <= 0) return false;
                const exKey = normalizeKey(ex.memo);
                return !mKey || !exKey || exKey.includes(mKey) || mKey.includes(exKey);
              });

              const existsInBatch = collected.some((c) => {
                if (c.date !== date || toNumber(c.amount) !== amountNum || amountNum <= 0) return false;
                const cKey = normalizeKey(c.merchant);
                return !mKey || !cKey || cKey === mKey;
              });

              const isDuplicate = existsInDb || existsInBatch;
              const duplicateReason = existsInDb
                ? '기존 장부 중복 의심'
                : existsInBatch
                ? '이번 업로드 내 중복 의심'
                : undefined;

              const uncertainFields: string[] = Array.isArray(raw.uncertainFields)
                ? [...raw.uncertainFields]
                : [];
              if (amountNum <= 0 && !uncertainFields.includes('amount')) {
                uncertainFields.push('amount');
              }
              if (!merchant && !uncertainFields.includes('merchant')) {
                uncertainFields.push('merchant');
              }

              collected.push({
                tempId: `exp_ocr_${Date.now()}_${fIdx}_${sIdx}_${idx}`,
                selected: !isDuplicate,
                isDuplicate,
                duplicateReason,
                date,
                category: validCat,
                platform: '공통',
                amount: amountNum > 0 ? formatComma(amountNum) : '',
                merchant,
                evidenceType,
                taxHint,
                uncertainFields,
              });
            });
          } catch (sliceErr: any) {
            errors.push(`${file.name}: ${sliceErr?.message || '처리 실패'}`);
          }
        }

        if (foundInFile === 0 && !errors.some((msg) => msg.startsWith(file.name))) {
          errors.push(`${file.name}: 경비 결제 내역을 찾지 못했습니다.`);
        }
      }

      if (collected.length === 0) {
        alert(
          '영수증 분석 실패:\n' +
            (errors.length > 0 ? errors.join('\n') : '인식된 경비 항목이 없습니다.')
        );
        return;
      }

      setItems(collected);
      setModalOpen(true);

      if (errors.length > 0) {
        alert(
          `${collected.length}건은 정상 추출되었고, 일부 이미지에서 오류가 있었습니다:\n` +
            errors.join('\n')
        );
      }
    } finally {
      setLoading(false);
      setProgressText('');
    }
  };

  const updateItem = (tempId: string, patch: Partial<ParsedExpenseItem>) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.tempId !== tempId) return item;
        const next = { ...item, ...patch };
        const updatedKeys = Object.keys(patch);
        next.uncertainFields = item.uncertainFields.filter((f) => !updatedKeys.includes(f));
        return next;
      })
    );
  };

  const removeItem = (tempId: string) => {
    setItems((prev) => prev.filter((item) => item.tempId !== tempId));
  };

  const addBlankRow = () => {
    setItems((prev) => [
      ...prev,
      {
        tempId: `exp_manual_${Date.now()}`,
        selected: true,
        isDuplicate: false,
        date: prev[prev.length - 1]?.date || getTodayKST(),
        category: '대중교통',
        platform: '공통',
        amount: '',
        merchant: '',
        evidenceType: '신용카드',
        taxHint: '',
        uncertainFields: [],
      },
    ]);
  };

  const toggleAll = (checked: boolean) => {
    setItems((prev) => prev.map((i) => ({ ...i, selected: checked })));
  };

  const selectedItems = items.filter((i) => i.selected);
  const selectedDeductibleSum = selectedItems
    .filter((i) => i.category !== '세금/원천징수')
    .reduce((sum, i) => sum + toNumber(i.amount), 0);
  const selectedWithholdingSum = selectedItems
    .filter((i) => i.category === '세금/원천징수')
    .reduce((sum, i) => sum + toNumber(i.amount), 0);

  const handleSaveBatch = async () => {
    if (saving) return;
    if (selectedItems.length === 0) {
      alert('등록할 경비 항목을 1건 이상 선택해 주세요.');
      return;
    }

    const badIdx = selectedItems.findIndex((i) => !i.date || toNumber(i.amount) <= 0);
    if (badIdx !== -1) {
      alert(`선택된 항목 중 ${badIdx + 1}번째 건의 일자 또는 금액이 비어 있습니다.`);
      return;
    }

    setSaving(true);
    try {
      const baseTs = Date.now();
      const payloads = selectedItems.map((item, idx) => {
        const cleanMerchant = item.merchant.trim() || item.category;
        const taggedMemo = cleanMerchant.startsWith('[')
          ? cleanMerchant
          : `[${item.evidenceType}] ${cleanMerchant}`;
        return {
          id: `exp_ocr_${baseTs}_${idx}`,
          user_id: userId,
          date: item.date,
          category: item.category,
          amount: toNumber(item.amount),
          memo: taggedMemo,
          platform: item.platform || '공통',
        };
      });

      let { error } = await supabase.from('expenses').insert(payloads);
      if (error && error.message.includes('platform')) {
        const fb = payloads.map(({ platform, ...rest }) => rest);
        const retry = await supabase.from('expenses').insert(fb);
        error = retry.error;
      }

      if (error) {
        alert('경비 일괄 저장 실패: ' + error.message);
        return;
      }

      const added: ExpenseRecordItem[] = payloads.map((p) => ({
        id: p.id,
        date: p.date,
        category: p.category,
        amount: p.amount,
        memo: p.memo,
        platform: p.platform,
      }));

      onExpensesSaved(added);
      setModalOpen(false);
      setItems([]);
      alert(`총 ${added.length}건의 세무 경비가 장부에 일괄 등록되었습니다!`);
    } catch (err: any) {
      alert('경비 저장 중 오류: ' + (err?.message || '알 수 없는 오류'));
    } finally {
      setSaving(false);
    }
  };

  const handleExportTaxCSV = () => {
    if (existingExpenses.length === 0) {
      alert('내보낼 경비 내역이 없습니다.');
      return;
    }
    const esc = (v: string | number) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = [
      '귀속연도',
      '지출일자',
      '구분(세무)',
      '종소세_계정과목',
      '앱_분류',
      '증빙수단',
      '프로그램귀속',
      '금액(원)',
      '상호_및_상세내용',
    ];
    const sorted = [...existingExpenses].sort((a, b) => a.date.localeCompare(b.date));
    const rows = sorted.map((ex) => {
      const isWithholding = ex.category === '세금/원천징수';
      const { evidence, cleanMemo } = parseEvidenceAndMemo(ex.memo);
      return [
        ex.date.slice(0, 4),
        ex.date,
        isWithholding ? '기납부세액(경비제외)' : '필요경비',
        esc(getTaxAccountName(ex.category)),
        esc(ex.category),
        esc(evidence),
        esc(ex.platform || '공통'),
        ex.amount,
        esc(cleanMemo),
      ].join(',');
    });

    const csv = '\uFEFF' + [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `탁송대리비서_종소세경비장부_${getTodayKST()}.csv`;
    link.click();
  };

  const getFieldRing = (item: ParsedExpenseItem, field: string) =>
    item.uncertainFields.includes(field)
      ? 'ring-2 ring-amber-400 shadow-[0_0_10px_rgba(251,191,36,0.5)]'
      : '';

  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={handleFileChange}
        className="hidden"
      />

      <div className="space-y-2 mb-4">
        <button
          type="button"
          disabled={loading}
          onClick={() => fileInputRef.current?.click()}
          className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-[#EC4899]/20 to-[#8B5CF6]/20 hover:from-[#EC4899]/30 hover:to-[#8B5CF6]/30 border border-[#EC4899]/40 text-[#F472B6] text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer transition-all shadow-sm"
        >
          <Camera className="w-4 h-4" />
          {loading
            ? progressText || 'AI가 영수증·결제내역 분석 중...'
            : '🧾 영수증·교통·숙박·카드내역 OCR 일괄 업로드'}
        </button>

        <button
          type="button"
          onClick={handleExportTaxCSV}
          className="w-full py-2 px-3 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-400 text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-all"
        >
          <Download className="w-3.5 h-3.5" />
          종합소득세 신고용 경비장부 CSV 다운로드 (계정과목·증빙 자동정리)
        </button>
      </div>

      {modalOpen && (
        <div
          className="fixed inset-0 z-[85] flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm"
          onClick={() => !saving && setModalOpen(false)}
        >
          <div
            className="w-full max-w-4xl glass-card rounded-2xl p-4 sm:p-6 shadow-2xl relative max-h-[90vh] flex flex-col border border-[#EC4899]/40"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2 mb-3">
              <div>
                <h3 className="text-sm sm:text-base font-extrabold text-white flex items-center gap-2">
                  <Camera className="w-4 h-4 text-[#EC4899]" />
                  세무 경비 OCR 일괄 등록 미리보기 ({items.length}건 추출)
                </h3>
                <p className="text-[11px] text-slate-300 mt-1">
                  종소세 계정과목과 증빙수단을 자동 분류했습니다. 고객에게 돌려받는 대납 주유·톨비는 체크 해제해 주세요.
                </p>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() => setModalOpen(false)}
                className="text-slate-400 hover:text-white p-1 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0B1120] border border-white/10 rounded-xl px-3.5 py-2.5 mb-3 text-xs">
              <label className="flex items-center gap-2 font-bold text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={items.length > 0 && items.every((i) => i.selected)}
                  onChange={(e) => toggleAll(e.target.checked)}
                  className="w-4 h-4 rounded text-[#EC4899] cursor-pointer"
                />
                전체 선택 ({selectedItems.length}/{items.length}건)
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-slate-300">
                  필요경비 합계{' '}
                  <strong className="text-[#F472B6]">
                    {selectedDeductibleSum.toLocaleString()}원
                  </strong>
                </span>
                {selectedWithholdingSum > 0 && (
                  <span className="text-slate-300">
                    기납부(원천징수){' '}
                    <strong className="text-[#38BDF8]">
                      {selectedWithholdingSum.toLocaleString()}원
                    </strong>
                  </span>
                )}
              </div>
            </div>

            <div className="overflow-y-auto pr-1 space-y-2.5 flex-1">
              {items.length === 0 ? (
                <div className="text-center py-10 text-slate-400 text-xs">
                  등록할 경비 항목이 없습니다.
                </div>
              ) : (
                items.map((item, idx) => {
                  const hasUncertain = item.uncertainFields.length > 0;
                  const amtNum = toNumber(item.amount);
                  const needsEvidenceWarn =
                    amtNum > 30000 &&
                    (item.evidenceType === '현금' || item.evidenceType === '계좌이체');

                  return (
                    <div
                      key={item.tempId}
                      className={`p-3.5 rounded-xl border space-y-2.5 transition-all ${
                        item.isDuplicate
                          ? 'bg-[#EC4899]/10 border-[#EC4899]/40'
                          : hasUncertain
                          ? 'bg-amber-500/10 border-amber-400/50'
                          : item.selected
                          ? 'bg-[#0B1120] border-[#8B5CF6]/40'
                          : 'bg-[#0B1120]/60 border-white/10 opacity-60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="checkbox"
                            checked={item.selected}
                            onChange={(e) => updateItem(item.tempId, { selected: e.target.checked })}
                            className="w-4 h-4 rounded text-[#EC4899] cursor-pointer"
                          />
                          <span className="text-xs font-extrabold text-white">#{idx + 1}</span>
                          <span className="px-2 py-0.5 rounded bg-[#38BDF8]/15 text-[#38BDF8] text-[10px] font-bold">
                            {getTaxAccountName(item.category)}
                          </span>
                          {item.isDuplicate && (
                            <span className="px-2 py-0.5 rounded bg-[#EC4899] text-white text-[10px] font-extrabold flex items-center gap-1">
                              <AlertTriangle className="w-3 h-3" />{' '}
                              {item.duplicateReason || '중복 의심'}
                            </span>
                          )}
                          {hasUncertain && (
                            <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-400/40 text-[10px] font-bold">
                              ⚠️ 확인 필요
                            </span>
                          )}
                          {(item.taxHint || needsEvidenceWarn) && (
                            <span className="px-2 py-0.5 rounded bg-white/10 text-slate-200 text-[10px] flex items-center gap-1">
                              <Info className="w-3 h-3 text-[#38BDF8]" />
                              {item.taxHint || '3만원 초과: 카드·현금영수증 증빙 권장'}
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => removeItem(item.tempId)}
                          className="text-slate-400 hover:text-[#EC4899] p-1 cursor-pointer"
                          title="이 행 삭제"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-12 gap-2">
                        <div className="sm:col-span-3">
                          <span className="block text-[10px] text-slate-400 mb-0.5">지출 일자</span>
                          <input
                            type="date"
                            value={item.date}
                            onChange={(e) => updateItem(item.tempId, { date: e.target.value })}
                            className={`w-full px-2 py-1.5 rounded-lg text-xs ${getFieldRing(item, 'date')}`}
                          />
                        </div>
                        <div className="sm:col-span-4">
                          <span className="block text-[10px] text-slate-400 mb-0.5">세무 경비 분류</span>
                          <select
                            value={item.category}
                            onChange={(e) => updateItem(item.tempId, { category: e.target.value })}
                            className={`w-full px-2 py-1.5 rounded-lg text-xs ${getFieldRing(item, 'category')}`}
                          >
                            {TAX_EXPENSE_CATEGORIES.map((c) => (
                              <option key={c.value} value={c.value}>
                                {c.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="sm:col-span-2">
                          <span className="block text-[10px] text-slate-400 mb-0.5">증빙 수단</span>
                          <select
                            value={item.evidenceType}
                            onChange={(e) =>
                              updateItem(item.tempId, { evidenceType: e.target.value })
                            }
                            className="w-full px-2 py-1.5 rounded-lg text-xs"
                          >
                            {EVIDENCE_TYPES.map((ev) => (
                              <option key={ev} value={ev}>
                                {ev}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="sm:col-span-3">
                          <span className="block text-[10px] text-slate-400 mb-0.5">금액(원)</span>
                          <input
                            type="text"
                            value={item.amount}
                            onChange={(e) =>
                              updateItem(item.tempId, { amount: formatComma(e.target.value) })
                            }
                            placeholder="15,000"
                            className={`w-full px-2 py-1.5 rounded-lg text-xs text-right ${getFieldRing(item, 'amount')}`}
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                        <div className="sm:col-span-3">
                          <span className="block text-[10px] text-slate-400 mb-0.5">프로그램 귀속</span>
                          <select
                            value={item.platform}
                            onChange={(e) => updateItem(item.tempId, { platform: e.target.value })}
                            className="w-full px-2 py-1.5 rounded-lg text-xs"
                          >
                            {EXPENSE_PLATFORMS.map((p) => (
                              <option key={p} value={p}>
                                {p}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="sm:col-span-9">
                          <span className="block text-[10px] text-slate-400 mb-0.5">
                            상호명 / 구간 / 상세 메모 (저장 시 증빙태그 자동 부착)
                          </span>
                          <input
                            type="text"
                            value={item.merchant}
                            onChange={(e) => updateItem(item.tempId, { merchant: e.target.value })}
                            placeholder="예: KTX 부산→광명, 문경휴게소 식사, 부산 모텔 숙박"
                            className={`w-full px-2.5 py-1.5 rounded-lg text-xs ${getFieldRing(item, 'merchant')}`}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="mt-4 pt-3 border-t border-white/10 flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                onClick={addBlankRow}
                className="px-3.5 py-2.5 bg-white/10 hover:bg-white/20 text-slate-200 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <PlusCircle className="w-4 h-4" /> 행 추가
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => setModalOpen(false)}
                className="px-4 py-2.5 bg-[#0B1120] border border-white/15 hover:bg-white/10 text-slate-300 rounded-xl text-xs font-bold cursor-pointer"
              >
                취소
              </button>
              <button
                type="button"
                disabled={saving || selectedItems.length === 0}
                onClick={handleSaveBatch}
                className="flex-1 py-2.5 hp-primary-btn rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <CheckCircle2 className="w-4 h-4" />
                {saving
                  ? '경비 장부 저장 중...'
                  : `선택 ${selectedItems.length}건 경비 일괄 등록하기`}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
