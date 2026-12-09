import React, { useState, useRef, useMemo } from 'react';
import {
  Wallet,
  X,
  CheckCircle2,
  AlertCircle,
  Receipt,
  ArrowDownCircle,
  Ban,
  Link2,
  Layers,
} from 'lucide-react';

export interface SettlementDrivingRecord {
  id: string;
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
  platform?: string;
  memo?: string;
  paidAt?: string;
}

export interface SettledRecordUpdate {
  id: string;
  isGrossPaid: boolean;
  isExpensePaid: boolean;
  paidAt: string;
}

export interface MileageExpensePayload {
  date: string;
  category: string;
  amount: number;
  memo: string;
  platform: string;
}

interface RawMileageEntry {
  date: string;
  amount: number;
  balance: number;
  description: string;
  kind: 'DEPOSIT_SETTLEMENT' | 'DEPOSIT_OTHER' | 'EXPENSE_DEDUCTION' | 'SKIP';
  expenseCategory?: string;
}

interface DepositMatchItem {
  tempId: string;
  selected: boolean;
  platform: string;
  date: string;
  amount: number;
  description: string;
  kind: 'DEPOSIT_SETTLEMENT' | 'DEPOSIT_OTHER';
  matchedRecordId: string;
  matchLabel: string;
  markExpensePaid: boolean;
}

interface DeductionItem {
  tempId: string;
  selected: boolean;
  platform: string;
  date: string;
  amount: number;
  category: string;
  description: string;
  memo: string;
  count: number;
}

interface SkippedItem {
  tempId: string;
  date: string;
  amount: number;
  description: string;
  reason: string;
}

interface MileageSettlementUploadProps {
  supabase: any;
  userId: string;
  existingRecords: SettlementDrivingRecord[];
  onRecordsSettled: (updates: SettledRecordUpdate[]) => void;
  onSaveExpenses?: (
    expenses: MileageExpensePayload[]
  ) => Promise<{ ok: boolean; error?: string }>;
}

const EXPENSE_CATEGORIES = ['고정비', '보험료', '세금/원천징수', '수수료/기타', '기타'];

const formatWon = (val: number) => `${Math.round(val).toLocaleString('ko-KR')}원`;

const formatComma = (val: string | number) => {
  const numStr = String(val ?? '').replace(/[^0-9]/g, '');
  if (!numStr) return '';
  return Number(numStr).toLocaleString('ko-KR');
};

const toNumber = (val: string | number) => Number(String(val ?? '').replace(/[^0-9]/g, '')) || 0;

const diffDaysBetween = (laterDate: string, earlierDate: string): number => {
  const a = new Date(`${laterDate}T00:00:00`).getTime();
  const b = new Date(`${earlierDate}T00:00:00`).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 999;
  return Math.round((a - b) / 86400000);
};

// 세로로 긴 입출금 스크롤 캡처를 상단 조회 기간(연도) 헤더 유지한 채 자동 분할
const prepareLedgerSlices = (
  file: File,
  maxWidth = 1200,
  quality = 0.86
): Promise<Array<{ base64: string; mimeType: string }>> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxWidth / img.width);
        const targetW = Math.max(1, Math.round(img.width * scale));
        const targetH = Math.max(1, Math.round(img.height * scale));

        const isVeryTall = targetH > targetW * 2.5;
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

        // 상단 연도(2026-11-01 ~ 2026-11-30) + 컬럼명 헤더가 모든 조각에 들어가도록 유지
        const headerH = Math.min(Math.round(targetW * 0.65), Math.round(targetH * 0.25));
        const bodySliceH = Math.round(targetW * 1.9);
        const overlap = Math.round(bodySliceH * 0.16);
        const slices: Array<{ base64: string; mimeType: string }> = [];

        let y = 0;
        let safety = 0;
        while (y < targetH && safety < 12) {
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

const mapDeductionCategory = (desc: string, fallback?: string): string => {
  const s = desc.replace(/\s+/g, '');
  if (s.includes('산재보험') || s.includes('고용보험')) return '보험료';
  if (s.includes('원천징수')) return '세금/원천징수';
  if (s.includes('라이센스') || s.includes('프로그램')) return '고정비';
  if (s.includes('수수료') || s.includes('SMS') || s.includes('페널티') || s.includes('패널티')) {
    return '수수료/기타';
  }
  return fallback && EXPENSE_CATEGORIES.includes(fallback) ? fallback : '기타';
};

const normalizeDeductionGroupName = (desc: string): string => {
  const s = desc.replace(/\s+/g, '');
  if (s.includes('산재보험')) return '산재보험';
  if (s.includes('고용보험')) return '고용보험';
  if (s.includes('원천징수')) return '원천징수';
  if (s.includes('라이센스')) return '라이센스결제';
  if (s.includes('출금수수료')) return '출금수수료';
  if (s.includes('출금SMS')) return '출금SMS';
  if (s.includes('페널티') || s.includes('패널티')) return '페널티출금';
  return desc.trim() || '기타공제';
};

const getSkipReason = (desc: string, amount: number): string => {
  if (amount === 0) return '0원 항목';
  const s = desc.replace(/\s+/g, '');
  if (s.includes('운행수수료')) return '운행 일지 20% 수수료에 이미 반영됨';
  if (s === '출금' || s.includes('계좌출금')) return '본인 계좌 이체(경비 아님)';
  return '자동 제외 대상';
};

export default function MileageSettlementUpload({
  supabase,
  userId,
  existingRecords,
  onRecordsSettled,
  onSaveExpenses,
}: MileageSettlementUploadProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [loading, setLoading] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'deposits' | 'expenses' | 'skipped'>('deposits');

  const [deposits, setDeposits] = useState<DepositMatchItem[]>([]);
  const [rawDeductions, setRawDeductions] = useState<DeductionItem[]>([]);
  const [groupedDeductions, setGroupedDeductions] = useState<DeductionItem[]>([]);
  const [groupByMonth, setGroupByMonth] = useState(true);
  const [skipped, setSkipped] = useState<SkippedItem[]>([]);

  const [settling, setSettling] = useState(false);
  const [savingExpenses, setSavingExpenses] = useState(false);

  const unpaidRecords = useMemo(
    () =>
      existingRecords
        .filter((r) => !r.isGrossPaid || !r.isExpensePaid)
        .sort((a, b) => (b.date || '').localeCompare(a.date || '')),
    [existingRecords]
  );

  const buildGroupedDeductions = (list: DeductionItem[]): DeductionItem[] => {
    const map = new Map<string, DeductionItem>();
    list.forEach((item) => {
      const ym = item.date.slice(0, 7);
      const groupName = normalizeDeductionGroupName(item.description);
      const key = `${item.platform}|${ym}|${groupName}`;
      const prev = map.get(key);
      if (!prev) {
        map.set(key, {
          ...item,
          tempId: `grp_${key}`,
          description: groupName,
          memo: `${item.platform} ${groupName} (${ym} · 1건)`,
          count: 1,
        });
      } else {
        const nextCount = prev.count + 1;
        const latestDate = item.date > prev.date ? item.date : prev.date;
        map.set(key, {
          ...prev,
          date: latestDate,
          amount: prev.amount + item.amount,
          count: nextCount,
          memo: `${item.platform} ${groupName} (${ym} · ${nextCount}건 합산)`,
        });
      }
    });
    return Array.from(map.values()).sort((a, b) => b.date.localeCompare(a.date));
  };

  const runAutoMatching = (
    entries: Array<RawMileageEntry & { platform: string }>
  ): {
    depositItems: DepositMatchItem[];
    deductionItems: DeductionItem[];
    skippedItems: SkippedItem[];
  } => {
    const usedRecordIds = new Set<string>();
    const depositItems: DepositMatchItem[] = [];
    const deductionItems: DeductionItem[] = [];
    const skippedItems: SkippedItem[] = [];

    entries.forEach((entry, idx) => {
      if (entry.kind === 'SKIP') {
        skippedItems.push({
          tempId: `skip_${Date.now()}_${idx}`,
          date: entry.date,
          amount: entry.amount,
          description: entry.description,
          reason: getSkipReason(entry.description, entry.amount),
        });
        return;
      }

      if (entry.kind === 'EXPENSE_DEDUCTION' && entry.amount < 0) {
        const absAmt = Math.abs(entry.amount);
        const category = mapDeductionCategory(entry.description, entry.expenseCategory);
        deductionItems.push({
          tempId: `exp_${Date.now()}_${idx}`,
          selected: true,
          platform: entry.platform,
          date: entry.date,
          amount: absAmt,
          category,
          description: entry.description,
          memo: `${entry.platform} ${entry.description}`,
          count: 1,
        });
        return;
      }

      if (entry.amount > 0) {
        let bestRecord: SettlementDrivingRecord | null = null;
        let bestScore = -1;
        let bestLabel = '미매칭 (직접 선택)';
        let bestMarkExpense = false;

        for (const rec of unpaidRecords) {
          if (usedRecordIds.has(rec.id)) continue;

          const days = diffDaysBetween(entry.date, rec.date);
          if (days < -1 || days > 45) continue;

          let baseScore = 0;
          let label = '';
          let markExp = false;

          const withheldAmt = Math.round(rec.grossAmount * 0.967);

          if (
            rec.totalClaimAmount > 0 &&
            rec.totalClaimAmount === entry.amount &&
            rec.totalClaimAmount !== rec.grossAmount
          ) {
            baseScore = 105;
            label = '청구총액 일치';
            markExp = true;
          } else if (rec.grossAmount > 0 && rec.grossAmount === entry.amount) {
            baseScore = 100;
            label = days === 0 ? '당일 탁송료 일치' : `탁송료 일치 (+${days}일)`;
            markExp = rec.fuelAmount === 0 && rec.extraExpenseAmount === 0;
          } else if (rec.grossAmount > 0 && Math.abs(withheldAmt - entry.amount) <= 100) {
            baseScore = 80;
            label = '3.3% 차감액 일치';
            markExp = rec.fuelAmount === 0 && rec.extraExpenseAmount === 0;
          } else if (rec.netAmount > 0 && rec.netAmount === entry.amount) {
            baseScore = 75;
            label = '순수익(수수료차감) 일치';
            markExp = false;
          } else {
            continue;
          }

          let score = baseScore;
          if (days === 0) score += 30;
          else if (days === 1) score += 20;
          else if (days >= 0 && days <= 7) score += 10;

          if (rec.platform && rec.platform === entry.platform) score += 15;
          if (entry.kind === 'DEPOSIT_SETTLEMENT') score += 10;

          if (score > bestScore) {
            bestScore = score;
            bestRecord = rec;
            bestLabel = label;
            bestMarkExpense = markExp;
          }
        }

        if (bestRecord) {
          usedRecordIds.add(bestRecord.id);
        }

        const shouldAutoSelect = Boolean(
          bestRecord && (entry.kind === 'DEPOSIT_SETTLEMENT' || bestScore >= 100)
        );

        depositItems.push({
          tempId: `dep_${Date.now()}_${idx}`,
          selected: shouldAutoSelect,
          platform: entry.platform,
          date: entry.date,
          amount: entry.amount,
          description: entry.description,
          kind: entry.kind === 'DEPOSIT_SETTLEMENT' ? 'DEPOSIT_SETTLEMENT' : 'DEPOSIT_OTHER',
          matchedRecordId: bestRecord ? bestRecord.id : '',
          matchLabel: bestRecord ? bestLabel : '미매칭 (직접 선택)',
          markExpensePaid: bestMarkExpense,
        });
      }
    });

    return { depositItems, deductionItems, skippedItems };
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    e.target.value = '';

    setLoading(true);
    const allEntries: Array<RawMileageEntry & { platform: string }> = [];
    const seenSliceKeys = new Set<string>();
    const errors: string[] = [];

    try {
      for (let fIdx = 0; fIdx < files.length; fIdx++) {
        const file = files[fIdx];
        let slices: Array<{ base64: string; mimeType: string }> = [];
        try {
          slices = await prepareLedgerSlices(file);
        } catch (err: any) {
          errors.push(`${file.name}: ${err?.message || '이미지 준비 실패'}`);
          continue;
        }

        for (let sIdx = 0; sIdx < slices.length; sIdx++) {
          setProgressText(
            slices.length > 1
              ? `입출금 내역 분할 분석 중... (${fIdx + 1}/${files.length}장 · 구간 ${sIdx + 1}/${slices.length})`
              : files.length > 1
              ? `입출금 내역 분석 중... (${fIdx + 1}/${files.length}장)`
              : 'AI가 마일리지·입금 내역 분석 중...'
          );

          try {
            const { base64, mimeType } = slices[sIdx];
            const res = await fetch('/api/ocr-parse', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                mode: 'mileage_ledger',
                imageBase64: base64,
                mimeType,
              }),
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

            const platform = String(json?.data?.platform || '아이콘');
            const entries: RawMileageEntry[] = Array.isArray(json?.data?.entries)
              ? json.data.entries
              : [];

            entries.forEach((entry) => {
              const normDesc = String(entry.description || '').replace(/\s+/g, '');
              // 긴 스샷 분할 겹침 영역 중복 제거 (잔액이 있는 경우 잔액까지 포함해 정확히 판별)
              const dedupKey =
                entry.balance > 0
                  ? `${platform}|${entry.date}|${entry.amount}|${entry.balance}|${normDesc}`
                  : `${platform}|${entry.date}|${entry.amount}|${normDesc}|${sIdx}`;

              if (entry.balance > 0 && seenSliceKeys.has(dedupKey)) return;
              seenSliceKeys.add(dedupKey);

              allEntries.push({ ...entry, platform });
            });
          } catch (sliceErr: any) {
            errors.push(`${file.name}: ${sliceErr?.message || '분석 실패'}`);
          }
        }
      }

      if (allEntries.length === 0) {
        alert(
          '입출금 내역 분석 실패:\n' +
            (errors.length > 0 ? errors.join('\n') : '인식된 입출금 내역이 없습니다.')
        );
        return;
      }

      const { depositItems, deductionItems, skippedItems } = runAutoMatching(allEntries);
      setDeposits(depositItems);
      setRawDeductions(deductionItems);
      setGroupedDeductions(buildGroupedDeductions(deductionItems));
      setSkipped(skippedItems);

      if (depositItems.length > 0) setActiveTab('deposits');
      else if (deductionItems.length > 0) setActiveTab('expenses');
      else setActiveTab('skipped');

      setModalOpen(true);

      if (errors.length > 0) {
        alert(`일부 구간에서 오류가 있었습니다:\n${errors.join('\n')}`);
      }
    } finally {
      setLoading(false);
      setProgressText('');
    }
  };

  const updateDeposit = (tempId: string, patch: Partial<DepositMatchItem>) => {
    setDeposits((prev) =>
      prev.map((item) => {
        if (item.tempId !== tempId) return item;
        const next = { ...item, ...patch };
        if (patch.matchedRecordId !== undefined) {
          next.selected = Boolean(patch.matchedRecordId);
          next.matchLabel = patch.matchedRecordId ? '직접 매칭됨' : '미매칭 (직접 선택)';
        }
        return next;
      })
    );
  };

  const currentDeductions = groupByMonth ? groupedDeductions : rawDeductions;
  const setCurrentDeductions = (updater: (prev: DeductionItem[]) => DeductionItem[]) => {
    if (groupByMonth) setGroupedDeductions(updater);
    else setRawDeductions(updater);
  };

  const updateDeduction = (tempId: string, patch: Partial<DeductionItem>) => {
    setCurrentDeductions((prev) =>
      prev.map((item) => (item.tempId === tempId ? { ...item, ...patch } : item))
    );
  };

  const selectedDeposits = deposits.filter((d) => d.selected && d.matchedRecordId);
  const selectedDeductions = currentDeductions.filter((e) => e.selected && e.amount > 0);
  const totalSelectedDepositAmt = selectedDeposits.reduce((s, d) => s + d.amount, 0);
  const totalSelectedExpenseAmt = selectedDeductions.reduce((s, e) => s + e.amount, 0);

  const handleSettleSelectedDeposits = async () => {
    if (settling) return;
    if (selectedDeposits.length === 0) {
      alert('입금 완료 처리할 매칭 건을 1건 이상 선택해 주세요.');
      return;
    }

    // 동일 운행 건 중복 선택 방지
    const uniqueMap = new Map<string, DepositMatchItem>();
    selectedDeposits.forEach((d) => uniqueMap.set(d.matchedRecordId, d));
    const targets = Array.from(uniqueMap.values());

    setSettling(true);
    try {
      const updates: SettledRecordUpdate[] = [];
      const failed: string[] = [];

      for (const item of targets) {
        const payload: any = {
          is_gross_paid: true,
          paid_at: item.date,
        };
        if (item.markExpensePaid) {
          payload.is_expense_paid = true;
        }

        let { error } = await supabase
          .from('driving_records')
          .update(payload)
          .eq('id', item.matchedRecordId);

        if (error && (error.message.includes('paid_at') || error.message.includes('column'))) {
          const { paid_at, ...fallbackPayload } = payload;
          const retry = await supabase
            .from('driving_records')
            .update(fallbackPayload)
            .eq('id', item.matchedRecordId);
          error = retry.error;
        }

        if (error) {
          failed.push(`${item.date} ${formatWon(item.amount)}: ${error.message}`);
        } else {
          const orig = existingRecords.find((r) => r.id === item.matchedRecordId);
          updates.push({
            id: item.matchedRecordId,
            isGrossPaid: true,
            isExpensePaid: item.markExpensePaid ? true : Boolean(orig?.isExpensePaid),
            paidAt: item.date,
          });
        }
      }

      if (updates.length > 0) {
        onRecordsSettled(updates);
        const settledIds = new Set(updates.map((u) => u.id));
        setDeposits((prev) =>
          prev.map((d) =>
            settledIds.has(d.matchedRecordId)
              ? { ...d, selected: false, matchLabel: '✅ 입금 완료 처리됨' }
              : d
          )
        );
      }

      if (failed.length > 0) {
        alert(`일부 처리 실패 (${updates.length}건 성공):\n${failed.join('\n')}`);
      } else {
        alert(`총 ${updates.length}건의 미수금이 입금 완료 처리되었습니다!`);
      }
    } catch (err: any) {
      alert('입금 처리 중 오류: ' + (err?.message || '알 수 없는 오류'));
    } finally {
      setSettling(false);
    }
  };

  const handleSaveSelectedExpenses = async () => {
    if (savingExpenses) return;
    if (selectedDeductions.length === 0) {
      alert('등록할 보험·원천징수 경비를 1건 이상 선택해 주세요.');
      return;
    }

    const payloads: MileageExpensePayload[] = selectedDeductions.map((item) => ({
      date: item.date,
      category: item.category,
      amount: item.amount,
      memo: item.memo.trim() || `${item.platform} ${item.description}`,
      platform: item.platform,
    }));

    setSavingExpenses(true);
    try {
      if (onSaveExpenses) {
        const res = await onSaveExpenses(payloads);
        if (!res.ok) {
          alert('경비 일괄 저장 실패: ' + (res.error || '알 수 없는 오류'));
          return;
        }
      } else {
        // onSaveExpenses 콜백이 연결되지 않은 경우 기본 expenses 테이블에 안전 저장 시도
        const baseTs = Date.now();
        const rows = payloads.map((p, idx) => ({
          id: `exp_mileage_${baseTs}_${idx}`,
          user_id: userId,
          date: p.date,
          category: p.category,
          amount: p.amount,
          memo: p.memo,
        }));
        const { error } = await supabase.from('expenses').insert(rows);
        if (error) {
          alert(
            `경비 테이블 저장 실패: ${error.message}\n(App.tsx의 onSaveExpenses 콜백에 기존 경비 테이블을 연결해 주세요.)`
          );
          return;
        }
      }

      setCurrentDeductions((prev) => prev.map((e) => (e.selected ? { ...e, selected: false } : e)));
      alert(
        `총 ${payloads.length}건 (합계 ${formatWon(totalSelectedExpenseAmt)})의 공제 경비가 일괄 등록되었습니다!`
      );
    } catch (err: any) {
      alert('경비 등록 중 오류: ' + (err?.message || '알 수 없는 오류'));
    } finally {
      setSavingExpenses(false);
    }
  };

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
        className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-[#38BDF8]/20 to-[#8B5CF6]/20 hover:from-[#38BDF8]/30 hover:to-[#8B5CF6]/30 border border-[#38BDF8]/40 text-[#38BDF8] text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer transition-all shadow-sm"
      >
        <Wallet className="w-4 h-4" />
        {loading
          ? progressText || 'AI가 마일리지·입금 내역 분석 중...'
          : '💳 마일리지 입출금·은행 입금 스샷 업로드 (미수금 매칭 · 보험/세금 경비)'}
      </button>

      {modalOpen && (
        <div
          className="fixed inset-0 z-[85] flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm"
          onClick={() => !settling && !savingExpenses && setModalOpen(false)}
        >
          <div
            className="w-full max-w-4xl glass-card rounded-2xl p-4 sm:p-6 shadow-2xl relative max-h-[90vh] flex flex-col border border-[#38BDF8]/40"
            onClick={(e) => e.stopPropagation()}
          >
            {/* 헤더 */}
            <div className="flex items-start justify-between gap-2 mb-3">
              <div>
                <h3 className="text-sm sm:text-base font-extrabold text-white flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-[#38BDF8]" />
                  마일리지 입출금 · 미수금 매칭 & 공제 경비 정리
                </h3>
                <p className="text-[11px] text-slate-300 mt-1">
                  후불입금은 미수금과 자동 매칭하고, 산재·고용보험·원천징수·라이센스는 경비로 한 번에 등록합니다.
                </p>
              </div>
              <button
                type="button"
                disabled={settling || savingExpenses}
                onClick={() => setModalOpen(false)}
                className="text-slate-400 hover:text-white p-1 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* 3개 탭 */}
            <div className="grid grid-cols-3 gap-2 mb-3">
              <button
                type="button"
                onClick={() => setActiveTab('deposits')}
                className={`py-2 px-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 border transition-all cursor-pointer ${
                  activeTab === 'deposits'
                    ? 'bg-[#38BDF8]/20 border-[#38BDF8] text-[#38BDF8]'
                    : 'bg-[#0B1120] border-white/10 text-slate-400 hover:text-white'
                }`}
              >
                <ArrowDownCircle className="w-3.5 h-3.5" />
                입금 매칭 ({deposits.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('expenses')}
                className={`py-2 px-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 border transition-all cursor-pointer ${
                  activeTab === 'expenses'
                    ? 'bg-[#EC4899]/20 border-[#EC4899] text-[#F472B6]'
                    : 'bg-[#0B1120] border-white/10 text-slate-400 hover:text-white'
                }`}
              >
                <Receipt className="w-3.5 h-3.5" />
                보험·세금 경비 ({currentDeductions.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('skipped')}
                className={`py-2 px-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 border transition-all cursor-pointer ${
                  activeTab === 'skipped'
                    ? 'bg-white/15 border-white/40 text-white'
                    : 'bg-[#0B1120] border-white/10 text-slate-400 hover:text-white'
                }`}
              >
                <Ban className="w-3.5 h-3.5" />
                자동 제외 ({skipped.length})
              </button>
            </div>

            {/* 탭 1: 미수금 입금 매칭 */}
            {activeTab === 'deposits' && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0B1120] border border-white/10 rounded-xl px-3.5 py-2.5 mb-3 text-xs">
                  <span className="text-slate-300">
                    현재 미수금 <strong className="text-white">{unpaidRecords.length}건</strong> 중{' '}
                    <strong className="text-[#38BDF8]">{selectedDeposits.length}건</strong> 선택됨
                  </span>
                  <span className="text-slate-300">
                    선택 입금 합계{' '}
                    <strong className="text-[#38BDF8]">{formatWon(totalSelectedDepositAmt)}</strong>
                  </span>
                </div>

                <div className="overflow-y-auto pr-1 space-y-2.5 flex-1">
                  {deposits.length === 0 ? (
                    <div className="text-center py-10 text-slate-400 text-xs">
                      인식된 후불입금·입금 내역이 없습니다.
                    </div>
                  ) : (
                    deposits.map((item) => {
                      const isMatched = Boolean(item.matchedRecordId);
                      return (
                        <div
                          key={item.tempId}
                          className={`p-3.5 rounded-xl border space-y-2 transition-all ${
                            item.selected && isMatched
                              ? 'bg-[#0B1120] border-[#38BDF8]/50'
                              : !isMatched
                              ? 'bg-amber-500/10 border-amber-400/40'
                              : 'bg-[#0B1120]/60 border-white/10 opacity-70'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={item.selected}
                                disabled={!isMatched}
                                onChange={(e) =>
                                  updateDeposit(item.tempId, { selected: e.target.checked })
                                }
                                className="w-4 h-4 rounded text-[#38BDF8] cursor-pointer disabled:opacity-40"
                              />
                              <span className="px-2 py-0.5 rounded bg-white/10 text-slate-200 text-[10px] font-bold">
                                {item.platform}
                              </span>
                              <span className="text-xs font-bold text-slate-200">{item.date}</span>
                              <span className="text-xs text-slate-300">{item.description}</span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-extrabold text-[#38BDF8]">
                                +{formatWon(item.amount)}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-bold flex items-center gap-1 ${
                                  isMatched
                                    ? 'bg-[#38BDF8]/20 text-[#38BDF8] border border-[#38BDF8]/40'
                                    : 'bg-amber-500/20 text-amber-300 border border-amber-400/40'
                                }`}
                              >
                                {isMatched ? (
                                  <Link2 className="w-3 h-3" />
                                ) : (
                                  <AlertCircle className="w-3 h-3" />
                                )}
                                {item.matchLabel}
                              </span>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                            <div className="sm:col-span-9">
                              <select
                                value={item.matchedRecordId}
                                onChange={(e) =>
                                  updateDeposit(item.tempId, { matchedRecordId: e.target.value })
                                }
                                className="w-full px-2.5 py-1.5 rounded-lg text-xs"
                              >
                                <option value="">-- 매칭할 미수금 운행 건 선택 --</option>
                                {unpaidRecords.map((rec) => (
                                  <option key={rec.id} value={rec.id}>
                                    [{rec.date}] {rec.departure} → {rec.destination} (탁송료{' '}
                                    {rec.grossAmount.toLocaleString()}원
                                    {rec.totalClaimAmount !== rec.grossAmount
                                      ? ` / 총청구 ${rec.totalClaimAmount.toLocaleString()}원`
                                      : ''}
                                    )
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div className="sm:col-span-3 flex items-center justify-end">
                              <label className="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={item.markExpensePaid}
                                  disabled={!isMatched}
                                  onChange={(e) =>
                                    updateDeposit(item.tempId, {
                                      markExpensePaid: e.target.checked,
                                    })
                                  }
                                  className="w-3.5 h-3.5 rounded text-[#8B5CF6] cursor-pointer"
                                />
                                대납경비도 완납
                              </label>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                <div className="mt-4 pt-3 border-t border-white/10 flex gap-2">
                  <button
                    type="button"
                    disabled={settling}
                    onClick={() => setModalOpen(false)}
                    className="px-4 py-2.5 bg-[#0B1120] border border-white/15 hover:bg-white/10 text-slate-300 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    닫기
                  </button>
                  <button
                    type="button"
                    disabled={settling || selectedDeposits.length === 0}
                    onClick={handleSettleSelectedDeposits}
                    className="flex-1 py-2.5 hp-primary-btn rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {settling
                      ? '미수금 입금 처리 중...'
                      : `선택 ${selectedDeposits.length}건 입금 완료 처리 (${formatWon(totalSelectedDepositAmt)})`}
                  </button>
                </div>
              </>
            )}

            {/* 탭 2: 보험·원천징수·라이센스 경비 일괄 등록 */}
            {activeTab === 'expenses' && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0B1120] border border-white/10 rounded-xl px-3.5 py-2.5 mb-3 text-xs">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setGroupByMonth(true)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold cursor-pointer transition-all flex items-center gap-1 ${
                        groupByMonth
                          ? 'bg-[#8B5CF6] text-white'
                          : 'bg-white/10 text-slate-300 hover:bg-white/20'
                      }`}
                    >
                      <Layers className="w-3 h-3" /> 항목별 월 합산 (추천)
                    </button>
                    <button
                      type="button"
                      onClick={() => setGroupByMonth(false)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold cursor-pointer transition-all ${
                        !groupByMonth
                          ? 'bg-[#8B5CF6] text-white'
                          : 'bg-white/10 text-slate-300 hover:bg-white/20'
                      }`}
                    >
                      건별 전체 ({rawDeductions.length}건)
                    </button>
                  </div>
                  <span className="text-slate-300">
                    선택 경비 합계{' '}
                    <strong className="text-[#F472B6]">{formatWon(totalSelectedExpenseAmt)}</strong>
                  </span>
                </div>

                <div className="overflow-y-auto pr-1 space-y-2 flex-1">
                  {currentDeductions.length === 0 ? (
                    <div className="text-center py-10 text-slate-400 text-xs">
                      등록할 보험·원천징수·라이센스 공제 내역이 없습니다.
                    </div>
                  ) : (
                    currentDeductions.map((item) => (
                      <div
                        key={item.tempId}
                        className={`p-3 rounded-xl border transition-all ${
                          item.selected
                            ? 'bg-[#0B1120] border-[#EC4899]/40'
                            : 'bg-[#0B1120]/60 border-white/10 opacity-60'
                        }`}
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                          <div className="sm:col-span-3 flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={item.selected}
                              onChange={(e) =>
                                updateDeduction(item.tempId, { selected: e.target.checked })
                              }
                              className="w-4 h-4 rounded text-[#EC4899] cursor-pointer"
                            />
                            <input
                              type="date"
                              value={item.date}
                              onChange={(e) =>
                                updateDeduction(item.tempId, { date: e.target.value })
                              }
                              className="w-full px-2 py-1.5 rounded-lg text-xs"
                            />
                          </div>
                          <div className="sm:col-span-3">
                            <select
                              value={item.category}
                              onChange={(e) =>
                                updateDeduction(item.tempId, { category: e.target.value })
                              }
                              className="w-full px-2 py-1.5 rounded-lg text-xs"
                            >
                              {EXPENSE_CATEGORIES.map((c) => (
                                <option key={c} value={c}>
                                  {c}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="sm:col-span-2">
                            <input
                              type="text"
                              value={formatComma(item.amount)}
                              onChange={(e) =>
                                updateDeduction(item.tempId, { amount: toNumber(e.target.value) })
                              }
                              className="w-full px-2 py-1.5 rounded-lg text-xs text-right"
                            />
                          </div>
                          <div className="sm:col-span-4">
                            <input
                              type="text"
                              value={item.memo}
                              onChange={(e) =>
                                updateDeduction(item.tempId, { memo: e.target.value })
                              }
                              className="w-full px-2.5 py-1.5 rounded-lg text-xs"
                            />
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div className="mt-4 pt-3 border-t border-white/10 flex gap-2">
                  <button
                    type="button"
                    disabled={savingExpenses}
                    onClick={() => setModalOpen(false)}
                    className="px-4 py-2.5 bg-[#0B1120] border border-white/15 hover:bg-white/10 text-slate-300 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    닫기
                  </button>
                  <button
                    type="button"
                    disabled={savingExpenses || selectedDeductions.length === 0}
                    onClick={handleSaveSelectedExpenses}
                    className="flex-1 py-2.5 hp-primary-btn rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Receipt className="w-4 h-4" />
                    {savingExpenses
                      ? '경비 일괄 저장 중...'
                      : `선택 ${selectedDeductions.length}건 경비 일괄 등록 (${formatWon(totalSelectedExpenseAmt)})`}
                  </button>
                </div>
              </>
            )}

            {/* 탭 3: 자동 제외 항목 (중복 차감 방지 내역 확인) */}
            {activeTab === 'skipped' && (
              <>
                <div className="bg-[#0B1120] border border-white/10 rounded-xl px-3.5 py-2.5 mb-3 text-xs text-slate-300">
                  아래 항목은 운행 일지에 이미 반영된 20% 수수료이거나 본인 계좌 출금·0원 항목이라 중복 계산을 막기 위해 자동으로 제외되었습니다.
                </div>

                <div className="overflow-y-auto pr-1 space-y-1.5 flex-1">
                  {skipped.length === 0 ? (
                    <div className="text-center py-10 text-slate-400 text-xs">
                      자동 제외된 항목이 없습니다.
                    </div>
                  ) : (
                    skipped.map((item) => (
                      <div
                        key={item.tempId}
                        className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-[#0B1120]/70 border border-white/10 text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <span className="text-slate-400">{item.date}</span>
                          <span className="text-slate-200 font-bold">{item.description}</span>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="text-slate-400 text-[11px]">{item.reason}</span>
                          <span className="text-slate-300 font-bold">
                            {item.amount.toLocaleString()}원
                          </span>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div className="mt-4 pt-3 border-t border-white/10 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="px-5 py-2.5 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-bold cursor-pointer"
                  >
                    닫기
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
