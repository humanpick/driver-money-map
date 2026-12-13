import React, { useState, useRef, useMemo } from 'react';
import * as XLSX from 'xlsx';
import {
  Sparkles,
  X,
  AlertTriangle,
  Trash2,
  PlusCircle,
  CheckCircle2,
  Receipt,
  ArrowDownCircle,
  Ban,
  Link2,
  Layers,
  RefreshCw,
  Car,
  Info,
  Fuel,
} from 'lucide-react';

export interface UniversalDrivingRecord {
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

export interface UniversalExpenseRecord {
  id: string;
  date: string;
  category: string;
  amount: number;
  memo: string;
  platform?: string;
}

export interface UniversalRecordUpdate {
  id: string;
  fuelAmount?: number;
  extraExpenseAmount?: number;
  totalClaimAmount?: number;
  isGrossPaid?: boolean;
  isExpensePaid?: boolean;
  paidAt?: string;
}

interface DraftDispatch {
  tempId: string;
  selected: boolean;
  isDuplicate: boolean;
  duplicateReason?: string;
  platform: string;
  date: string;
  startTime: string;
  endTime: string;
  departure: string;
  destination: string;
  grossAmount: string;
  feeRate: string;
  memo: string;
  isCashPaid: boolean;
  uncertainFields: string[];
}

interface DraftExpense {
  tempId: string;
  selected: boolean;
  source: 'RECEIPT' | 'DEDUCTION';
  isDuplicate: boolean;
  duplicateReason?: string;
  date: string;
  category: string;
  platform: string;
  amount: string;
  merchant: string;
  evidenceType: string;
  taxHint: string;
  costType: 'SELF' | 'ADVANCE';
  advanceMode: 'SEPARATE' | 'MERGE'; // SEPARATE: 별도 청구 행으로 분리 저장(기본), MERGE: 기존 운행에 합산
  advanceKind: 'FUEL' | 'EXTRA';
  linkedRecordId: string;
  count: number;
  uncertainFields: string[];
}

interface QuickAdvanceEntry {
  id: string;
  recordId: string;
  kind: 'FUEL' | 'EXTRA';
  amount: number;
  separateRow: boolean;
}

interface MatchTarget {
  recordId: string;
  kind: 'GROSS' | 'EXPENSE' | 'BOTH';
  label: string;
  expectedAmount: number;
}

interface DraftDeposit {
  tempId: string;
  selected: boolean;
  platform: string;
  date: string;
  amount: number;
  description: string;
  senderName: string;
  kind: 'DEPOSIT_SETTLEMENT' | 'DEPOSIT_OTHER';
  targets: MatchTarget[];
  matchBadge: string;
  matchType: 'EXACT' | 'WITHHELD' | 'BUNDLE' | 'SMALL_DIFF' | 'MANUAL' | 'UNMATCHED';
  manualOverride: boolean;
}

interface SkippedRow {
  tempId: string;
  date: string;
  amount: number;
  description: string;
  reason: string;
}

interface UnpaidTicket {
  ticketKey: string;
  recordId: string;
  kind: 'GROSS' | 'EXPENSE';
  date: string;
  platform: string;
  departure: string;
  destination: string;
  memo: string;
  amount: number;
  withheldAmount: number;
  netAmount: number;
  label: string;
}

interface VirtualRecord {
  id: string;
  date: string;
  platform: string;
  departure: string;
  destination: string;
  memo: string;
  grossAmount: number;
  netAmount: number;
  fuelAmount: number;
  extraExpenseAmount: number;
  isGrossPaid: boolean;
  isExpensePaid: boolean;
  isNew: boolean;
  isSeparateAdvance?: boolean;
}

interface UniversalSmartUploadProps {
  supabase: any;
  userId: string;
  existingRecords: UniversalDrivingRecord[];
  existingExpenses: UniversalExpenseRecord[];
  onUniversalSaved: (result: {
    addedRecords: UniversalDrivingRecord[];
    updatedRecords: UniversalRecordUpdate[];
    addedExpenses: UniversalExpenseRecord[];
  }) => void;
}

const PLATFORMS = ['로지', '아이콘', '오픈마일', '카카오T', '티맵', '기타어플'];
const EVIDENCE_TYPES = ['신용카드', '체크카드', '현금영수증', '세금계산서', '계좌이체', '현금'];

const CANCELLED_EXPENSE_PATTERN =
  /승인\s*취소|결제\s*취소|매출\s*취소|거래\s*취소|전체\s*취소|부분\s*취소|취소\s*완료|취소\s*전표|환불|반품|무효/i;

const TAX_CATEGORIES = [
  { value: '대중교통', label: '대중교통 (KTX·버스·지하철·택시)' },
  { value: '숙박비', label: '숙박비 (출장 모텔·호텔)' },
  { value: '식대', label: '식대 (휴게소·식당·음료)' },
  { value: '주유·톨비(자비)', label: '주유·톨비 (본인부담·대납)' },
  { value: '차량공유', label: '차량공유 (쏘카·그린카)' },
  { value: '통신비', label: '통신비 (휴대폰·데이터)' },
  { value: '장비·소모품', label: '장비·소모품 (충전기·근무복)' },
  { value: '고정비', label: '고정비 (프로그램·라이센스)' },
  { value: '보험료', label: '보험료 (탁송·산재·고용보험)' },
  { value: '수수료·교육비', label: '수수료·교육비 (출금·안전교육)' },
  { value: '업무추진비', label: '업무추진비 (거래처 식사)' },
  { value: '세금/원천징수', label: '세금/원천징수 (3.3% 기납부)' },
  { value: '기타', label: '기타 업무 경비' },
];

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

const parseExcelDate = (rawVal: any, fallback: string): string => {
  if (rawVal instanceof Date && !isNaN(rawVal.getTime())) {
    const kst = new Date(rawVal.getTime() + 9 * 60 * 60 * 1000);
    return kst.toISOString().split('T')[0];
  }
  const s = String(rawVal || '').trim();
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
    return `${fallback.slice(0, 4)}-${String(Number(md[1])).padStart(2, '0')}-${String(Number(md[2])).padStart(2, '0')}`;
  }
  return fallback;
};

const normPlace = (s: string) =>
  (s || '')
    .replace(/\s+/g, '')
    .replace(/[^가-힣a-zA-Z0-9]/g, '')
    .slice(0, 4);

const normMemoKey = (s: string) =>
  (s || '')
    .replace(/\[[^\]]+\]/g, '')
    .replace(/\s+/g, '')
    .replace(/[^가-힣a-zA-Z0-9]/g, '')
    .slice(0, 5);

const diffDays = (later: string, earlier: string): number => {
  const a = new Date(`${later}T00:00:00`).getTime();
  const b = new Date(`${earlier}T00:00:00`).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 999;
  return Math.round((a - b) / 86400000);
};

const normalizeDeductionGroup = (desc: string): string => {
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
  if (s.includes('가상계좌입금')) return '본인 가상계좌 충전 입금';
  if (s.includes('산재보험') || s.includes('고용보험')) return '보험료 환급/정산 항목';
  return '자동 제외 대상';
};

const isReimbursableReceipt = (merchant: string, category: string): boolean => {
  const text = `${merchant || ''} ${category || ''}`;
  return /주유|충전|LPG|가스|에쓰오일|S-OIL|SK에너지|GS칼텍스|현대오일뱅크|톨|하이패스|통행료|대납/.test(
    text
  );
};

const findBestMatchRecordId = (
  receiptDate: string,
  candidates: Array<{ id: string; date: string }>
): string => {
  if (!candidates || candidates.length === 0) return '';
  const exactDay = candidates.filter((r) => String(r.date || '') === String(receiptDate || ''));
  if (exactDay.length > 0) return exactDay[exactDay.length - 1].id;

  const d = new Date(`${receiptDate}T00:00:00+09:00`);
  if (!isNaN(d.getTime())) {
    for (const offset of [-1, 1, -2, 2, -3, 3]) {
      const probe = new Date(d.getTime() + offset * 86400000).toISOString().slice(0, 10);
      const hit = candidates.filter((r) => String(r.date || '') === probe);
      if (hit.length > 0) return hit[hit.length - 1].id;
    }
  }
  return '';
};

const processExcelFileDirect = async (
  file: File,
  today: string,
  fIdx: number
): Promise<{
  handledDirectly: boolean;
  expenses: DraftExpense[];
  deposits: DraftDeposit[];
  skipped: SkippedRow[];
  slices: Array<{ base64: string; mimeType: string }>;
}> => {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) throw new Error('엑셀 시트가 비어 있습니다.');

  const sheet = workbook.Sheets[firstSheetName];
  const rawRows: any[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: '' });
  const rows = rawRows.filter(
    (r) => Array.isArray(r) && r.some((cell) => String(cell ?? '').trim() !== '')
  );
  if (rows.length === 0) throw new Error('엑셀에 데이터가 없습니다.');

  let headerIdx = 0;
  for (let i = 0; i < Math.min(5, rows.length); i++) {
    const joined = rows[i].map((c) => String(c ?? '').trim()).join('|');
    if (joined.includes('타입') || (joined.includes('일시') && joined.includes('금액'))) {
      headerIdx = i;
      break;
    }
  }

  const headerRow = rows[headerIdx].map((h) => String(h ?? '').trim());
  const dataRows = rows.slice(headerIdx + 1);

  const dateColIdx = headerRow.findIndex((h) => h.includes('일시') || h.includes('날짜') || h.includes('거래일'));
  const typeColIdx = headerRow.findIndex((h) => h === '타입' || h.includes('구분'));
  const amtColIdx = headerRow.findIndex((h) => h === '금액' || h.includes('입출금액') || h.includes('거래금액'));
  const noteColIdx = headerRow.findIndex((h) => h === '비고' || h.includes('적요') || h.includes('내용'));

  if (typeColIdx !== -1 && amtColIdx !== -1) {
    const directExpenses: DraftExpense[] = [];
    const directDeposits: DraftDeposit[] = [];
    const directSkipped: SkippedRow[] = [];
    const defaultPlatform = file.name.includes('아이콘')
      ? '아이콘'
      : file.name.includes('오픈마일')
      ? '오픈마일'
      : '로지';

    dataRows.forEach((row, rIdx) => {
      const dateStr = parseExcelDate(dateColIdx !== -1 ? row[dateColIdx] : '', today);
      const typeVal = String(row[typeColIdx] ?? '').trim();
      const noteVal = noteColIdx !== -1 ? String(row[noteColIdx] ?? '').trim() : '';
      const rawAmt = row[amtColIdx];
      const numAmt =
        typeof rawAmt === 'number'
          ? Math.round(Math.abs(rawAmt))
          : Math.round(Math.abs(Number(String(rawAmt ?? '').replace(/[^0-9.-]/g, '')) || 0));

      if (!typeVal && numAmt === 0) return;

      const isDeposit = typeVal.includes('선입금') || typeVal.includes('입금') || typeVal.startsWith('(+)');
      const isWithdraw = typeVal.includes('선출금') || typeVal.includes('출금') || typeVal.startsWith('(-)');
      const desc = noteVal || typeVal;

      if (numAmt === 0) {
        directSkipped.push({
          tempId: `xl_skip_${Date.now()}_${fIdx}_${rIdx}`,
          date: dateStr,
          amount: 0,
          description: desc,
          reason: '0원 항목',
        });
        return;
      }

      if (isDeposit) {
        if (
          desc.includes('가상계좌입금') ||
          desc.includes('산재보험') ||
          desc.includes('고용보험')
        ) {
          directSkipped.push({
            tempId: `xl_skip_${Date.now()}_${fIdx}_${rIdx}`,
            date: dateStr,
            amount: numAmt,
            description: desc,
            reason: getSkipReason(desc, numAmt),
          });
          return;
        }

        const isSettlement =
          desc.includes('후불') ||
          desc.includes('완)') ||
          desc.includes('운임') ||
          desc.includes('정산') ||
          desc.includes('타사');

        directDeposits.push({
          tempId: `xl_dep_${Date.now()}_${fIdx}_${rIdx}`,
          selected: false,
          platform: defaultPlatform,
          date: dateStr,
          amount: numAmt,
          description: desc,
          senderName: '',
          kind: isSettlement ? 'DEPOSIT_SETTLEMENT' : 'DEPOSIT_OTHER',
          targets: [],
          matchBadge: '매칭 계산 중',
          matchType: 'UNMATCHED',
          manualOverride: false,
        });
        return;
      }

      if (isWithdraw) {
        const compact = desc.replace(/\s+/g, '');
        if (compact.includes('운행수수료') || compact === '출금' || compact.includes('계좌출금')) {
          directSkipped.push({
            tempId: `xl_skip_${Date.now()}_${fIdx}_${rIdx}`,
            date: dateStr,
            amount: -numAmt,
            description: desc,
            reason: getSkipReason(desc, -numAmt),
          });
          return;
        }

        let category = '기타';
        if (compact.includes('산재보험') || compact.includes('고용보험')) category = '보험료';
        else if (compact.includes('라이센스') || compact.includes('프로그램')) category = '고정비';
        else if (compact.includes('원천징수')) category = '세금/원천징수';
        else if (
          compact.includes('출금수수료') ||
          compact.includes('출금SMS') ||
          compact.includes('페널티') ||
          compact.includes('패널티')
        ) {
          category = '수수료·교육비';
        } else {
          directSkipped.push({
            tempId: `xl_skip_${Date.now()}_${fIdx}_${rIdx}`,
            date: dateStr,
            amount: -numAmt,
            description: desc,
            reason: '일반 출금·이체 항목',
          });
          return;
        }

        directExpenses.push({
          tempId: `xl_ded_${Date.now()}_${fIdx}_${rIdx}`,
          selected: true,
          source: 'DEDUCTION',
          isDuplicate: false,
          date: dateStr,
          category,
          platform: defaultPlatform,
          amount: formatComma(numAmt),
          merchant: desc,
          evidenceType: '계좌이체',
          taxHint: category === '세금/원천징수' ? '기납부세액(경비제외·환급용)' : '',
          costType: 'SELF',
          advanceMode: 'SEPARATE',
          advanceKind: 'EXTRA',
          linkedRecordId: '',
          count: 1,
          uncertainFields: [],
        });
      }
    });

    return {
      handledDirectly: true,
      expenses: directExpenses,
      deposits: directDeposits,
      skipped: directSkipped,
      slices: [],
    };
  }

  const rowsPerSlice = 25;
  const slices: Array<{ base64: string; mimeType: string }> = [];

  const renderPage = (pageRows: any[][]) => {
    const width = 1280;
    const rowHeight = 36;
    const padding = 24;
    const height = padding * 2 + pageRows.length * rowHeight;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('엑셀 캔버스 초기화 실패');

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);

    pageRows.forEach((row, rIdx) => {
      const y = padding + rIdx * rowHeight;
      if (rIdx === 0) {
        ctx.fillStyle = '#F1F5F9';
        ctx.fillRect(padding, y, width - padding * 2, rowHeight);
        ctx.font = 'bold 14px sans-serif';
      } else {
        ctx.font = '13px sans-serif';
      }
      ctx.strokeStyle = '#CBD5E1';
      ctx.strokeRect(padding, y, width - padding * 2, rowHeight);

      const lineText = row
        .map((c: any) => (c instanceof Date ? parseExcelDate(c, today) : String(c ?? '').trim()))
        .filter(Boolean)
        .join('  |  ');
      ctx.fillStyle = '#0F172A';
      ctx.fillText(lineText.slice(0, 150), padding + 10, y + 23);
    });

    return { base64: canvas.toDataURL('image/jpeg', 0.9), mimeType: 'image/jpeg' };
  };

  if (dataRows.length === 0) {
    slices.push(renderPage([headerRow]));
  } else {
    for (let i = 0; i < dataRows.length; i += rowsPerSlice) {
      const chunk = [headerRow, ...dataRows.slice(i, i + rowsPerSlice)];
      slices.push(renderPage(chunk));
    }
  }

  return {
    handledDirectly: false,
    expenses: [],
    deposits: [],
    skipped: [],
    slices,
  };
};

const prepareUniversalSlices = (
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

        const headerH = Math.min(Math.round(targetW * 0.65), Math.round(targetH * 0.24));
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

function findBundleCombination(
  tickets: UnpaidTicket[],
  targetAmount: number,
  tolerance = 500
): UnpaidTicket[] | null {
  const candidates = tickets
    .filter((t) => t.amount > 0 && t.amount < targetAmount)
    .slice(0, 24);
  const n = candidates.length;
  if (n < 2) return null;

  let bestCombo: UnpaidTicket[] | null = null;
  let bestDiff = tolerance + 1;

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (candidates[i].recordId === candidates[j].recordId) continue;
      const diff = Math.abs(candidates[i].amount + candidates[j].amount - targetAmount);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestCombo = [candidates[i], candidates[j]];
        if (diff === 0) return bestCombo;
      }
    }
  }
  if (bestCombo) return bestCombo;

  const limit3 = Math.min(n, 20);
  for (let i = 0; i < limit3; i++) {
    for (let j = i + 1; j < limit3; j++) {
      const s2 = candidates[i].amount + candidates[j].amount;
      if (s2 >= targetAmount + tolerance) continue;
      for (let k = j + 1; k < limit3; k++) {
        const diff = Math.abs(s2 + candidates[k].amount - targetAmount);
        if (diff < bestDiff) {
          bestDiff = diff;
          bestCombo = [candidates[i], candidates[j], candidates[k]];
          if (diff === 0) return bestCombo;
        }
      }
    }
  }
  if (bestCombo) return bestCombo;

  const limit4 = Math.min(n, 16);
  for (let i = 0; i < limit4; i++) {
    for (let j = i + 1; j < limit4; j++) {
      const s2 = candidates[i].amount + candidates[j].amount;
      if (s2 >= targetAmount + tolerance) continue;
      for (let k = j + 1; k < limit4; k++) {
        const s3 = s2 + candidates[k].amount;
        if (s3 >= targetAmount + tolerance) continue;
        for (let m = k + 1; m < limit4; m++) {
          const diff = Math.abs(s3 + candidates[m].amount - targetAmount);
          if (diff < bestDiff) {
            bestDiff = diff;
            bestCombo = [candidates[i], candidates[j], candidates[k], candidates[m]];
            if (diff === 0) return bestCombo;
          }
        }
      }
    }
  }
  return bestCombo;
}

export default function UniversalSmartUpload({
  supabase,
  userId,
  existingRecords,
  existingExpenses,
  onUniversalSaved,
}: UniversalSmartUploadProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [loading, setLoading] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [saving, setSaving] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'dispatches' | 'expenses' | 'deposits' | 'skipped'>(
    'dispatches'
  );

  const [dispatches, setDispatches] = useState<DraftDispatch[]>([]);
  const [expenses, setExpenses] = useState<DraftExpense[]>([]);
  const [groupDeductions, setGroupDeductions] = useState(true);
  const [bulkCategory, setBulkCategory] = useState<string>('주유·톨비(자비)');
  const [deposits, setDeposits] = useState<DraftDeposit[]>([]);
  const [skipped, setSkipped] = useState<SkippedRow[]>([]);

  const [quickAdvances, setQuickAdvances] = useState<QuickAdvanceEntry[]>([]);
  const [quickRecordId, setQuickRecordId] = useState<string>('');
  const [quickKind, setQuickKind] = useState<'FUEL' | 'EXTRA'>('FUEL');
  const [quickAmount, setQuickAmount] = useState<string>('');
  const [quickSeparateRow, setQuickSeparateRow] = useState<boolean>(true);

  // 가상 운행 목록 생성: 'SEPARATE' 모드는 기존 운행에 합산하지 않고 독립된 청구 행(운임 0원, 대납 N원)으로 분리!
  const buildVirtualRecords = (
    curDispatches: DraftDispatch[],
    curExpenses: DraftExpense[],
    curQuickAdvances: QuickAdvanceEntry[]
  ): VirtualRecord[] => {
    const map = new Map<string, VirtualRecord>();

    existingRecords.forEach((r) => {
      map.set(r.id, {
        id: r.id,
        date: r.date,
        platform: r.platform || '미지정',
        departure: r.departure,
        destination: r.destination,
        memo: r.memo || '',
        grossAmount: r.grossAmount,
        netAmount: r.netAmount,
        fuelAmount: r.fuelAmount,
        extraExpenseAmount: r.extraExpenseAmount,
        isGrossPaid: r.isGrossPaid,
        isExpensePaid: r.isExpensePaid,
        isNew: false,
      });
    });

    curDispatches
      .filter((d) => d.selected)
      .forEach((d) => {
        const gross = toNumber(d.grossAmount);
        const fee = d.platform === '기타어플' ? toNumber(d.feeRate) : 20;
        const net = Math.round(gross - gross * (fee / 100));
        map.set(d.tempId, {
          id: d.tempId,
          date: d.date,
          platform: d.platform,
          departure: d.departure,
          destination: d.destination,
          memo: d.memo,
          grossAmount: gross,
          netAmount: net,
          fuelAmount: 0,
          extraExpenseAmount: 0,
          isGrossPaid: d.isCashPaid,
          isExpensePaid: false,
          isNew: true,
        });
      });

    curExpenses
      .filter((e) => e.selected && e.costType === 'ADVANCE')
      .forEach((e) => {
        const amt = toNumber(e.amount);
        if (amt <= 0) return;
        const ref = e.linkedRecordId ? map.get(e.linkedRecordId) : undefined;

        if (e.advanceMode === 'MERGE' && ref) {
          // 기존 운행 건에 합산 모드
          if (e.advanceKind === 'FUEL') ref.fuelAmount += amt;
          else ref.extraExpenseAmount += amt;
        } else {
          // 별도 청구 건으로 분리 모드 (운임 0원, 대납 경비 단독 청구 행)
          const sepId = `sep_exp_${e.tempId}`;
          map.set(sepId, {
            id: sepId,
            date: e.date,
            platform: ref?.platform || e.platform || '로지',
            departure: ref ? ref.departure : e.merchant || '주유·대납',
            destination: ref ? ref.destination : e.advanceKind === 'FUEL' ? '대납 주유비' : '대납 부대비',
            memo: ref
              ? `[대납분리] ${ref.date} ${ref.departure}→${ref.destination} · ${e.merchant || ''}`
              : `[대납분리] ${e.merchant || ''}`,
            grossAmount: 0,
            netAmount: 0,
            fuelAmount: e.advanceKind === 'FUEL' ? amt : 0,
            extraExpenseAmount: e.advanceKind === 'EXTRA' ? amt : 0,
            isGrossPaid: true,
            isExpensePaid: false,
            isNew: true,
            isSeparateAdvance: true,
          });
        }
      });

    curQuickAdvances.forEach((qa) => {
      if (qa.amount <= 0) return;
      const ref = qa.recordId ? map.get(qa.recordId) : undefined;
      if (!qa.separateRow && ref) {
        if (qa.kind === 'FUEL') ref.fuelAmount += qa.amount;
        else ref.extraExpenseAmount += qa.amount;
      } else {
        const sepId = `sep_qa_${qa.id}`;
        map.set(sepId, {
          id: sepId,
          date: ref?.date || getTodayKST(),
          platform: ref?.platform || '로지',
          departure: ref ? ref.departure : '주유·대납',
          destination: ref ? ref.destination : qa.kind === 'FUEL' ? '대납 주유비' : '대납 부대비',
          memo: ref
            ? `[대납분리] ${ref.date} ${ref.departure}→${ref.destination}`
            : '[대납분리] 즉석 추가',
          grossAmount: 0,
          netAmount: 0,
          fuelAmount: qa.kind === 'FUEL' ? qa.amount : 0,
          extraExpenseAmount: qa.kind === 'EXTRA' ? qa.amount : 0,
          isGrossPaid: true,
          isExpensePaid: false,
          isNew: true,
          isSeparateAdvance: true,
        });
      }
    });

    return Array.from(map.values()).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  };

  const buildUnpaidTickets = (vRecords: VirtualRecord[]): UnpaidTicket[] => {
    const list: UnpaidTicket[] = [];
    vRecords.forEach((r) => {
      const expAmt = r.fuelAmount + r.extraExpenseAmount;
      const prefix = r.isSeparateAdvance ? '⛽[별도청구] ' : r.isNew ? '🆕 ' : '';
      if (!r.isGrossPaid && r.grossAmount > 0) {
        list.push({
          ticketKey: `${r.id}::GROSS`,
          recordId: r.id,
          kind: 'GROSS',
          date: r.date,
          platform: r.platform,
          departure: r.departure,
          destination: r.destination,
          memo: r.memo,
          amount: r.grossAmount,
          withheldAmount: Math.round(r.grossAmount * 0.967),
          netAmount: r.netAmount,
          label: `${prefix}[${r.date}] ${r.departure}→${r.destination} · 운임 ${r.grossAmount.toLocaleString()}원`,
        });
      }
      if (!r.isExpensePaid && expAmt > 0) {
        list.push({
          ticketKey: `${r.id}::EXPENSE`,
          recordId: r.id,
          kind: 'EXPENSE',
          date: r.date,
          platform: r.platform,
          departure: r.departure,
          destination: r.destination,
          memo: r.memo,
          amount: expAmt,
          withheldAmount: expAmt,
          netAmount: expAmt,
          label: `${prefix}[${r.date}] ${r.departure}→${r.destination} · 대납(주유/경비) ${expAmt.toLocaleString()}원`,
        });
      }
    });
    return list;
  };

  const matchDepositsEngine = (
    rawDeposits: DraftDeposit[],
    vRecords: VirtualRecord[]
  ): DraftDeposit[] => {
    const allTickets = buildUnpaidTickets(vRecords);
    const usedTicketKeys = new Set<string>();

    rawDeposits.forEach((dep) => {
      if (dep.manualOverride) {
        dep.targets.forEach((t) => {
          if (t.kind === 'BOTH') {
            usedTicketKeys.add(`${t.recordId}::GROSS`);
            usedTicketKeys.add(`${t.recordId}::EXPENSE`);
          } else {
            usedTicketKeys.add(`${t.recordId}::${t.kind}`);
          }
        });
      }
    });

    return rawDeposits.map((dep) => {
      if (dep.manualOverride) return dep;

      const senderClean = (dep.senderName || dep.description || '').replace(/\s+/g, '');
      const calcKeywordBonus = (r: VirtualRecord) => {
        if (!senderClean || senderClean.length < 2) return 0;
        const hay = `${r.memo} ${r.departure} ${r.destination}`.replace(/\s+/g, '');
        if (!hay) return 0;
        const token = senderClean.replace(/\(주\)|주식회사|모터스|탁송|후불입금|완\)/g, '').slice(0, 3);
        if (token.length >= 2 && hay.includes(token)) return 20;
        return 0;
      };

      const calcDateBonus = (days: number) => {
        if (days === 0) return 30;
        if (days === 1) return 22;
        if (days >= 2 && days <= 7) return 15;
        if (days >= 8 && days <= 15) return 8;
        return 2;
      };

      let bestScore = -1;
      let bestTargets: MatchTarget[] = [];
      let bestBadge = '미매칭 (직접 선택)';
      let bestType: DraftDeposit['matchType'] = 'UNMATCHED';
      let bestKeysToConsume: string[] = [];

      for (const r of vRecords) {
        const days = diffDays(dep.date, r.date);
        if (days < -1 || days > 60) continue;

        const grossKey = `${r.id}::GROSS`;
        const expKey = `${r.id}::EXPENSE`;
        const grossAvail = !r.isGrossPaid && r.grossAmount > 0 && !usedTicketKeys.has(grossKey);
        const expAmt = r.fuelAmount + r.extraExpenseAmount;
        const expAvail = !r.isExpensePaid && expAmt > 0 && !usedTicketKeys.has(expKey);
        if (!grossAvail && !expAvail) continue;

        const prefix = r.isSeparateAdvance ? '⛽[별도청구] ' : r.isNew ? '🆕 ' : '';
        const withheldGross = Math.round(r.grossAmount * 0.967);
        const extraBonus =
          calcDateBonus(days) +
          (r.platform === dep.platform ? 15 : 0) +
          (dep.kind === 'DEPOSIT_SETTLEMENT' ? 10 : 0) +
          calcKeywordBonus(r);

        const tryCandidate = (
          baseScore: number,
          targets: MatchTarget[],
          badge: string,
          mType: DraftDeposit['matchType'],
          keys: string[]
        ) => {
          const total = baseScore + extraBonus;
          if (total > bestScore) {
            bestScore = total;
            bestTargets = targets;
            bestBadge = badge;
            bestType = mType;
            bestKeysToConsume = keys;
          }
        };

        if (grossAvail && expAvail) {
          const combined = r.grossAmount + expAmt;
          const combinedWithheld = withheldGross + expAmt;
          if (dep.amount === combined) {
            tryCandidate(
              125,
              [
                {
                  recordId: r.id,
                  kind: 'BOTH',
                  label: `${prefix}[${r.date}] ${r.departure}→${r.destination} · 운임+대납 ${combined.toLocaleString()}원`,
                  expectedAmount: combined,
                },
              ],
              '운임+대납 합산 일치',
              'EXACT',
              [grossKey, expKey]
            );
          } else if (Math.abs(dep.amount - combinedWithheld) <= 100) {
            tryCandidate(
              118,
              [
                {
                  recordId: r.id,
                  kind: 'BOTH',
                  label: `${prefix}[${r.date}] ${r.departure}→${r.destination} · 운임(3.3%)+대납`,
                  expectedAmount: combinedWithheld,
                },
              ],
              '운임3.3%+대납 합산 일치',
              'WITHHELD',
              [grossKey, expKey]
            );
          } else if (Math.abs(dep.amount - combined) <= 1000) {
            const diff = dep.amount - combined;
            tryCandidate(
              85,
              [
                {
                  recordId: r.id,
                  kind: 'BOTH',
                  label: `${prefix}[${r.date}] ${r.departure}→${r.destination} · 운임+대납 ${combined.toLocaleString()}원`,
                  expectedAmount: combined,
                },
              ],
              `합산 소액차액 (${diff > 0 ? '+' : ''}${diff.toLocaleString()}원)`,
              'SMALL_DIFF',
              [grossKey, expKey]
            );
          }
        }

        if (grossAvail) {
          if (dep.amount === r.grossAmount) {
            tryCandidate(
              108,
              [
                {
                  recordId: r.id,
                  kind: 'GROSS',
                  label: `${prefix}[${r.date}] ${r.departure}→${r.destination} · 운임 ${r.grossAmount.toLocaleString()}원`,
                  expectedAmount: r.grossAmount,
                },
              ],
              days === 0 ? '당일 운임 일치' : `운임 일치 (+${days}일)`,
              'EXACT',
              [grossKey]
            );
          } else if (Math.abs(dep.amount - withheldGross) <= 100) {
            tryCandidate(
              96,
              [
                {
                  recordId: r.id,
                  kind: 'GROSS',
                  label: `${prefix}[${r.date}] ${r.departure}→${r.destination} · 운임 ${r.grossAmount.toLocaleString()}원`,
                  expectedAmount: withheldGross,
                },
              ],
              '운임 3.3% 공제 일치',
              'WITHHELD',
              [grossKey]
            );
          } else if (r.netAmount > 0 && dep.amount === r.netAmount) {
            tryCandidate(
              88,
              [
                {
                  recordId: r.id,
                  kind: 'GROSS',
                  label: `${prefix}[${r.date}] ${r.departure}→${r.destination} · 순수익 ${r.netAmount.toLocaleString()}원`,
                  expectedAmount: r.netAmount,
                },
              ],
              '순수익(수수료차감) 일치',
              'EXACT',
              [grossKey]
            );
          } else if (Math.abs(dep.amount - r.grossAmount) <= 1000) {
            const diff = dep.amount - r.grossAmount;
            tryCandidate(
              80,
              [
                {
                  recordId: r.id,
                  kind: 'GROSS',
                  label: `${prefix}[${r.date}] ${r.departure}→${r.destination} · 운임 ${r.grossAmount.toLocaleString()}원`,
                  expectedAmount: r.grossAmount,
                },
              ],
              `운임 소액차액 (${diff > 0 ? '+' : ''}${diff.toLocaleString()}원)`,
              'SMALL_DIFF',
              [grossKey]
            );
          }
        }

        if (expAvail) {
          if (dep.amount === expAmt) {
            tryCandidate(
              104,
              [
                {
                  recordId: r.id,
                  kind: 'EXPENSE',
                  label: `${prefix}[${r.date}] ${r.departure}→${r.destination} · 대납(주유/경비) ${expAmt.toLocaleString()}원`,
                  expectedAmount: expAmt,
                },
              ],
              '대납(주유/경비) 단독 일치',
              'EXACT',
              [expKey]
            );
          } else if (Math.abs(dep.amount - expAmt) <= 1000) {
            const diff = dep.amount - expAmt;
            tryCandidate(
              78,
              [
                {
                  recordId: r.id,
                  kind: 'EXPENSE',
                  label: `${prefix}[${r.date}] ${r.departure}→${r.destination} · 대납(주유/경비) ${expAmt.toLocaleString()}원`,
                  expectedAmount: expAmt,
                },
              ],
              `대납 소액차액 (${diff > 0 ? '+' : ''}${diff.toLocaleString()}원)`,
              'SMALL_DIFF',
              [expKey]
            );
          }
        }
      }

      if (bestTargets.length === 0) {
        const eligibleTickets = allTickets.filter((t) => {
          if (usedTicketKeys.has(t.ticketKey)) return false;
          const days = diffDays(dep.date, t.date);
          return days >= -1 && days <= 60;
        });

        const combo = findBundleCombination(eligibleTickets, dep.amount, 500);
        if (combo && combo.length >= 2) {
          const sumAmt = combo.reduce((s, t) => s + t.amount, 0);
          const diff = dep.amount - sumAmt;
          bestTargets = combo.map((t) => ({
            recordId: t.recordId,
            kind: t.kind,
            label: t.label,
            expectedAmount: t.amount,
          }));
          bestKeysToConsume = combo.map((t) => t.ticketKey);
          bestType = 'BUNDLE';
          bestBadge =
            diff === 0
              ? `묶음 입금 (${combo.length}건 합산 일치)`
              : `묶음 입금 (${combo.length}건 · 차액 ${diff > 0 ? '+' : ''}${diff}원)`;
          bestScore = 92;
        }
      }

      bestKeysToConsume.forEach((k) => usedTicketKeys.add(k));

      return {
        ...dep,
        selected: bestTargets.length > 0 && (dep.kind === 'DEPOSIT_SETTLEMENT' || bestScore >= 92),
        targets: bestTargets,
        matchBadge: bestBadge,
        matchType: bestType,
      };
    });
  };

  const virtualRecords = useMemo(
    () => buildVirtualRecords(dispatches, expenses, quickAdvances),
    [dispatches, expenses, quickAdvances, existingRecords]
  );

  // 선택 드롭다운용 실제 운행 목록 (별도 청구 행 제외)
  const baseSelectableRecords = useMemo(
    () => virtualRecords.filter((r) => !r.isSeparateAdvance),
    [virtualRecords]
  );

  const unpaidTicketOptions = useMemo(
    () => buildUnpaidTickets(virtualRecords),
    [virtualRecords]
  );

  const displayedExpenses = useMemo(() => {
    if (!groupDeductions) return expenses;
    const receipts = expenses.filter((e) => e.source === 'RECEIPT');
    const deductions = expenses.filter((e) => e.source === 'DEDUCTION');
    const groupedMap = new Map<string, DraftExpense>();

    deductions.forEach((item) => {
      const ym = item.date.slice(0, 7);
      const grpName = normalizeDeductionGroup(item.merchant);
      const key = `${item.platform}|${ym}|${grpName}`;
      const prev = groupedMap.get(key);
      if (!prev) {
        groupedMap.set(key, {
          ...item,
          tempId: `grp_${key}`,
          merchant: `${item.platform} ${grpName} (${ym} · 1건)`,
          count: 1,
        });
      } else {
        const nextCount = prev.count + 1;
        const nextAmt = toNumber(prev.amount) + toNumber(item.amount);
        groupedMap.set(key, {
          ...prev,
          date: item.date > prev.date ? item.date : prev.date,
          amount: formatComma(nextAmt),
          count: nextCount,
          merchant: `${item.platform} ${grpName} (${ym} · ${nextCount}건 합산)`,
        });
      }
    });

    return [...receipts, ...Array.from(groupedMap.values())];
  }, [expenses, groupDeductions]);

  const allExpensesSelected =
    displayedExpenses.length > 0 && displayedExpenses.every((e) => e.selected);
  const selectedExpenseCount = displayedExpenses.filter((e) => e.selected).length;

  const handleToggleAllExpenses = (checked: boolean) => {
    setExpenses((prev) => prev.map((item) => ({ ...item, selected: checked })));
  };

  const handleBulkApplyExpenseCategory = () => {
    if (selectedExpenseCount === 0) {
      alert('먼저 변경할 경비 항목을 1개 이상 선택해 주세요.');
      return;
    }
    const isFuelCat = bulkCategory === '주유·톨비(자비)';
    setExpenses((prev) =>
      prev.map((item) => {
        if (!item.selected) return item;
        return {
          ...item,
          category: bulkCategory,
          ...(isFuelCat ? { advanceKind: 'FUEL' } : {}),
        };
      })
    );
  };

  const handleBulkApplyExpenseCostType = (nextCostType: 'SELF' | 'ADVANCE') => {
    if (selectedExpenseCount === 0) {
      alert('먼저 변경할 경비 항목을 1개 이상 선택해 주세요.');
      return;
    }
    const candidates = [
      ...existingRecords.map((r) => ({ id: r.id, date: r.date })),
      ...dispatches.filter((d) => d.selected).map((d) => ({ id: d.tempId, date: d.date })),
    ];
    setExpenses((prev) =>
      prev.map((item) => {
        if (!item.selected || item.source !== 'RECEIPT') return item;
        if (nextCostType === 'SELF') {
          return { ...item, costType: 'SELF', linkedRecordId: '' };
        }
        const linked = item.linkedRecordId || findBestMatchRecordId(item.date, candidates);
        return {
          ...item,
          costType: 'ADVANCE',
          advanceMode: 'SEPARATE',
          linkedRecordId: linked,
        };
      })
    );
  };

  const handleAddQuickAdvance = () => {
    const amt = toNumber(quickAmount);
    if (!quickSeparateRow && !quickRecordId) {
      alert('기존 운행에 합산하려면 대상 운행 건을 선택해 주세요.');
      return;
    }
    if (amt <= 0) {
      alert('주유·대납 금액을 입력해 주세요.');
      return;
    }
    const nextList: QuickAdvanceEntry[] = [
      ...quickAdvances,
      {
        id: `qa_${Date.now()}`,
        recordId: quickRecordId,
        kind: quickKind,
        amount: amt,
        separateRow: quickSeparateRow,
      },
    ];
    setQuickAdvances(nextList);
    setQuickAmount('');
    const vRecs = buildVirtualRecords(dispatches, expenses, nextList);
    setDeposits((prev) => matchDepositsEngine(prev, vRecs));
  };

  const handleRemoveQuickAdvance = (id: string) => {
    const nextList = quickAdvances.filter((q) => q.id !== id);
    setQuickAdvances(nextList);
    const vRecs = buildVirtualRecords(dispatches, expenses, nextList);
    setDeposits((prev) => matchDepositsEngine(prev, vRecs));
  };

  const matchedDepositsList = deposits.filter((d) => d.targets.length > 0);
  const allMatchedDepositsSelected =
    matchedDepositsList.length > 0 && matchedDepositsList.every((d) => d.selected);

  const handleToggleAllMatchedDeposits = (checked: boolean) => {
    setDeposits((prev) =>
      prev.map((d) => (d.targets.length > 0 ? { ...d, selected: checked } : d))
    );
  };

  const handleClearSelectedDepositTargets = () => {
    setDeposits((prev) =>
      prev.map((d) => {
        if (!d.selected) return d;
        return {
          ...d,
          selected: false,
          targets: [],
          matchBadge: '미매칭 (직접 선택)',
          matchType: 'UNMATCHED',
          manualOverride: true,
        };
      })
    );
  };

  const handleRecomputeMatches = () => {
    const vRecs = buildVirtualRecords(dispatches, expenses, quickAdvances);
    setDeposits((prev) => matchDepositsEngine(prev, vRecs));
  };

  const handleSwitchTab = (tab: 'dispatches' | 'expenses' | 'deposits' | 'skipped') => {
    if (tab === 'deposits' && deposits.length > 0) {
      const vRecs = buildVirtualRecords(dispatches, expenses, quickAdvances);
      setDeposits((prev) => matchDepositsEngine(prev, vRecs));
    }
    setActiveTab(tab);
  };

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const files: File[] = Array.from(fileList);
    e.target.value = '';

    setLoading(true);
    const today = getTodayKST();
    const collectedDispatches: DraftDispatch[] = [];
    const collectedExpenses: DraftExpense[] = [];
    const collectedDeposits: DraftDeposit[] = [];
    const collectedSkipped: SkippedRow[] = [];
    const seenLedgerKeys = new Set<string>();
    const errors: string[] = [];

    try {
      for (let fIdx = 0; fIdx < files.length; fIdx++) {
        const file = files[fIdx];
        const isExcel = /\.(xlsx|xls|csv)$/i.test(file.name);
        let slices: Array<{ base64: string; mimeType: string }> = [];

        try {
          if (isExcel) {
            setProgressText(`엑셀 파일 분석 중... (${file.name})`);
            const excelRes = await processExcelFileDirect(file, today, fIdx);
            if (excelRes.handledDirectly) {
              collectedExpenses.push(...excelRes.expenses);
              collectedDeposits.push(...excelRes.deposits);
              collectedSkipped.push(...excelRes.skipped);
              continue;
            }
            slices = excelRes.slices;
          } else {
            slices = await prepareUniversalSlices(file);
          }
        } catch (err: any) {
          errors.push(`${file.name}: ${err?.message || '파일 처리 실패'}`);
          continue;
        }

        for (let sIdx = 0; sIdx < slices.length; sIdx++) {
          setProgressText(
            slices.length > 1
              ? `만능 분석 중... (${fIdx + 1}/${files.length}장 · 구간 ${sIdx + 1}/${slices.length})`
              : files.length > 1
              ? `만능 분석 중... (${fIdx + 1}/${files.length}장)`
              : 'AI가 스샷·영수증 자동 분류 및 분석 중...'
          );

          try {
            const { base64, mimeType } = slices[sIdx];
            const res = await fetch('/api/ocr-parse', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ mode: 'universal', imageBase64: base64, mimeType }),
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

            const d = json.data || {};

            // 1) 운행 일지 수집
            const rawDispatches = Array.isArray(d.dispatches) ? d.dispatches : [];
            rawDispatches.forEach((raw: any, idx: number) => {
              const date =
                typeof raw.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.date)
                  ? raw.date
                  : today;
              const platform = PLATFORMS.includes(raw.platform) ? raw.platform : '로지';
              const dep = String(raw.departure || '').trim();
              const dst = String(raw.destination || '').trim();
              const startTime = String(raw.startTime || '').trim();
              const endTime = String(raw.endTime || '').trim();
              const gross = toNumber(raw.grossAmount);
              const feeRate = platform === '기타어플' ? String(raw.feeRate ?? '20') : '20';
              const memo = String(raw.memo || '').trim();
              const isCashPaid = Boolean(raw.isCashPaid) && !/완후/.test(`${memo} ${dep} ${dst}`);

              const depKey = normPlace(dep);
              const dstKey = normPlace(dst);

              const isSliceDup =
                slices.length > 1 &&
                collectedDispatches.some(
                  (c) =>
                    c.date === date &&
                    toNumber(c.grossAmount) === gross &&
                    ((startTime && c.startTime === startTime) ||
                      (depKey &&
                        normPlace(c.departure) === depKey &&
                        dstKey &&
                        normPlace(c.destination) === dstKey))
                );
              if (isSliceDup) return;

              const existsInDb = existingRecords.some((r) => {
                if (r.date !== date || r.grossAmount !== gross || gross <= 0) return false;
                if (startTime && r.startTime === startTime) return true;
                const sameDep = depKey && normPlace(r.departure) === depKey;
                const sameDst = dstKey && normPlace(r.destination) === dstKey;
                return Boolean(sameDep || sameDst);
              });

              const existsInBatch = collectedDispatches.some((c) => {
                if (c.date !== date || toNumber(c.grossAmount) !== gross || gross <= 0) return false;
                if (startTime && c.startTime === startTime) return true;
                return Boolean(
                  depKey &&
                    normPlace(c.departure) === depKey &&
                    dstKey &&
                    normPlace(c.destination) === dstKey
                );
              });

              const isDuplicate = existsInDb || existsInBatch;
              const uncertainFields: string[] = Array.isArray(raw.uncertainFields)
                ? [...raw.uncertainFields]
                : [];
              if (!dep && !uncertainFields.includes('departure')) uncertainFields.push('departure');
              if (!dst && !uncertainFields.includes('destination')) uncertainFields.push('destination');
              if (gross <= 0 && !uncertainFields.includes('grossAmount')) {
                uncertainFields.push('grossAmount');
              }

              collectedDispatches.push({
                tempId: `uni_disp_${Date.now()}_${fIdx}_${sIdx}_${idx}`,
                selected: !isDuplicate,
                isDuplicate,
                duplicateReason: existsInDb
                  ? '기존 장부 중복 의심'
                  : existsInBatch
                  ? '업로드 내 중복 의심'
                  : undefined,
                platform,
                date,
                startTime,
                endTime,
                departure: dep,
                destination: dst,
                grossAmount: gross > 0 ? formatComma(gross) : '',
                feeRate,
                memo,
                isCashPaid,
                uncertainFields,
              });
            });

            // 2) 영수증·카드 경비 수집 (주유·톨비는 자동으로 '대납 청구(별도 분리)' 모드로 설정)
            const rawExpenses = Array.isArray(d.expenses) ? d.expenses : [];
            const recordCandidates = [
              ...existingRecords.map((r) => ({ id: r.id, date: r.date })),
              ...collectedDispatches.map((c) => ({ id: c.tempId, date: c.date })),
            ];

            rawExpenses.forEach((raw: any, idx: number) => {
              const date =
                typeof raw.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.date)
                  ? raw.date
                  : today;
              const category = TAX_CATEGORIES.some((c) => c.value === raw.category)
                ? raw.category
                : '기타';
              const rawAmtStr = String(raw.amount ?? 0).trim();
              const isNegativeAmt =
                rawAmtStr.startsWith('-') || (typeof raw.amount === 'number' && raw.amount < 0);
              const amt = toNumber(raw.amount);
              const merchant = String(raw.merchant || '').trim();
              const taxHint = String(raw.taxHint || '').trim();

              if (
                Boolean(raw.isCancelled) ||
                isNegativeAmt ||
                CANCELLED_EXPENSE_PATTERN.test(`${merchant} ${taxHint}`)
              ) {
                collectedSkipped.push({
                  tempId: `uni_skip_exp_${Date.now()}_${fIdx}_${sIdx}_${idx}`,
                  date,
                  amount: isNegativeAmt ? -amt : amt,
                  description: merchant || category,
                  reason: '카드 승인취소·환불 건 자동 제외',
                });
                return;
              }

              const evidenceType = EVIDENCE_TYPES.includes(raw.evidenceType)
                ? raw.evidenceType
                : '신용카드';
              const mKey = normMemoKey(merchant);

              const isSliceDup =
                slices.length > 1 &&
                collectedExpenses.some(
                  (c) =>
                    c.source === 'RECEIPT' &&
                    c.date === date &&
                    toNumber(c.amount) === amt &&
                    normMemoKey(c.merchant) === mKey
                );
              if (isSliceDup) return;

              const existsInDb = existingExpenses.some((ex) => {
                if (ex.date !== date || ex.amount !== amt || amt <= 0) return false;
                const exKey = normMemoKey(ex.memo);
                return !mKey || !exKey || exKey.includes(mKey) || mKey.includes(exKey);
              });

              const uncertainFields: string[] = Array.isArray(raw.uncertainFields)
                ? [...raw.uncertainFields]
                : [];
              if (amt <= 0 && !uncertainFields.includes('amount')) uncertainFields.push('amount');

              const autoReimbursable = isReimbursableReceipt(merchant, category);
              const autoLinkedId = autoReimbursable
                ? findBestMatchRecordId(date, recordCandidates)
                : '';
              const isFuel = /주유|충전|LPG|가스|에쓰오일|S-OIL|SK에너지|GS칼텍스|현대오일뱅크/.test(
                `${merchant} ${category}`
              );

              collectedExpenses.push({
                tempId: `uni_exp_${Date.now()}_${fIdx}_${sIdx}_${idx}`,
                selected: !existsInDb,
                source: 'RECEIPT',
                isDuplicate: existsInDb,
                duplicateReason: existsInDb ? '기존 경비 중복 의심' : undefined,
                date,
                category,
                platform: '공통',
                amount: amt > 0 ? formatComma(amt) : '',
                merchant,
                evidenceType,
                taxHint,
                costType: autoReimbursable ? 'ADVANCE' : 'SELF',
                advanceMode: 'SEPARATE',
                advanceKind: isFuel ? 'FUEL' : 'EXTRA',
                linkedRecordId: autoLinkedId,
                count: 1,
                uncertainFields,
              });
            });

            // 3) 마일리지·은행 입출금 내역 수집
            const rawLedger = Array.isArray(d.ledgerEntries) ? d.ledgerEntries : [];
            rawLedger.forEach((entry: any, idx: number) => {
              const platform = String(entry.platform || d.ledgerPlatform || '아이콘');
              const date =
                typeof entry.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(entry.date)
                  ? entry.date
                  : today;
              const amount = Number(entry.amount) || 0;
              const balance = Number(entry.balance) || 0;
              const description = String(entry.description || '').trim();
              const senderName = String(entry.senderName || '').trim();
              const normDesc = description.replace(/\s+/g, '');

              const dedupKey =
                balance > 0
                  ? `${platform}|${date}|${amount}|${balance}|${normDesc}`
                  : `${platform}|${date}|${amount}|${normDesc}|${senderName}|${sIdx}`;
              if (balance > 0 && seenLedgerKeys.has(dedupKey)) return;
              seenLedgerKeys.add(dedupKey);

              if (entry.kind === 'SKIP') {
                collectedSkipped.push({
                  tempId: `uni_skip_${Date.now()}_${fIdx}_${sIdx}_${idx}`,
                  date,
                  amount,
                  description: senderName ? `${senderName} (${description})` : description,
                  reason: getSkipReason(description, amount),
                });
                return;
              }

              if (entry.kind === 'EXPENSE_DEDUCTION' && amount < 0) {
                const absAmt = Math.abs(amount);
                const category = TAX_CATEGORIES.some((c) => c.value === entry.expenseCategory)
                  ? entry.expenseCategory
                  : '기타';
                collectedExpenses.push({
                  tempId: `uni_ded_${Date.now()}_${fIdx}_${sIdx}_${idx}`,
                  selected: true,
                  source: 'DEDUCTION',
                  isDuplicate: false,
                  date,
                  category,
                  platform: platform === '은행' ? '공통' : platform,
                  amount: formatComma(absAmt),
                  merchant: description,
                  evidenceType: '계좌이체',
                  taxHint: category === '세금/원천징수' ? '기납부세액(경비제외·환급용)' : '',
                  costType: 'SELF',
                  advanceMode: 'SEPARATE',
                  advanceKind: 'EXTRA',
                  linkedRecordId: '',
                  count: 1,
                  uncertainFields: [],
                });
                return;
              }

              if (amount > 0) {
                collectedDeposits.push({
                  tempId: `uni_dep_${Date.now()}_${fIdx}_${sIdx}_${idx}`,
                  selected: false,
                  platform,
                  date,
                  amount,
                  description,
                  senderName,
                  kind:
                    entry.kind === 'DEPOSIT_SETTLEMENT'
                      ? 'DEPOSIT_SETTLEMENT'
                      : 'DEPOSIT_OTHER',
                  targets: [],
                  matchBadge: '매칭 계산 중',
                  matchType: 'UNMATCHED',
                  manualOverride: false,
                });
              }
            });
          } catch (sliceErr: any) {
            errors.push(`${file.name}: ${sliceErr?.message || '분석 오류'}`);
          }
        }
      }

      if (
        collectedDispatches.length === 0 &&
        collectedExpenses.length === 0 &&
        collectedDeposits.length === 0 &&
        collectedSkipped.length === 0
      ) {
        alert(
          '통합 분석 실패:\n' +
            (errors.length > 0 ? errors.join('\n') : '파일에서 장부 내역을 찾지 못했습니다.')
        );
        return;
      }

      setQuickAdvances([]);
      const vRecs = buildVirtualRecords(collectedDispatches, collectedExpenses, []);
      const matchedDeposits = matchDepositsEngine(collectedDeposits, vRecs);

      setDispatches(collectedDispatches);
      setExpenses(collectedExpenses);
      setDeposits(matchedDeposits);
      setSkipped(collectedSkipped);

      if (collectedDispatches.length > 0) setActiveTab('dispatches');
      else if (matchedDeposits.length > 0) setActiveTab('deposits');
      else if (collectedExpenses.length > 0) setActiveTab('expenses');
      else setActiveTab('skipped');

      setModalOpen(true);

      if (errors.length > 0) {
        alert(`일부 파일에서 오류가 있었습니다:\n${errors.join('\n')}`);
      }
    } finally {
      setLoading(false);
      setProgressText('');
    }
  };

  // --- 편집 헬퍼 ---
  const updateDispatch = (tempId: string, patch: Partial<DraftDispatch>) => {
    setDispatches((prev) =>
      prev.map((item) => {
        if (item.tempId !== tempId) return item;
        const next = { ...item, ...patch };
        if (patch.platform && patch.platform !== '기타어플') next.feeRate = '20';
        const keys = Object.keys(patch);
        next.uncertainFields = item.uncertainFields.filter((f) => !keys.includes(f));
        return next;
      })
    );
  };

  const updateExpense = (tempId: string, patch: Partial<DraftExpense>) => {
    if (groupDeductions && tempId.startsWith('grp_')) {
      const grp = displayedExpenses.find((e) => e.tempId === tempId);
      if (!grp) return;
      setExpenses((prev) =>
        prev.map((item) => {
          if (item.source !== 'DEDUCTION') return item;
          const k = `grp_${item.platform}|${item.date.slice(0, 7)}|${normalizeDeductionGroup(item.merchant)}`;
          if (k !== tempId) return item;
          return {
            ...item,
            ...(patch.selected !== undefined ? { selected: patch.selected } : {}),
            ...(patch.category !== undefined ? { category: patch.category } : {}),
          };
        })
      );
      return;
    }

    setExpenses((prev) =>
      prev.map((item) => {
        if (item.tempId !== tempId) return item;
        const next = { ...item, ...patch };
        if (patch.costType === 'ADVANCE' && !next.linkedRecordId) {
          const candidates = [
            ...existingRecords.map((r) => ({ id: r.id, date: r.date })),
            ...dispatches.filter((d) => d.selected).map((d) => ({ id: d.tempId, date: d.date })),
          ];
          next.linkedRecordId = findBestMatchRecordId(next.date, candidates);
        }
        const keys = Object.keys(patch);
        next.uncertainFields = item.uncertainFields.filter((f) => !keys.includes(f));
        return next;
      })
    );
  };

  const addManualTargetToDeposit = (depTempId: string, ticketKey: string) => {
    if (!ticketKey) return;
    const ticket = unpaidTicketOptions.find((t) => t.ticketKey === ticketKey);
    if (!ticket) return;

    setDeposits((prev) =>
      prev.map((d) => {
        if (d.tempId !== depTempId) return d;
        const exists = d.targets.some(
          (t) => t.recordId === ticket.recordId && (t.kind === ticket.kind || t.kind === 'BOTH')
        );
        if (exists) return d;
        const nextTargets: MatchTarget[] = [
          ...d.targets,
          {
            recordId: ticket.recordId,
            kind: ticket.kind,
            label: ticket.label,
            expectedAmount: ticket.amount,
          },
        ];
        return {
          ...d,
          selected: true,
          targets: nextTargets,
          matchBadge:
            nextTargets.length > 1
              ? `직접 묶음 매칭 (${nextTargets.length}건)`
              : '직접 매칭됨',
          matchType: 'MANUAL',
          manualOverride: true,
        };
      })
    );
  };

  const removeTargetFromDeposit = (depTempId: string, idx: number) => {
    setDeposits((prev) =>
      prev.map((d) => {
        if (d.tempId !== depTempId) return d;
        const nextTargets = d.targets.filter((_, i) => i !== idx);
        return {
          ...d,
          selected: nextTargets.length > 0 ? d.selected : false,
          targets: nextTargets,
          matchBadge:
            nextTargets.length === 0
              ? '미매칭 (직접 선택)'
              : nextTargets.length > 1
              ? `직접 묶음 매칭 (${nextTargets.length}건)`
              : '직접 매칭됨',
          matchType: nextTargets.length === 0 ? 'UNMATCHED' : 'MANUAL',
          manualOverride: true,
        };
      })
    );
  };

  // --- 요약 집계 ---
  const selectedDispatches = dispatches.filter((d) => d.selected);
  const selectedSelfExpenses = displayedExpenses.filter(
    (e) => e.selected && e.costType === 'SELF' && toNumber(e.amount) > 0
  );
  // 대납 청구 중 기존 운행 합산(MERGE) vs 별도 청구 행 분리(SEPARATE) 구분
  const selectedAdvanceMergeExpenses = expenses.filter(
    (e) =>
      e.selected &&
      e.costType === 'ADVANCE' &&
      e.advanceMode === 'MERGE' &&
      e.linkedRecordId &&
      toNumber(e.amount) > 0
  );
  const selectedAdvanceSeparateExpenses = expenses.filter(
    (e) =>
      e.selected &&
      e.costType === 'ADVANCE' &&
      e.advanceMode === 'SEPARATE' &&
      toNumber(e.amount) > 0
  );
  const selectedDeposits = deposits.filter((d) => d.selected && d.targets.length > 0);
  const totalActions =
    selectedDispatches.length +
    selectedSelfExpenses.length +
    selectedAdvanceMergeExpenses.length +
    selectedAdvanceSeparateExpenses.length +
    quickAdvances.length +
    selectedDeposits.length;

  const handleSaveAllSequentially = async () => {
    if (saving) return;
    if (totalActions === 0) {
      alert('저장할 항목이 1건 이상 선택되어 있어야 합니다.');
      return;
    }

    setSaving(true);
    try {
      const baseTs = Date.now();
      const tempIdToRealId = new Map<string, string>();
      const addedRecords: UniversalDrivingRecord[] = [];
      const updatedRecordsMap = new Map<string, UniversalRecordUpdate>();
      const addedExpenses: UniversalExpenseRecord[] = [];

      // (A) 기존 운행에 합산(MERGE)할 대납 경비만 운행 ID별로 집계
      const mergeAdvanceByRecordId = new Map<
        string,
        { fuel: number; extra: number; isCardPayment: boolean }
      >();
      selectedAdvanceMergeExpenses.forEach((e) => {
        const prev = mergeAdvanceByRecordId.get(e.linkedRecordId) || {
          fuel: 0,
          extra: 0,
          isCardPayment: false,
        };
        const amt = toNumber(e.amount);
        if (e.advanceKind === 'FUEL') prev.fuel += amt;
        else prev.extra += amt;
        if (e.evidenceType.includes('카드')) prev.isCardPayment = true;
        mergeAdvanceByRecordId.set(e.linkedRecordId, prev);
      });
      quickAdvances
        .filter((qa) => !qa.separateRow && qa.recordId)
        .forEach((qa) => {
          const prev = mergeAdvanceByRecordId.get(qa.recordId) || {
            fuel: 0,
            extra: 0,
            isCardPayment: false,
          };
          if (qa.kind === 'FUEL') prev.fuel += qa.amount;
          else prev.extra += qa.amount;
          mergeAdvanceByRecordId.set(qa.recordId, prev);
        });

      // STEP 1-A: 신규 운행 일지 DB 저장
      if (selectedDispatches.length > 0) {
        const recordPayloads = selectedDispatches.map((d, idx) => {
          const realId = `rec_uni_${baseTs}_${idx}`;
          tempIdToRealId.set(d.tempId, realId);

          const gross = toNumber(d.grossAmount);
          const feeRate = d.platform === '기타어플' ? toNumber(d.feeRate) : 20;
          const adv = mergeAdvanceByRecordId.get(d.tempId) || {
            fuel: 0,
            extra: 0,
            isCardPayment: false,
          };
          const net = Math.round(gross - gross * (feeRate / 100));
          const claimTotal = Math.round(gross + adv.fuel + adv.extra);
          const resolvedPaymentMethod: '현금' | '카드' = adv.isCardPayment ? '카드' : '현금';

          return {
            id: realId,
            user_id: userId,
            date: d.date || getTodayKST(),
            start_time: d.startTime || '-',
            end_time: d.endTime || '-',
            departure: d.departure.trim() || '확인필요',
            destination: d.destination.trim() || '확인필요',
            gross_amount: gross,
            fee_rate: feeRate,
            fuel_amount: adv.fuel,
            extra_expense_amount: adv.extra,
            tip_amount: 0,
            is_gross_paid: d.isCashPaid,
            is_expense_paid: false,
            net_amount: net,
            total_claim_amount: claimTotal,
            payment_method: resolvedPaymentMethod,
            platform: d.platform,
            memo: d.memo.trim(),
            ...(d.isCashPaid ? { paid_at: d.date || getTodayKST() } : {}),
          };
        });

        let { error } = await supabase.from('driving_records').insert(recordPayloads);
        if (
          error &&
          ['payment_method', 'platform', 'memo', 'paid_at', 'column'].some((k) =>
            error.message.includes(k)
          )
        ) {
          const fb = recordPayloads.map((p: any) => {
            const c = { ...p };
            delete c.payment_method;
            delete c.platform;
            delete c.memo;
            delete c.paid_at;
            return c;
          });
          const retry = await supabase.from('driving_records').insert(fb);
          error = retry.error;
        }
        if (error) {
          alert('1단계 운행 일지 저장 실패: ' + error.message);
          return;
        }

        recordPayloads.forEach((p: any) => {
          addedRecords.push({
            id: p.id,
            userId: p.user_id,
            date: p.date,
            startTime: p.start_time,
            endTime: p.end_time,
            departure: p.departure,
            destination: p.destination,
            grossAmount: p.gross_amount,
            feeRate: p.fee_rate,
            fuelAmount: p.fuel_amount,
            extraExpenseAmount: p.extra_expense_amount,
            tipAmount: 0,
            isGrossPaid: Boolean(p.is_gross_paid),
            isExpensePaid: false,
            netAmount: p.net_amount,
            totalClaimAmount: p.total_claim_amount,
            paymentMethod: p.payment_method || '현금',
            platform: p.platform,
            memo: p.memo,
            paidAt: p.paid_at,
          });
        });
      }

      // STEP 1-B: 같은 날짜(YYYY-MM-DD)의 주유·대납 영수증을 날짜별 1건으로 묶어서 저장!
      const separateByDate = new Map<
        string,
        {
          date: string;
          fuelTotal: number;
          extraTotal: number;
          isCard: boolean;
          platform: string;
          departure: string;
          destination: string;
          routeLabel: string;
          itemDetails: string[];
          tempKeys: string[];
        }
      >();

      selectedAdvanceSeparateExpenses.forEach((e) => {
        const amt = toNumber(e.amount);
        const dt = e.date || getTodayKST();
        const ref = e.linkedRecordId
          ? virtualRecords.find((r) => r.id === e.linkedRecordId)
          : undefined;
        const isCard = e.evidenceType.includes('카드');
        const label = `${e.merchant.trim() || (e.advanceKind === 'FUEL' ? '주유' : '대납')}(${amt.toLocaleString()}원)`;

        const prev = separateByDate.get(dt) || {
          date: dt,
          fuelTotal: 0,
          extraTotal: 0,
          isCard: false,
          platform: ref?.platform || '로지',
          departure: ref ? ref.departure : e.merchant.trim() || '주유·대납',
          destination: ref ? ref.destination : '일괄 대납청구',
          routeLabel: ref ? `${ref.departure}→${ref.destination}` : '',
          itemDetails: [],
          tempKeys: [],
        };

        if (e.advanceKind === 'FUEL') prev.fuelTotal += amt;
        else prev.extraTotal += amt;
        if (isCard) prev.isCard = true;
        if (ref && !prev.routeLabel) {
          prev.platform = ref.platform || prev.platform;
          prev.departure = ref.departure;
          prev.destination = ref.destination;
          prev.routeLabel = `${ref.departure}→${ref.destination}`;
        }
        prev.itemDetails.push(label);
        prev.tempKeys.push(`sep_exp_${e.tempId}`);
        separateByDate.set(dt, prev);
      });

      quickAdvances
        .filter((qa) => qa.separateRow)
        .forEach((qa) => {
          const ref = qa.recordId
            ? virtualRecords.find((r) => r.id === qa.recordId)
            : undefined;
          const dt = ref?.date || getTodayKST();
          const label = `${qa.kind === 'FUEL' ? '주유' : '대납'}(${qa.amount.toLocaleString()}원)`;

          const prev = separateByDate.get(dt) || {
            date: dt,
            fuelTotal: 0,
            extraTotal: 0,
            isCard: true,
            platform: ref?.platform || '로지',
            departure: ref ? ref.departure : '주유·대납',
            destination: ref ? ref.destination : '일괄 대납청구',
            routeLabel: ref ? `${ref.departure}→${ref.destination}` : '',
            itemDetails: [],
            tempKeys: [],
          };

          if (qa.kind === 'FUEL') prev.fuelTotal += qa.amount;
          else prev.extraTotal += qa.amount;
          prev.itemDetails.push(label);
          prev.tempKeys.push(`sep_qa_${qa.id}`);
          separateByDate.set(dt, prev);
        });

      const separatePayloads: any[] = [];
      let sepIdx = 0;
      for (const [dt, grp] of separateByDate.entries()) {
        const realId = `rec_adv_${baseTs}_${sepIdx++}`;
        // 해당 날짜에 묶인 모든 임시 키를 하나의 실제 ID로 연결
        grp.tempKeys.forEach((k) => tempIdToRealId.set(k, realId));

        const sumAmt = grp.fuelTotal + grp.extraTotal;
        const detailJoined = grp.itemDetails.join(' + ');
        separatePayloads.push({
          id: realId,
          user_id: userId,
          date: dt,
          start_time: '-',
          end_time: '-',
          departure: grp.departure,
          destination: grp.destination,
          gross_amount: 0,
          fee_rate: 0,
          fuel_amount: grp.fuelTotal,
          extra_expense_amount: grp.extraTotal,
          tip_amount: 0,
          is_gross_paid: true,
          is_expense_paid: false,
          net_amount: 0,
          total_claim_amount: sumAmt,
          payment_method: grp.isCard ? '카드' : '현금',
          platform: grp.platform,
          memo: grp.routeLabel
            ? `[대납주유·분리] ${dt} ${grp.routeLabel} · ${detailJoined}`
            : `[대납주유·분리] ${detailJoined}`,
        });
      }

      quickAdvances
        .filter((qa) => qa.separateRow)
        .forEach((qa, idx) => {
          const sepTempKey = `sep_qa_${qa.id}`;
          const realId = `rec_qadv_${baseTs}_${idx}`;
          tempIdToRealId.set(sepTempKey, realId);

          const ref = qa.recordId
            ? virtualRecords.find((r) => r.id === qa.recordId)
            : undefined;
          const fuelAmt = qa.kind === 'FUEL' ? qa.amount : 0;
          const extraAmt = qa.kind === 'EXTRA' ? qa.amount : 0;

          separatePayloads.push({
            id: realId,
            user_id: userId,
            date: ref?.date || getTodayKST(),
            start_time: '-',
            end_time: '-',
            departure: ref ? ref.departure : '주유·대납',
            destination: ref
              ? ref.destination
              : qa.kind === 'FUEL'
              ? '대납 주유비'
              : '대납 부대비',
            gross_amount: 0,
            fee_rate: 0,
            fuel_amount: fuelAmt,
            extra_expense_amount: extraAmt,
            tip_amount: 0,
            is_gross_paid: true,
            is_expense_paid: false,
            net_amount: 0,
            total_claim_amount: qa.amount,
            payment_method: '카드',
            platform: ref?.platform || '로지',
            memo: ref
              ? `[대납주유·분리] ${ref.date} ${ref.departure}→${ref.destination}`
              : '[대납주유·분리] 즉석 추가',
          });
        });

      if (separatePayloads.length > 0) {
        let { error } = await supabase.from('driving_records').insert(separatePayloads);
        if (
          error &&
          ['payment_method', 'platform', 'memo', 'column'].some((k) => error.message.includes(k))
        ) {
          const fb = separatePayloads.map((p: any) => {
            const c = { ...p };
            delete c.payment_method;
            delete c.platform;
            delete c.memo;
            return c;
          });
          const retry = await supabase.from('driving_records').insert(fb);
          error = retry.error;
        }
        if (error) {
          alert('대납 주유비 별도 청구 건 저장 실패: ' + error.message);
          return;
        }

        separatePayloads.forEach((p: any) => {
          addedRecords.push({
            id: p.id,
            userId: p.user_id,
            date: p.date,
            startTime: p.start_time,
            endTime: p.end_time,
            departure: p.departure,
            destination: p.destination,
            grossAmount: 0,
            feeRate: 0,
            fuelAmount: p.fuel_amount,
            extraExpenseAmount: p.extra_expense_amount,
            tipAmount: 0,
            isGrossPaid: true,
            isExpensePaid: false,
            netAmount: 0,
            totalClaimAmount: p.total_claim_amount,
            paymentMethod: p.payment_method || '카드',
            platform: p.platform,
            memo: p.memo,
          });
        });
      }

      // STEP 2-A: 기존 DB 운행 건에 '합산(MERGE)'을 선택한 대납 경비만 업데이트
      for (const [recId, adv] of mergeAdvanceByRecordId.entries()) {
        if (tempIdToRealId.has(recId)) continue;
        const orig = existingRecords.find((r) => r.id === recId);
        if (!orig) continue;
        const nextFuel = orig.fuelAmount + adv.fuel;
        const nextExtra = orig.extraExpenseAmount + adv.extra;
        const nextClaim = orig.grossAmount + nextFuel + nextExtra;

        const updatePayload: any = {
          fuel_amount: nextFuel,
          extra_expense_amount: nextExtra,
          total_claim_amount: nextClaim,
        };
        if (adv.isCardPayment) {
          updatePayload.payment_method = '카드';
        }

        let { error } = await supabase
          .from('driving_records')
          .update(updatePayload)
          .eq('id', recId);

        if (error && error.message.includes('payment_method')) {
          const { payment_method, ...fbPayload } = updatePayload;
          const retry = await supabase
            .from('driving_records')
            .update(fbPayload)
            .eq('id', recId);
          error = retry.error;
        }

        if (error) {
          alert(`기존 운행 건 대납 경비 합산 실패: ${error.message}`);
          return;
        }

        updatedRecordsMap.set(recId, {
          ...(updatedRecordsMap.get(recId) || { id: recId }),
          fuelAmount: nextFuel,
          extraExpenseAmount: nextExtra,
          totalClaimAmount: nextClaim,
        });
      }

      // STEP 2-B: 본인 경비·공제 DB 일괄 저장
      if (selectedSelfExpenses.length > 0) {
        const expPayloads = selectedSelfExpenses.map((e, idx) => {
          const cleanM = e.merchant.trim() || e.category;
          const taggedMemo =
            e.source === 'DEDUCTION' || cleanM.startsWith('[')
              ? cleanM
              : `[${e.evidenceType}] ${cleanM}`;
          return {
            id: `exp_uni_${baseTs}_${idx}`,
            user_id: userId,
            date: e.date,
            category: e.category,
            amount: toNumber(e.amount),
            memo: taggedMemo,
            platform: e.platform === '은행' ? '공통' : e.platform || '공통',
          };
        });

        let { error } = await supabase.from('expenses').insert(expPayloads);
        if (error && error.message.includes('platform')) {
          const fb = expPayloads.map(({ platform, ...rest }) => rest);
          const retry = await supabase.from('expenses').insert(fb);
          error = retry.error;
        }
        if (error) {
          alert('2단계 경비 저장 실패: ' + error.message);
          return;
        }

        expPayloads.forEach((p) => {
          addedExpenses.push({
            id: p.id,
            date: p.date,
            category: p.category,
            amount: p.amount,
            memo: p.memo,
            platform: p.platform,
          });
        });
      }

      // STEP 3: 입금 매칭 결과 DB 완납 업데이트 (신규 일지 + 분리된 대납 행 + 기존 DB 모두 지원)
      const settleByRealId = new Map<
        string,
        { isGrossPaid?: boolean; isExpensePaid?: boolean; paidAt: string }
      >();

      selectedDeposits.forEach((dep) => {
        dep.targets.forEach((t) => {
          const realId = tempIdToRealId.get(t.recordId) || t.recordId;
          const prev = settleByRealId.get(realId) || { paidAt: dep.date };
          if (t.kind === 'BOTH' || t.kind === 'GROSS') prev.isGrossPaid = true;
          if (t.kind === 'BOTH' || t.kind === 'EXPENSE') prev.isExpensePaid = true;
          prev.paidAt = dep.date;
          settleByRealId.set(realId, prev);
        });
      });

      let settledCount = 0;
      for (const [realId, patch] of settleByRealId.entries()) {
        const dbPayload: any = { paid_at: patch.paidAt };
        if (patch.isGrossPaid) dbPayload.is_gross_paid = true;
        if (patch.isExpensePaid) dbPayload.is_expense_paid = true;

        let { error } = await supabase
          .from('driving_records')
          .update(dbPayload)
          .eq('id', realId);
        if (error && (error.message.includes('paid_at') || error.message.includes('column'))) {
          const { paid_at, ...fb } = dbPayload;
          const retry = await supabase.from('driving_records').update(fb).eq('id', realId);
          error = retry.error;
        }
        if (!error) {
          settledCount++;
          const addedIdx = addedRecords.findIndex((r) => r.id === realId);
          if (addedIdx !== -1) {
            addedRecords[addedIdx] = {
              ...addedRecords[addedIdx],
              isGrossPaid: patch.isGrossPaid ? true : addedRecords[addedIdx].isGrossPaid,
              isExpensePaid: patch.isExpensePaid ? true : addedRecords[addedIdx].isExpensePaid,
              paidAt: patch.paidAt,
            };
          } else {
            updatedRecordsMap.set(realId, {
              ...(updatedRecordsMap.get(realId) || { id: realId }),
              ...(patch.isGrossPaid ? { isGrossPaid: true } : {}),
              ...(patch.isExpensePaid ? { isExpensePaid: true } : {}),
              paidAt: patch.paidAt,
            });
          }
        }
      }

      onUniversalSaved({
        addedRecords,
        updatedRecords: Array.from(updatedRecordsMap.values()),
        addedExpenses,
      });

      setModalOpen(false);
      setDispatches([]);
      setExpenses([]);
      setQuickAdvances([]);
      setDeposits([]);
      setSkipped([]);

      alert(
        `통합 장부 반영 완료!\n• 운행 일지 등록: ${selectedDispatches.length}건\n• 별도 대납 청구 등록: ${separatePayloads.length}건\n• 본인 경비·공제 등록: ${addedExpenses.length}건\n• 입금 완료 처리: ${settledCount}건`
      );
    } catch (err: any) {
      alert('통합 저장 중 오류: ' + (err?.message || '알 수 없는 오류'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,.xlsx,.xls,.csv"
        multiple
        onChange={handleFilesSelected}
        className="hidden"
      />

      <button
        type="button"
        disabled={loading}
        onClick={() => fileInputRef.current?.click()}
        className="w-full py-3 px-4 rounded-2xl bg-gradient-to-r from-[#8B5CF6]/25 via-[#38BDF8]/20 to-[#EC4899]/25 hover:from-[#8B5CF6]/35 hover:via-[#38BDF8]/30 hover:to-[#EC4899]/35 border border-[#8B5CF6]/50 text-white text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 cursor-pointer transition-all shadow-[0_0_18px_rgba(139,92,246,0.2)]"
      >
        <Sparkles className="w-4 h-4 text-[#38BDF8] shrink-0"/>
        {loading
          ? progressText || 'AI가 스샷·영수증 통합 분석 중...'
          : '📸 만능 통합 업로드 (스샷 · 영수증 · 마일리지 · 엑셀/CSV 한 번에)'}
      </button>

      {modalOpen && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center p-2.5 sm:p-4 bg-black/85 backdrop-blur-sm"
          onClick={() => !saving && setModalOpen(false)}
        >
          <div
            className="w-full max-w-5xl glass-card rounded-2xl p-4 sm:p-6 shadow-2xl relative max-h-[92vh] flex flex-col border border-[#8B5CF6]/50"
            onClick={(e) => e.stopPropagation()}
          >
            {/* 모달 헤더 */}
            <div className="flex items-start justify-between gap-2 mb-3">
              <div>
                <h3 className="text-sm sm:text-base font-extrabold text-white flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#38BDF8]"/>
                  만능 통합 정리 (1. 일지 → 2. 경비 → 3. 입금 매칭)
                </h3>
                <p className="text-[11px] text-slate-300 mt-1">
                  올리신 스샷·엑셀을 자동 분류했습니다. 확인 후 아래 버튼 한 번으로 순서대로 장부에 반영합니다.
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

            {/* 4개 단계 탭 */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 mb-3">
              <button
                type="button"
                onClick={() => handleSwitchTab('dispatches')}
                className={`py-2 px-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 border transition-all cursor-pointer ${
                  activeTab === 'dispatches'
                    ? 'bg-[#8B5CF6]/25 border-[#8B5CF6] text-white'
                    : 'bg-[#0B1120] border-white/10 text-slate-400 hover:text-white'
                }`}
              >
                <Car className="w-3.5 h-3.5 text-[#C4B5FD]"/>
                1. 일지 ({selectedDispatches.length}/{dispatches.length})
              </button>
              <button
                type="button"
                onClick={() => handleSwitchTab('expenses')}
                className={`py-2 px-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 border transition-all cursor-pointer ${
                  activeTab === 'expenses'
                    ? 'bg-[#EC4899]/25 border-[#EC4899] text-[#F472B6]'
                    : 'bg-[#0B1120] border-white/10 text-slate-400 hover:text-white'
                }`}
              >
                <Receipt className="w-3.5 h-3.5"/>
                2. 경비 ({selectedSelfExpenses.length + selectedAdvanceMergeExpenses.length + selectedAdvanceSeparateExpenses.length}/{displayedExpenses.length})
              </button>
              <button
                type="button"
                onClick={() => handleSwitchTab('deposits')}
                className={`py-2 px-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 border transition-all cursor-pointer ${
                  activeTab === 'deposits'
                    ? 'bg-[#38BDF8]/25 border-[#38BDF8] text-[#38BDF8]'
                    : 'bg-[#0B1120] border-white/10 text-slate-400 hover:text-white'
                }`}
              >
                <ArrowDownCircle className="w-3.5 h-3.5"/>
                3. 입금매칭 ({selectedDeposits.length}/{deposits.length})
              </button>
              <button
                type="button"
                onClick={() => handleSwitchTab('skipped')}
                className={`py-2 px-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 border transition-all cursor-pointer ${
                  activeTab === 'skipped'
                    ? 'bg-white/15 border-white/40 text-white'
                    : 'bg-[#0B1120] border-white/10 text-slate-400 hover:text-white'
                }`}
              >
                <Ban className="w-3.5 h-3.5"/>
                자동 제외 ({skipped.length})
              </button>
            </div>

            {/* ================= TAB 1: 운행 일지 ================= */}
            {activeTab === 'dispatches' && (
              <div className="overflow-y-auto pr-1 space-y-2.5 flex-1">
                {dispatches.length === 0 ? (
                  <div className="text-center py-10 text-slate-400 text-xs">
                    이번 업로드에서 인식된 운행 일지가 없습니다.
                  </div>
                ) : (
                  dispatches.map((item, idx) => (
                    <div
                      key={item.tempId}
                      className={`p-3.5 rounded-xl border space-y-2 ${
                        item.isDuplicate
                          ? 'bg-[#EC4899]/10 border-[#EC4899]/40'
                          : item.uncertainFields.length > 0
                          ? 'bg-amber-500/10 border-amber-400/50'
                          : item.selected
                          ? 'bg-[#0B1120] border-[#8B5CF6]/40'
                          : 'bg-[#0B1120]/60 border-white/10 opacity-60'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="checkbox"
                            checked={item.selected}
                            onChange={(e) => updateDispatch(item.tempId, { selected: e.target.checked })}
                            className="w-4 h-4 rounded text-[#8B5CF6] cursor-pointer"
                          />
                          <span className="text-xs font-extrabold text-white">#{idx + 1}</span>
                          {item.isDuplicate && (
                            <span className="px-2 py-0.5 rounded bg-[#EC4899] text-white text-[10px] font-extrabold flex items-center gap-1">
                              <AlertTriangle className="w-3 h-3"/> {item.duplicateReason}
                            </span>
                          )}
                          <label className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[10px] font-bold cursor-pointer">
                            <input
                              type="checkbox"
                              checked={item.isCashPaid}
                              onChange={(e) =>
                                updateDispatch(item.tempId, { isCashPaid: e.target.checked })
                              }
                              className="w-3 h-3 rounded text-emerald-400 cursor-pointer"
                            />
                            💵 현금 즉시완납
                          </label>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setDispatches((prev) => prev.filter((d) => d.tempId !== item.tempId))
                          }
                          className="text-slate-400 hover:text-[#EC4899] p-1 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4"/>
                        </button>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-12 gap-2">
                        <div className="sm:col-span-2">
                          <select
                            value={item.platform}
                            onChange={(e) => updateDispatch(item.tempId, { platform: e.target.value })}
                            className="w-full px-2 py-1.5 rounded-lg text-xs"
                          >
                            {PLATFORMS.map((p) => (
                              <option key={p} value={p}>
                                {p}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="sm:col-span-3">
                          <input
                            type="date"
                            value={item.date}
                            onChange={(e) => updateDispatch(item.tempId, { date: e.target.value })}
                            className="w-full px-2 py-1.5 rounded-lg text-xs"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <input
                            type="text"
                            value={item.departure}
                            onChange={(e) => updateDispatch(item.tempId, { departure: e.target.value })}
                            placeholder="출발지"
                            className="w-full px-2 py-1.5 rounded-lg text-xs"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <input
                            type="text"
                            value={item.destination}
                            onChange={(e) =>
                              updateDispatch(item.tempId, { destination: e.target.value })
                            }
                            placeholder="도착지"
                            className="w-full px-2 py-1.5 rounded-lg text-xs"
                          />
                        </div>
                        <div className="sm:col-span-3">
                          <input
                            type="text"
                            value={item.grossAmount}
                            onChange={(e) =>
                              updateDispatch(item.tempId, {
                                grossAmount: formatComma(e.target.value),
                              })
                            }
                            placeholder="탁송료"
                            className="w-full px-2 py-1.5 rounded-lg text-xs text-right"
                          />
                        </div>
                      </div>
                      <input
                        type="text"
                        value={item.memo}
                        onChange={(e) => updateDispatch(item.tempId, { memo: e.target.value })}
                        placeholder="메모 (상황실·조건·차량번호 등)"
                        className="w-full px-2.5 py-1.5 rounded-lg text-xs"
                      />
                    </div>
                  ))
                )}
              </div>
            )}

            {/* ================= TAB 2: 경비 · 공제 ================= */}
            {activeTab === 'expenses' && (
              <>
                {displayedExpenses.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0B1120] border border-[#EC4899]/35 rounded-xl px-3.5 py-2 mb-2.5 text-xs">
                    <label className="flex items-center gap-2 font-extrabold text-white cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={allExpensesSelected}
                        onChange={(e) => handleToggleAllExpenses(e.target.checked)}
                        className="w-4 h-4 rounded text-[#EC4899] cursor-pointer"
                      />
                      <span>
                        모두 선택 ({selectedExpenseCount}/{displayedExpenses.length})
                      </span>
                    </label>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <select
                        value={bulkCategory}
                        onChange={(e) => setBulkCategory(e.target.value)}
                        className="px-2 py-1 rounded-lg text-[11px] font-bold"
                        title="선택된 항목에 일괄 적용할 경비 종류"
                      >
                        {TAX_CATEGORIES.map((c) => (
                          <option key={c.value} value={c.value}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={handleBulkApplyExpenseCategory}
                        className="px-2.5 py-1 rounded-lg bg-[#EC4899] hover:bg-[#DB2777] text-white text-[11px] font-extrabold cursor-pointer transition-all"
                      >
                        종류 일괄변경
                      </button>

                      {expenses.some((e) => e.source === 'RECEIPT') && (
                        <div className="flex items-center gap-1 pl-1 border-l border-white/15">
                          <button
                            type="button"
                            onClick={() => handleBulkApplyExpenseCostType('SELF')}
                            className="px-2 py-1 rounded-lg bg-[#38BDF8]/20 hover:bg-[#38BDF8]/30 text-[#38BDF8] text-[11px] font-bold cursor-pointer"
                          >
                            일괄 내경비
                          </button>
                          <button
                            type="button"
                            onClick={() => handleBulkApplyExpenseCostType('ADVANCE')}
                            className="px-2 py-1 rounded-lg bg-[#8B5CF6]/25 hover:bg-[#8B5CF6]/35 text-[#C4B5FD] text-[11px] font-bold cursor-pointer"
                          >
                            일괄 대납청구
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {expenses.some((e) => e.source === 'DEDUCTION') && (
                  <div className="flex items-center justify-between bg-[#0B1120] border border-white/10 rounded-xl px-3.5 py-2 mb-2.5 text-xs">
                    <span className="text-slate-300">마일리지 공제(산재·고용·원천징수) 표시:</span>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => setGroupDeductions(true)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer flex items-center gap-1 ${
                          groupDeductions ? 'bg-[#8B5CF6] text-white' : 'bg-white/10 text-slate-300'
                        }`}
                      >
                        <Layers className="w-3 h-3"/> 월별 합산
                      </button>
                      <button
                        type="button"
                        onClick={() => setGroupDeductions(false)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                          !groupDeductions ? 'bg-[#8B5CF6] text-white' : 'bg-white/10 text-slate-300'
                        }`}
                      >
                        건별 전체
                      </button>
                    </div>
                  </div>
                )}

                <div className="overflow-y-auto pr-1 space-y-2.5 flex-1">
                  {displayedExpenses.length === 0 ? (
                    <div className="text-center py-10 text-slate-400 text-xs">
                      이번 업로드에서 인식된 경비·공제 내역이 없습니다.
                    </div>
                  ) : (
                    displayedExpenses.map((item) => (
                      <div
                        key={item.tempId}
                        className={`p-3 rounded-xl border space-y-2 ${
                          item.isDuplicate
                            ? 'bg-[#EC4899]/10 border-[#EC4899]/40'
                            : item.selected
                            ? 'bg-[#0B1120] border-[#EC4899]/35'
                            : 'bg-[#0B1120]/60 border-white/10 opacity-60'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="checkbox"
                              checked={item.selected}
                              onChange={(e) =>
                                updateExpense(item.tempId, { selected: e.target.checked })
                              }
                              className="w-4 h-4 rounded text-[#EC4899] cursor-pointer"
                            />
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                item.source === 'DEDUCTION'
                                  ? 'bg-[#8B5CF6]/20 text-[#C4B5FD]'
                                  : 'bg-[#EC4899]/20 text-[#F472B6]'
                              }`}
                            >
                              {item.source === 'DEDUCTION' ? '마일리지 공제' : '영수증/카드'}
                            </span>
                            {item.source === 'RECEIPT' && (
                              <div className="flex rounded-lg overflow-hidden border border-white/15">
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateExpense(item.tempId, {
                                      costType: 'SELF',
                                      linkedRecordId: '',
                                    })
                                  }
                                  className={`px-2 py-0.5 text-[10px] font-bold cursor-pointer ${
                                    item.costType === 'SELF'
                                      ? 'bg-[#38BDF8] text-[#0B1120]'
                                      : 'bg-[#0B1120] text-slate-400'
                                  }`}
                                >
                                  내 경비
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateExpense(item.tempId, {
                                      costType: 'ADVANCE',
                                      advanceMode: 'SEPARATE',
                                    })
                                  }
                                  className={`px-2 py-0.5 text-[10px] font-bold cursor-pointer ${
                                    item.costType === 'ADVANCE'
                                      ? 'bg-[#EC4899] text-white'
                                      : 'bg-[#0B1120] text-slate-400'
                                  }`}
                                >
                                  대납 청구
                                </button>
                              </div>
                            )}
                            {item.taxHint && (
                              <span className="text-[10px] text-slate-300 flex items-center gap-1">
                                <Info className="w-3 h-3 text-[#38BDF8]"/> {item.taxHint}
                              </span>
                            )}
                          </div>
                          {!item.tempId.startsWith('grp_') && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpenses((prev) => prev.filter((e) => e.tempId !== item.tempId))
                              }
                              className="text-slate-400 hover:text-[#EC4899] p-1 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4"/>
                            </button>
                          )}
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-12 gap-2">
                          <div className="sm:col-span-3">
                            <input
                              type="date"
                              value={item.date}
                              disabled={item.tempId.startsWith('grp_')}
                              onChange={(e) => updateExpense(item.tempId, { date: e.target.value })}
                              className="w-full px-2 py-1.5 rounded-lg text-xs"
                            />
                          </div>
                          <div className="sm:col-span-4">
                            <select
                              value={item.category}
                              onChange={(e) =>
                                updateExpense(item.tempId, { category: e.target.value })
                              }
                              className="w-full px-2 py-1.5 rounded-lg text-xs"
                            >
                              {TAX_CATEGORIES.map((c) => (
                                <option key={c.value} value={c.value}>
                                  {c.label}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="sm:col-span-2">
                            <input
                              type="text"
                              value={item.amount}
                              disabled={item.tempId.startsWith('grp_')}
                              onChange={(e) =>
                                updateExpense(item.tempId, { amount: formatComma(e.target.value) })
                              }
                              className="w-full px-2 py-1.5 rounded-lg text-xs text-right"
                            />
                          </div>
                          <div className="sm:col-span-3">
                            <input
                              type="text"
                              value={item.merchant}
                              disabled={item.tempId.startsWith('grp_')}
                              onChange={(e) =>
                                updateExpense(item.tempId, { merchant: e.target.value })
                              }
                              placeholder="상호/내용"
                              className="w-full px-2 py-1.5 rounded-lg text-xs"
                            />
                          </div>
                        </div>

                        {item.costType === 'ADVANCE' && (
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-1">
                            <div className="sm:col-span-3">
                              <select
                                value={item.advanceMode}
                                onChange={(e) =>
                                  updateExpense(item.tempId, {
                                    advanceMode: e.target.value as 'SEPARATE' | 'MERGE',
                                  })
                                }
                                className="w-full px-2 py-1.5 rounded-lg text-xs font-bold"
                              >
                                <option value="SEPARATE">📌 별도 청구로 분리 저장</option>
                                <option value="MERGE">➕ 기존 운행에 금액 합산</option>
                              </select>
                            </div>
                            <div className="sm:col-span-2">
                              <select
                                value={item.advanceKind}
                                onChange={(e) =>
                                  updateExpense(item.tempId, {
                                    advanceKind: e.target.value as 'FUEL' | 'EXTRA',
                                  })
                                }
                                className="w-full px-2 py-1.5 rounded-lg text-xs"
                              >
                                <option value="FUEL">대납 주유비</option>
                                <option value="EXTRA">대납 톨비/부대비</option>
                              </select>
                            </div>
                            <div className="sm:col-span-7">
                              <select
                                value={item.linkedRecordId}
                                onChange={(e) =>
                                  updateExpense(item.tempId, { linkedRecordId: e.target.value })
                                }
                                className="w-full px-2 py-1.5 rounded-lg text-xs"
                              >
                                <option value="">
                                  {item.advanceMode === 'SEPARATE'
                                    ? '-- 참고할 운행 구간 선택 (선택 안 해도 별도 청구 건으로 저장됨) --'
                                    : '-- 금액을 합산할 기존 운행 건 선택 --'}
                                </option>
                                {baseSelectableRecords.slice(0, 80).map((r) => (
                                  <option key={r.id} value={r.id}>
                                    {r.isNew ? '🆕 ' : ''}[{r.date}] {r.departure}→{r.destination} (운임{' '}
                                    {r.grossAmount.toLocaleString()}원)
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </>
            )}

            {/* ================= TAB 3: 고도화 입금 매칭 ================= */}
            {activeTab === 'deposits' && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0B1120] border border-[#38BDF8]/35 rounded-xl px-3.5 py-2 mb-2 text-xs">
                  <div className="flex flex-wrap items-center gap-3">
                    {matchedDepositsList.length > 0 && (
                      <label className="flex items-center gap-2 font-extrabold text-white cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={allMatchedDepositsSelected}
                          onChange={(e) => handleToggleAllMatchedDeposits(e.target.checked)}
                          className="w-4 h-4 rounded text-[#38BDF8] cursor-pointer"
                        />
                        <span>
                          매칭건 모두 선택 ({selectedDeposits.length}/{matchedDepositsList.length})
                        </span>
                      </label>
                    )}
                    <span className="text-slate-300">
                      미수금 티켓 <strong className="text-white">{unpaidTicketOptions.length}개</strong> 대상
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {selectedDeposits.length > 0 && (
                      <button
                        type="button"
                        onClick={handleClearSelectedDepositTargets}
                        className="px-2.5 py-1 rounded-lg bg-[#EC4899]/20 hover:bg-[#EC4899]/30 text-[#F472B6] font-bold cursor-pointer"
                      >
                        선택 매칭 일괄해제
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleRecomputeMatches}
                      className="px-2.5 py-1 rounded-lg bg-[#38BDF8]/20 hover:bg-[#38BDF8]/30 text-[#38BDF8] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3"/> 매칭 다시 계산
                    </button>
                  </div>
                </div>

                {/* 주유비·대납비 즉석 추가 및 자동 매칭 바 */}
                <div className="bg-[#0B1120] border border-amber-400/35 rounded-xl p-2.5 mb-2.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="font-extrabold text-amber-300 flex items-center gap-1.5">
                      <Fuel className="w-3.5 h-3.5"/>
                      주유·대납비 즉석 등록 & 자동 매칭
                    </span>
                    <label className="flex items-center gap-1.5 text-slate-200 font-bold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={quickSeparateRow}
                        onChange={(e) => setQuickSeparateRow(e.target.checked)}
                        className="w-3.5 h-3.5 rounded text-amber-400 cursor-pointer"
                      />
                      기존 운임과 합치지 않고 별도 청구 건으로 분리 저장
                    </label>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-1.5">
                    <div className="sm:col-span-6">
                      <select
                        value={quickRecordId}
                        onChange={(e) => setQuickRecordId(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg text-xs"
                      >
                        <option value="">
                          {quickSeparateRow
                            ? '-- 참고할 운행 구간 선택 (선택 안 해도 분리 저장) --'
                            : '-- 금액을 합산할 운행 건 선택 --'}
                        </option>
                        {baseSelectableRecords.slice(0, 80).map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.isNew ? '🆕 ' : ''}[{r.date}] {r.departure}→{r.destination} (운임{' '}
                            {r.grossAmount.toLocaleString()}원)
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <select
                        value={quickKind}
                        onChange={(e) => setQuickKind(e.target.value as 'FUEL' | 'EXTRA')}
                        className="w-full px-2 py-1.5 rounded-lg text-xs"
                      >
                        <option value="FUEL">대납 주유비</option>
                        <option value="EXTRA">대납 톨비/기타</option>
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <input
                        type="text"
                        value={quickAmount}
                        onChange={(e) => setQuickAmount(formatComma(e.target.value))}
                        placeholder="금액(원)"
                        className="w-full px-2.5 py-1.5 rounded-lg text-xs text-right"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <button
                        type="button"
                        onClick={handleAddQuickAdvance}
                        className="w-full py-1.5 px-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0B1120] text-xs font-extrabold cursor-pointer transition-all"
                      >
                        + 추가·매칭
                      </button>
                    </div>
                  </div>

                  {quickAdvances.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {quickAdvances.map((qa) => {
                        const rec = baseSelectableRecords.find((r) => r.id === qa.recordId);
                        return (
                          <span
                            key={qa.id}
                            className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-amber-500/20 border border-amber-400/40 text-amber-200 text-[11px] font-bold"
                          >
                            ⛽ {qa.separateRow ? '[별도분리]' : '[합산]'}{' '}
                            {rec ? `[${rec.date}] ${rec.departure}→${rec.destination}` : '단독'} ·{' '}
                            {qa.kind === 'FUEL' ? '주유' : '대납'} {qa.amount.toLocaleString()}원
                            <button
                              type="button"
                              onClick={() => handleRemoveQuickAdvance(qa.id)}
                              className="hover:text-white cursor-pointer"
                            >
                              <X className="w-3 h-3"/>
                            </button>
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="overflow-y-auto pr-1 space-y-2.5 flex-1">
                  {deposits.length === 0 ? (
                    <div className="text-center py-10 text-slate-400 text-xs">
                      이번 업로드에서 인식된 입금 내역이 없습니다.
                    </div>
                  ) : (
                    deposits.map((dep) => {
                      const matched = dep.targets.length > 0;
                      const sumExpected = dep.targets.reduce((s, t) => s + t.expectedAmount, 0);
                      const diff = matched ? dep.amount - sumExpected : 0;

                      return (
                        <div
                          key={dep.tempId}
                          className={`p-3.5 rounded-xl border space-y-2.5 ${
                            dep.selected && matched
                              ? 'bg-[#0B1120] border-[#38BDF8]/50'
                              : !matched
                              ? 'bg-amber-500/10 border-amber-400/40'
                              : 'bg-[#0B1120]/60 border-white/10 opacity-70'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                type="checkbox"
                                checked={dep.selected}
                                disabled={!matched}
                                onChange={(e) =>
                                  setDeposits((prev) =>
                                    prev.map((d) =>
                                      d.tempId === dep.tempId
                                        ? { ...d, selected: e.target.checked }
                                        : d
                                    )
                                  )
                                }
                                className="w-4 h-4 rounded text-[#38BDF8] cursor-pointer disabled:opacity-40"
                              />
                              <span className="px-2 py-0.5 rounded bg-white/10 text-slate-200 text-[10px] font-bold">
                                {dep.platform}
                              </span>
                              <span className="text-xs font-bold text-slate-200">{dep.date}</span>
                              {dep.senderName && (
                                <span className="px-2 py-0.5 rounded bg-[#8B5CF6]/20 text-[#C4B5FD] text-[10px] font-bold">
                                  입금자: {dep.senderName}
                                </span>
                              )}
                              <span className="text-xs text-slate-300">{dep.description}</span>
                            </div>

                            <div className="flex items-center gap-2">
                              <span className="text-sm font-extrabold text-[#38BDF8]">
                                +{dep.amount.toLocaleString()}원
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-bold flex items-center gap-1 ${
                                  dep.matchType === 'BUNDLE'
                                    ? 'bg-[#8B5CF6]/25 text-[#C4B5FD] border border-[#8B5CF6]/50'
                                    : matched
                                    ? 'bg-[#38BDF8]/20 text-[#38BDF8] border border-[#38BDF8]/40'
                                    : 'bg-amber-500/20 text-amber-300 border border-amber-400/40'
                                }`}
                              >
                                <Link2 className="w-3 h-3"/> {dep.matchBadge}
                              </span>
                            </div>
                          </div>

                          {dep.targets.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                              {dep.targets.map((t, idx) => (
                                <span
                                  key={`${t.recordId}_${t.kind}_${idx}`}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#38BDF8]/15 border border-[#38BDF8]/35 text-[11px] text-white font-semibold"
                                >
                                  {t.label}
                                  <button
                                    type="button"
                                    onClick={() => removeTargetFromDeposit(dep.tempId, idx)}
                                    className="text-slate-300 hover:text-[#EC4899] cursor-pointer"
                                    title="매칭 해제"
                                  >
                                    <X className="w-3.5 h-3.5"/>
                                  </button>
                                </span>
                              ))}
                              {Math.abs(diff) > 0 && (
                                <span className="inline-flex items-center px-2 py-1 rounded-lg bg-amber-500/15 text-amber-300 text-[10px] font-bold">
                                  차액 {diff > 0 ? `+${diff.toLocaleString()}` : diff.toLocaleString()}원
                                </span>
                              )}
                            </div>
                          )}

                          <select
                            value=""
                            onChange={(e) => addManualTargetToDeposit(dep.tempId, e.target.value)}
                            className="w-full px-2.5 py-1.5 rounded-lg text-xs"
                          >
                            <option value="">
                              + 매칭할 미수금 티켓 추가 / 연결하기 (운임·대납 개별 또는 여러 건 묶음 가능)
                            </option>
                            {unpaidTicketOptions.map((opt) => (
                              <option key={opt.ticketKey} value={opt.ticketKey}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      );
                    })
                  )}
                </div>
              </>
            )}

            {/* ================= TAB 4: 자동 제외 ================= */}
            {activeTab === 'skipped' && (
              <div className="overflow-y-auto pr-1 space-y-1.5 flex-1">
                {skipped.length === 0 ? (
                  <div className="text-center py-10 text-slate-400 text-xs">
                    자동 제외된 항목이 없습니다.
                  </div>
                ) : (
                  skipped.map((s) => (
                    <div
                      key={s.tempId}
                      className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-[#0B1120]/70 border border-white/10 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-slate-400">{s.date}</span>
                        <span className="text-slate-200 font-bold">{s.description}</span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-slate-400 text-[11px]">{s.reason}</span>
                        <span className="text-slate-300 font-bold">
                          {s.amount.toLocaleString()}원
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* 하단 통합 실행 바 */}
            <div className="mt-4 pt-3 border-t border-white/10 flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => fileInputRef.current?.click()}
                className="px-3.5 py-2.5 bg-white/10 hover:bg-white/20 text-slate-200 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <PlusCircle className="w-4 h-4"/> 스샷 다시 올리기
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
                disabled={saving || totalActions === 0}
                onClick={handleSaveAllSequentially}
                className="flex-1 py-2.5 hp-primary-btn rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <CheckCircle2 className="w-4 h-4"/>
                {saving
                  ? '일지 → 경비 → 입금매칭 순서대로 저장 중...'
                  : `한 번에 저장 (일지 ${selectedDispatches.length} · 경비/대납 ${
                      selectedSelfExpenses.length +
                      selectedAdvanceMergeExpenses.length +
                      selectedAdvanceSeparateExpenses.length +
                      quickAdvances.length
                    } · 입금 ${selectedDeposits.length})`}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
