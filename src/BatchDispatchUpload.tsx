import React, { useState, useRef } from 'react';
import { Layers, X, AlertTriangle, Trash2, PlusCircle, CheckCircle2 } from 'lucide-react';

const BATCH_PLATFORMS = ['로지', '아이콘', '오픈마일', '카카오T', '티맵', '기타어플'];

export interface BatchDrivingRecord {
  id: string;
  userId?: string;
  date: string;
  startTime: string;
  endTime: string;
  departure: string;
  destination: string;
  grossAmount: number;
  feeRate: number;
  fuelAmount: number;
  extraExpenseAmount: number;
  tipAmount: number;
  isGrossPaid: boolean;
  isExpensePaid: boolean;
  netAmount: number;
  totalClaimAmount: number;
  paymentMethod?: '현금' | '카드';
  platform?: string;
  memo?: string;
  claimSentAt?: string;
  paidAt?: string;
}

interface ParsedBatchItem {
  tempId: string;
  selected: boolean;
  isDuplicate: boolean;
  duplicateReason?: string;
  platform: string;
  date: string;
  startTime: string;
  departure: string;
  destination: string;
  grossAmount: string;
  feeRate: string;
  memo: string;
  uncertainFields: string[];
}

interface BatchDispatchUploadProps {
  supabase: any;
  userId: string;
  existingRecords: BatchDrivingRecord[];
  onBatchSaved: (newRecords: BatchDrivingRecord[]) => void;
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

const compressSmartImage = (
  file: File,
  maxWidth = 1400,
  maxHeight = 2800,
  quality = 0.84
): Promise<{ base64: string; mimeType: string }> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxWidth / img.width, maxHeight / img.height);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('이미지 캔버스 초기화 실패'));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        let dataUrl = canvas.toDataURL('image/jpeg', quality);
        // Vercel 요청 용량 한도(4.5MB) 안전 방어
        if (dataUrl.length > 2_800_000) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.65);
        }
        resolve({ base64: dataUrl, mimeType: 'image/jpeg' });
      };
      img.onerror = () => reject(new Error('이미지 로드 실패'));
      img.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error('파일 읽기 실패'));
    reader.readAsDataURL(file);
  });
};

const normalizeLocKey = (str: string) =>
  str
    .replace(/\s+/g, '')
    .replace(/[^가-힣a-zA-Z0-9]/g, '')
    .slice(0, 4);

export default function BatchDispatchUpload({
  supabase,
  userId,
  existingRecords,
  onBatchSaved,
}: BatchDispatchUploadProps) {
  const fileInputRef = useRef<HTMLInputElement null |>(null);
  const [loading, setLoading] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [saving, setSaving] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [items, setItems] = useState<ParsedBatchItem[]>([]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    e.target.value = '';

    setLoading(true);
    const collected: ParsedBatchItem[] = [];
    const errors: string[] = [];
    const today = getTodayKST();

    try {
      for (let fIdx = 0; fIdx < files.length; fIdx++) {
        const file = files[fIdx];
        setProgressText(
          files.length > 1
            ? `AI 분석 중... (${fIdx + 1}/${files.length}장)`
            : 'AI가 콜 스샷 분석 중...'
        );

        try {
          const { base64, mimeType } = await compressSmartImage(file);
          const res = await fetch('/api/ocr-parse', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ mode: 'dispatch_list', imageBase64: base64, mimeType }),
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
          if (rawItems.length === 0) {
            errors.push(`${file.name}: 운행 내역을 찾지 못했습니다.`);
            continue;
          }

          rawItems.forEach((raw: any, idx: number) => {
            const platform = BATCH_PLATFORMS.includes(raw.platform) ? raw.platform : '로지';
            const date =
              typeof raw.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.date)
                ? raw.date
                : today;
            const startTime = typeof raw.startTime === 'string' ? raw.startTime : '';
            const departure = String(raw.departure || '').trim();
            const destination = String(raw.destination || '').trim();
            const rawGross =
              typeof raw.grossAmount === 'number' ? raw.grossAmount : toNumber(raw.grossAmount);
            const grossNum = rawGross > 0 && rawGross < 1000 ? rawGross * 1000 : rawGross;
            const feeRate = platform === '기타어플' ? String(raw.feeRate ?? 20) : '20';
            const memo = String(raw.memo || '').trim();

            const depKey = normalizeLocKey(departure);
            const destKey = normalizeLocKey(destination);

            const existsInDb = existingRecords.some((r) => {
              if (r.date !== date || r.grossAmount !== grossNum || grossNum <= 0) return false;
              const rDepKey = normalizeLocKey(r.departure);
              const rDestKey = normalizeLocKey(r.destination);
              return (depKey && rDepKey === depKey) || (destKey && rDestKey === destKey);
            });

            const existsInBatch = collected.some((c) => {
              const cGross = toNumber(c.grossAmount);
              if (c.date !== date || cGross !== grossNum || grossNum <= 0) return false;
              const cDepKey = normalizeLocKey(c.departure);
              const cDestKey = normalizeLocKey(c.destination);
              return (depKey && cDepKey === depKey) || (destKey && cDestKey === destKey);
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
            if (!departure && !uncertainFields.includes('departure')) uncertainFields.push('departure');
            if (!destination && !uncertainFields.includes('destination')) uncertainFields.push('destination');
            if (grossNum <= 0 && !uncertainFields.includes('grossAmount')) uncertainFields.push('grossAmount');

            collected.push({
              tempId: `batch_${Date.now()}_${fIdx}_${idx}`,
              selected: !isDuplicate,
              isDuplicate,
              duplicateReason,
              platform,
              date,
              startTime,
              departure,
              destination,
              grossAmount: grossNum > 0 ? formatComma(grossNum) : '',
              feeRate,
              memo,
              uncertainFields,
            });
          });
        } catch (fileErr: any) {
          errors.push(`${file.name}: ${fileErr?.message || '처리 실패'}`);
        }
      }

      if (collected.length === 0) {
        alert(
          '운행 목록 분석 실패:\n' +
            (errors.length > 0
              ? errors.join('\n')
              : '스샷에서 운행 기록을 찾지 못했습니다.')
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

  const updateItem = (tempId: string, patch: Partial<ParsedBatchItem>) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.tempId !== tempId) return item;
        const next = { ...item, ...patch };
        if (patch.platform && patch.platform !== '기타어플') {
          next.feeRate = '20';
        }
        // 사용자가 직접 수정한 필드는 uncertain 표시 해제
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
        tempId: `batch_manual_${Date.now()}`,
        selected: true,
        isDuplicate: false,
        platform: '로지',
        date: prev[prev.length - 1]?.date || getTodayKST(),
        startTime: '',
        departure: '',
        destination: '',
        grossAmount: '',
        feeRate: '20',
        memo: '',
        uncertainFields: [],
      },
    ]);
  };

  const toggleAll = (checked: boolean) => {
    setItems((prev) => prev.map((item) => ({ ...item, selected: checked })));
  };

  const selectedItems = items.filter((i) => i.selected);
  const totalSelectedGross = selectedItems.reduce((sum, i) => sum + toNumber(i.grossAmount), 0);
  const totalSelectedNet = selectedItems.reduce((sum, i) => {
    const gross = toNumber(i.grossAmount);
    const fee = i.platform === '기타어플' ? toNumber(i.feeRate) : 20;
    return sum + Math.round(gross - gross * (fee / 100));
  }, 0);

  const handleSaveBatch = async () => {
    if (saving) return;
    const validTargets = items.filter((i) => i.selected);
    if (validTargets.length === 0) {
      alert('등록할 운행 건을 1건 이상 선택해 주세요.');
      return;
    }

    const incompleteIdx = validTargets.findIndex(
      (i) => !i.date || !i.departure.trim() || !i.destination.trim() || toNumber(i.grossAmount) <= 0
    );
    if (incompleteIdx !== -1) {
      alert(
        `선택된 항목 중 ${incompleteIdx + 1}번째 건의 일자·출발지·도착지·탁송료가 비어 있습니다. 노란색 칸을 채운 뒤 다시 눌러주세요.`
      );
      return;
    }

    setSaving(true);
    try {
      const baseTs = Date.now();
      const payloads = validTargets.map((item, idx) => {
        const gross = toNumber(item.grossAmount);
        const feeRate = item.platform === '기타어플' ? toNumber(item.feeRate) : 20;
        const net = Math.round(gross - gross * (feeRate / 100));
        return {
          id: `rec_batch_${baseTs}_${idx}`,
          user_id: userId,
          date: item.date,
          start_time: item.startTime || '-',
          end_time: '-',
          departure: item.departure.trim(),
          destination: item.destination.trim(),
          gross_amount: gross,
          fee_rate: feeRate,
          fuel_amount: 0,
          extra_expense_amount: 0,
          tip_amount: 0,
          is_gross_paid: false,
          is_expense_paid: false,
          net_amount: net,
          total_claim_amount: gross,
          payment_method: '현금',
          platform: item.platform,
          memo: item.memo.trim(),
        };
      });

      let { error } = await supabase.from('driving_records').insert(payloads);
      if (
        error &&
        (error.message.includes('payment_method') ||
          error.message.includes('platform') ||
          error.message.includes('memo') ||
          error.message.includes('column'))
      ) {
        const fb = payloads.map(({ payment_method, platform, memo, ...rest }: any) => rest);
        const retry = await supabase.from('driving_records').insert(fb);
        error = retry.error;
      }

      if (error) {
        alert('일괄 저장 실패: ' + error.message);
        return;
      }

      const createdRecords: BatchDrivingRecord[] = payloads.map((p) => ({
        id: p.id,
        date: p.date,
        startTime: p.start_time,
        endTime: p.end_time,
        departure: p.departure,
        destination: p.destination,
        grossAmount: p.gross_amount,
        feeRate: p.fee_rate,
        fuelAmount: 0,
        extraExpenseAmount: 0,
        tipAmount: 0,
        isGrossPaid: false,
        isExpensePaid: false,
        netAmount: p.net_amount,
        totalClaimAmount: p.total_claim_amount,
        paymentMethod: '현금',
        platform: p.platform,
        memo: p.memo,
      }));

      onBatchSaved(createdRecords);
      setModalOpen(false);
      setItems([]);
      alert(`총 ${createdRecords.length}건의 운행 기록이 한 번에 등록되었습니다!`);
    } catch (err: any) {
      alert('일괄 등록 중 오류: ' + (err?.message || '알 수 없는 오류'));
    } finally {
      setSaving(false);
    }
  };

  const getFieldRing = (item: ParsedBatchItem, field: string) =>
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
      <button
        type="button"
        disabled={loading}
        onClick={() => fileInputRef.current?.click()}
        className="w-full mb-4 py-2.5 px-3 rounded-xl bg-gradient-to-r from-[#8B5CF6]/20 to-[#EC4899]/20 hover:from-[#8B5CF6]/30 hover:to-[#EC4899]/30 border border-[#EC4899]/40 text-[#F472B6] text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer transition-all shadow-sm"
      >
        <Layers className="w-4 h-4"/>
        {loading ? progressText || 'AI가 콜 스샷 분석 중...' : '📚 콜 스샷 일괄 업로드 (1장~여러 장)'}
      </button>

      {modalOpen && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm"
          onClick={() => !saving && setModalOpen(false)}
        >
          <div
            className="w-full max-w-3xl glass-card rounded-2xl p-4 sm:p-6 shadow-2xl relative max-h-[90vh] flex flex-col border border-[#8B5CF6]/40"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2 mb-3">
              <div>
                <h3 className="text-sm sm:text-base font-extrabold text-white flex items-center gap-2">
                  <Layers className="w-4 h-4 text-[#EC4899]"/>
                  운행 목록 일괄 등록 미리보기 ({items.length}건 추출)
                </h3>
                <p className="text-[11px] text-slate-300 mt-1">
                  중복 의심 건은 자동 체크 해제됩니다. 노란색 칸만 확인·수정하고 일괄 등록을 눌러주세요.
                </p>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() => setModalOpen(false)}
                className="text-slate-400 hover:text-white p-1 cursor-pointer"
              >
                <X className="w-5 h-5"/>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0B1120] border border-white/10 rounded-xl px-3.5 py-2.5 mb-3 text-xs">
              <label className="flex items-center gap-2 font-bold text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={items.length > 0 && items.every((i) => i.selected)}
                  onChange={(e) => toggleAll(e.target.checked)}
                  className="w-4 h-4 rounded text-[#8B5CF6] cursor-pointer"
                />
                전체 선택 ({selectedItems.length}/{items.length}건)
              </label>
              <div className="flex items-center gap-3">
                <span className="text-slate-300">
                  합계 매출 <strong className="text-white">{totalSelectedGross.toLocaleString()}원</strong>
                </span>
                <span className="text-slate-300">
                  순수익 <strong className="text-[#38BDF8]">{totalSelectedNet.toLocaleString()}원</strong>
                </span>
              </div>
            </div>

            <div className="overflow-y-auto pr-1 space-y-2.5 flex-1">
              {items.length === 0 ? (
                <div className="text-center py-10 text-slate-400 text-xs">등록할 항목이 없습니다.</div>
              ) : (
                items.map((item, idx) => {
                  const hasUncertain = item.uncertainFields.length > 0;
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
                            className="w-4 h-4 rounded text-[#8B5CF6] cursor-pointer"
                          />
                          <span className="text-xs font-extrabold text-white">#{idx + 1}</span>
                          {item.isDuplicate && (
                            <span className="px-2 py-0.5 rounded bg-[#EC4899] text-white text-[10px] font-extrabold flex items-center gap-1">
                              <AlertTriangle className="w-3 h-3"/> {item.duplicateReason || '중복 의심'}
                            </span>
                          )}
                          {hasUncertain && (
                            <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-400/40 text-[10px] font-bold">
                              ⚠️ 확인 필요
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => removeItem(item.tempId)}
                          className="text-slate-400 hover:text-[#EC4899] p-1 cursor-pointer"
                          title="이 행 삭제"
                        >
                          <Trash2 className="w-4 h-4"/>
                        </button>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        <div>
                          <span className="block text-[10px] text-slate-400 mb-0.5">프로그램</span>
                          <select
                            value={item.platform}
                            onChange={(e) => updateItem(item.tempId, { platform: e.target.value })}
                            className={`w-full px-2 py-1.5 rounded-lg text-xs ${getFieldRing(item, 'platform')}`}
                          >
                            {BATCH_PLATFORMS.map((p) => (
                              <option key={p} value={p}>
                                {p}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <span className="block text-[10px] text-slate-400 mb-0.5">운행 일자</span>
                          <input
                            type="date"
                            value={item.date}
                            onChange={(e) => updateItem(item.tempId, { date: e.target.value })}
                            className={`w-full px-2 py-1.5 rounded-lg text-xs ${getFieldRing(item, 'date')}`}
                          />
                        </div>
                        <div>
                          <span className="block text-[10px] text-slate-400 mb-0.5">출발 시각</span>
                          <input
                            type="time"
                            value={item.startTime}
                            onChange={(e) => updateItem(item.tempId, { startTime: e.target.value })}
                            className={`w-full px-2 py-1.5 rounded-lg text-xs ${getFieldRing(item, 'startTime')}`}
                          />
                        </div>
                        <div>
                          <span className="block text-[10px] text-slate-400 mb-0.5">탁송료(원)</span>
                          <input
                            type="text"
                            value={item.grossAmount}
                            onChange={(e) =>
                              updateItem(item.tempId, { grossAmount: formatComma(e.target.value) })
                            }
                            placeholder="150,000"
                            className={`w-full px-2 py-1.5 rounded-lg text-xs text-right ${getFieldRing(item, 'grossAmount')}`}
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <div>
                          <span className="block text-[10px] text-slate-400 mb-0.5">출발지</span>
                          <input
                            type="text"
                            value={item.departure}
                            onChange={(e) => updateItem(item.tempId, { departure: e.target.value })}
                            placeholder="출발지 입력"
                            className={`w-full px-2.5 py-1.5 rounded-lg text-xs ${getFieldRing(item, 'departure')}`}
                          />
                        </div>
                        <div>
                          <span className="block text-[10px] text-slate-400 mb-0.5">도착지</span>
                          <input
                            type="text"
                            value={item.destination}
                            onChange={(e) => updateItem(item.tempId, { destination: e.target.value })}
                            placeholder="도착지 입력"
                            className={`w-full px-2.5 py-1.5 rounded-lg text-xs ${getFieldRing(item, 'destination')}`}
                          />
                        </div>
                        <div>
                          <span className="block text-[10px] text-slate-400 mb-0.5">메모 (자동 요약)</span>
                          <input
                            type="text"
                            value={item.memo}
                            onChange={(e) => updateItem(item.tempId, { memo: e.target.value })}
                            placeholder="특이사항"
                            className="w-full px-2.5 py-1.5 rounded-lg text-xs"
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
                <PlusCircle className="w-4 h-4"/> 행 추가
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
                <CheckCircle2 className="w-4 h-4"/>
                {saving ? 'DB 일괄 저장 중...' : `선택 ${selectedItems.length}건 일괄 등록하기`}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
