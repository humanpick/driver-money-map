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
  paymentMethod?: '현금' | '카드';
  memo?: string;
  paidAt?: string;
}

interface DraftDispatch {
  tempId: string;
  selected: boolean;
  isDuplicate: boolean;
  duplicateReason?: string;
  isCashWarning?: boolean;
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
  advanceKind: 'FUEL' | 'EXTRA';
  count: number;
  uncertainFields: string[];
}

interface QuickAdvanceEntry {
  id: string;
  date: string;
  merchant: string;
  kind: 'FUEL' | 'EXTRA';
  amount: number;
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
  strictPlatform?: boolean;
  date: string;
  amount: number;
  description: string;
  senderName: string;
  kind: 'DEPOSIT_SETTLEMENT' | 'DEPOSIT_OTHER';
  targets: MatchTarget[];
  matchBadge: string;
  matchType: 'MANUAL' | 'UNMATCHED';
}

interface SkippedRow {
  tempId: string;
  date: string;
  amount: number;
  description: string;
  reason: string;
}

interface OpenmileCashAlert {
  id: string;
  date: string;
  plate: string;
  feeDeducted: number;
  estimatedGross: number;
  matchedRecordId?: string;
  matchedRecordSummary?: string;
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

const CANCELLED_DISPATCH_PATTERN =
  /^취소\b|\b취소\b|오더\s*취소|배차\s*취소|운행\s*취소|예약\s*취소|접수\s*취소|승인\s*취소|환불/i;

const OPENMILE_SIGNATURE_PATTERN =
  /(운행완료|기사배정|산재보험차감|고용보험차감|원천징수\s*차감)\s*-\s*\d{2,3}[가-힣]\d{4}|포인트출금|총\s*운행\s*수|총\s*운행\s*요금/;

const LOGI_SIGNATURE_PATTERN =
  /잔액이동\/콜마너|전일오더정산|마일\s*선입금충전\s*오더|자동스케줄-보험료|오더번호\s*\d{6,}|일별수입.*월별수입.*입출금내역/;

const ICON_SIGNATURE_PATTERN =
  /완후\)탁\)|톨포\]|적요\)|출발지\/도착지\s*검색/;

const BANK_STATEMENT_SIGNATURE_PATTERN =
  /거래내역조회|입출금내역조회|계좌거래내역|잔액\s*[0-9,]+원?|기업은행|국민은행|신한은행|우리은행|하나은행|농협|새마을금고|카카오뱅크|토스뱅크/;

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

const getDiffDaysAbs = (dateA: string, dateB: string): number => {
  if (!dateA || !dateB) return 9999;
  const msA = new Date(`${dateA}T00:00:00`).getTime();
  const msB = new Date(`${dateB}T00:00:00`).getTime();
  if (!Number.isFinite(msA) || !Number.isFinite(msB)) return 9999;
  return Math.abs(Math.round((msA - msB) / 86400000));
};

const extractPlateNumber = (text: string): string | null => {
  const m = (text || '').match(/\d{2,3}[가-힣]\d{4}/);
  return m ? m[0] : null;
};

const normalizePlatformName = (p: string): string => {
  const s = (p || '').replace(/\s+/g, '').toLowerCase();
  if (s === '은행' || s.includes('bank') || s.includes('계좌')) return '은행';
  if (s.includes('오픈마일') || s.includes('openmile')) return '오픈마일';
  if (s.includes('아이콘') || s.includes('icon')) return '아이콘';
  if (s.includes('로지') || s.includes('logi')) return '로지';
  if (s.includes('카카오')) return '카카오T';
  if (s.includes('티맵') || s.includes('tmap')) return '티맵';
  return p || '미지정';
};

const detectPlatformFromFileName = (fileName: string): string | null => {
  const cleaned = (fileName || '')
    .toLowerCase()
    .replace(/^kakaotalk[_-]?/g, '')
    .replace(/카카오톡/g, '');
  if (cleaned.includes('로지') || cleaned.includes('logi')) return '로지';
  if (cleaned.includes('아이콘') || cleaned.includes('icon')) return '아이콘';
  if (cleaned.includes('오픈마일') || cleaned.includes('openmile')) return '오픈마일';
  if (cleaned.includes('카카오t') || cleaned.includes('카카오') || cleaned.includes('kakaot')) return '카카오T';
  if (cleaned.includes('티맵') || cleaned.includes('tmap')) return '티맵';
  return null;
};

const detectPlatformByImageColor = (
  img: HTMLImageElement
): { platform: string | null; isLightBackground: boolean } => {
  try {
    const sampleW = 180;
    const scale = Math.min(1, sampleW / img.width);
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { platform: null, isLightBackground: false };
    ctx.drawImage(img, 0, 0, w, h);

    const data = ctx.getImageData(0, 0, w, h).data;
    const totalPixels = w * h;
    let lightPixels = 0;
    let darkPixels = 0;
    let limeGreenScore = 0;
    let mustardAmberScore = 0;
    let openmileBlueScore = 0;

    const topLimitY = Math.floor(h * 0.35);

    for (let y = 0; y < h; y++) {
      const weight = y <= topLimitY ? 2.5 : 1.0;
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const brightness = (r + g + b) / 3;

        if (brightness >= 210) lightPixels++;
        if (brightness <= 65) darkPixels++;

        if (g >= 180 && r >= 110 && r <= 205 && b <= 115 && g - r >= 25 && g - b >= 95) {
          limeGreenScore += weight;
        }
        if (r >= 205 && g >= 135 && g <= 210 && b <= 80 && r - g >= 30 && g - b >= 85) {
          mustardAmberScore += weight;
        }
        if (b >= 155 && r <= 75 && g >= 65 && g <= 170 && b - r >= 105 && b - g >= 30) {
          openmileBlueScore += weight;
        }
      }
    }

    const isLightBackground = lightPixels / totalPixels >= 0.55 && darkPixels / totalPixels < 0.25;
    const minThreshold = totalPixels * 0.012;

    if (limeGreenScore >= minThreshold && limeGreenScore >= mustardAmberScore) {
      if (!isLightBackground || limeGreenScore > openmileBlueScore * 1.5) {
        return { platform: '로지', isLightBackground };
      }
    }
    if (mustardAmberScore >= minThreshold && mustardAmberScore > limeGreenScore) {
      return { platform: '아이콘', isLightBackground };
    }
    if (!isLightBackground && openmileBlueScore >= minThreshold * 1.4) {
      return { platform: '오픈마일', isLightBackground };
    }

    return { platform: null, isLightBackground };
  } catch {
    return { platform: null, isLightBackground: false };
  }
};

const formatComma = (val: string | number) => {
  if (val === '' || val === null || val === undefined) return '';
  const numStr = String(val).replace(/[^0-9]/g, '');
  if (!numStr) return '';
  return Number(numStr).toLocaleString('ko-KR');
};

const parseStrictAmount = (
  val: string | number,
  options?: { allowShorthandTenThousand?: boolean; hasPlusSign?: boolean }
): number => {
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return 0;
    const abs = Math.round(Math.abs(val));
    if (
      options?.allowShorthandTenThousand &&
      !options?.hasPlusSign &&
      abs > 0 &&
      abs < 1000
    ) {
      return abs * 10000;
    }
    return abs;
  }
  if (!val) return 0;
  const rawStr = String(val).trim();
  const hadPlus = options?.hasPlusSign ?? rawStr.includes('+');
  const hadCommaOrWon = rawStr.includes(',') || rawStr.includes('원');
  const numStr = rawStr.replace(/[^0-9]/g, '');
  if (!numStr) return 0;
  const parsed = Number(numStr) || 0;

  if (
    options?.allowShorthandTenThousand &&
    !hadPlus &&
    !hadCommaOrWon &&
    parsed > 0 &&
    parsed < 1000
  ) {
    return parsed * 10000;
  }
  return parsed;
};

const toNumber = (val: string | number): number =>
  parseStrictAmount(val, { allowShorthandTenThousand: false });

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
  if (s.includes('운행수수료') || s.includes('기사배정')) {
    return '운행 일지 20% 수수료에 이미 반영됨';
  }
  if (s === '출금' || s.includes('계좌출금') || s.includes('포인트출금')) {
    return '본인 계좌 포인트 출금(경비 아님)';
  }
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
    const explicitFilePlatform = detectPlatformFromFileName(file.name);
    const defaultPlatform = explicitFilePlatform || '로지';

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

      if (CANCELLED_DISPATCH_PATTERN.test(`${typeVal} ${desc}`)) {
        directSkipped.push({
          tempId: `xl_skip_${Date.now()}_${fIdx}_${rIdx}`,
          date: dateStr,
          amount: numAmt,
          description: desc,
          reason: '취소 오더/내역 자동 제외',
        });
        return;
      }

      const rowPlatform = explicitFilePlatform
        ? explicitFilePlatform
        : OPENMILE_SIGNATURE_PATTERN.test(desc)
        ? '오픈마일'
        : ICON_SIGNATURE_PATTERN.test(desc)
        ? '아이콘'
        : defaultPlatform;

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
          desc.includes('운행완료') ||
          desc.includes('정산') ||
          desc.includes('타사');

        directDeposits.push({
          tempId: `xl_dep_${Date.now()}_${fIdx}_${rIdx}`,
          selected: false,
          platform: rowPlatform,
          strictPlatform: Boolean(explicitFilePlatform),
          date: dateStr,
          amount: numAmt,
          description: desc,
          senderName: '',
          kind: isSettlement ? 'DEPOSIT_SETTLEMENT' : 'DEPOSIT_OTHER',
          targets: [],
          matchBadge: '수동 선택 대기',
          matchType: 'UNMATCHED',
        });
        return;
      }

      if (isWithdraw) {
        const compact = desc.replace(/\s+/g, '');
        if (
          compact.includes('운행수수료') ||
          compact.includes('기사배정') ||
          compact === '출금' ||
          compact.includes('계좌출금') ||
          compact.includes('포인트출금')
        ) {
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
          platform: rowPlatform,
          amount: formatComma(numAmt),
          merchant: desc,
          evidenceType: '계좌이체',
          taxHint: category === '세금/원천징수' ? '기납부세액(경비제외·환급용)' : '',
          costType: 'SELF',
          advanceKind: 'EXTRA',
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
): Promise<{
  slices: Array<{ base64: string; mimeType: string }>;
  detectedColorPlatform: string | null;
  isLightBackground: boolean;
}> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const colorInfo = detectPlatformByImageColor(img);
        const detectedColorPlatform = colorInfo.platform;
        const isLightBackground = colorInfo.isLightBackground;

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
          resolve({
            slices: [{ base64: dataUrl, mimeType: 'image/jpeg' }],
            detectedColorPlatform,
            isLightBackground,
          });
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
        resolve({ slices, detectedColorPlatform, isLightBackground });
      };
      img.onerror = () => reject(new Error('이미지 로드 실패'));
      img.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error('파일 읽기 실패'));
    reader.readAsDataURL(file);
  });
};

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
  const [openmileCashAlerts, setOpenmileCashAlerts] = useState<OpenmileCashAlert[]>([]);

  const [matchScopeMode, setMatchScopeMode] = useState<'PLATFORM_7D' | 'ALL_7D' | 'ALL_TIME'>(
    'PLATFORM_7D'
  );

  const [quickAdvances, setQuickAdvances] = useState<QuickAdvanceEntry[]>([]);
  const [quickDate, setQuickDate] = useState<string>(() => getTodayKST());
  const [quickMerchant, setQuickMerchant] = useState<string>('');
  const [quickKind, setQuickKind] = useState<'FUEL' | 'EXTRA'>('FUEL');
  const [quickAmount, setQuickAmount] = useState<string>('');

  const buildVirtualRecords = (
    curDispatches: DraftDispatch[],
    curExpenses: DraftExpense[],
    curQuickAdvances: QuickAdvanceEntry[]
  ): VirtualRecord[] => {
    const list: VirtualRecord[] = [];

    existingRecords.forEach((r) => {
      list.push({
        id: r.id,
        date: r.date,
        platform: normalizePlatformName(r.platform || '미지정'),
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
        isSeparateAdvance: (Number(r.grossAmount) || 0) === 0,
      });
    });

    curDispatches
      .filter((d) => d.selected)
      .forEach((d) => {
        const gross = toNumber(d.grossAmount);
        const fee = d.platform === '기타어플' ? toNumber(d.feeRate) : 20;
        const net = Math.round(gross - gross * (fee / 100));
        list.push({
          id: d.tempId,
          date: d.date,
          platform: normalizePlatformName(d.platform),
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
          isSeparateAdvance: false,
        });
      });

    curExpenses
      .filter((e) => e.selected && e.costType === 'ADVANCE')
      .forEach((e) => {
        const amt = toNumber(e.amount);
        if (amt <= 0) return;
        list.push({
          id: e.tempId,
          date: e.date,
          platform: '미지정',
          departure: e.merchant.trim() || (e.advanceKind === 'FUEL' ? '대납 주유비' : '대납 부대비'),
          destination: e.advanceKind === 'FUEL' ? '주유비 청구' : '대납 청구',
          memo: `[대납주유·단독] ${e.merchant.trim() || ''}`.trim(),
          grossAmount: 0,
          netAmount: 0,
          fuelAmount: e.advanceKind === 'FUEL' ? amt : 0,
          extraExpenseAmount: e.advanceKind === 'EXTRA' ? amt : 0,
          isGrossPaid: true,
          isExpensePaid: false,
          isNew: true,
          isSeparateAdvance: true,
        });
      });

    curQuickAdvances.forEach((qa) => {
      if (qa.amount <= 0) return;
      list.push({
        id: qa.id,
        date: qa.date,
        platform: '미지정',
        departure: qa.merchant.trim() || (qa.kind === 'FUEL' ? '대납 주유비' : '대납 부대비'),
        destination: qa.kind === 'FUEL' ? '주유비 청구' : '대납 청구',
        memo: `[대납주유·단독] ${qa.merchant.trim() || ''}`.trim(),
        grossAmount: 0,
        netAmount: 0,
        fuelAmount: qa.kind === 'FUEL' ? qa.amount : 0,
        extraExpenseAmount: qa.kind === 'EXTRA' ? qa.amount : 0,
        isGrossPaid: true,
        isExpensePaid: false,
        isNew: true,
        isSeparateAdvance: true,
      });
    });

    return list.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  };

  const buildUnpaidTickets = (vRecords: VirtualRecord[]): UnpaidTicket[] => {
    const list: UnpaidTicket[] = [];
    vRecords.forEach((r) => {
      const expAmt = r.fuelAmount + r.extraExpenseAmount;
      const newTag = r.isNew ? '🆕 ' : '';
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
          label: `${newTag}[${r.date}] ${r.departure}→${r.destination} (${r.platform}) · ${r.grossAmount.toLocaleString()}원`,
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
          label: `${newTag}[${r.date}] ${r.departure} · ${expAmt.toLocaleString()}원`,
        });
      }
    });
    return list;
  };

  const virtualRecords = useMemo(
    () => buildVirtualRecords(dispatches, expenses, quickAdvances),
    [dispatches, expenses, quickAdvances, existingRecords]
  );

  const unpaidTicketOptions = useMemo(
    () => buildUnpaidTickets(virtualRecords),
    [virtualRecords]
  );

  const getCategorizedTicketsForDeposit = (dep: DraftDeposit) => {
    const depPf = normalizePlatformName(dep.platform);
    const isBankAccount = depPf === '은행' || depPf === '미지정' || depPf === '공통';
    const hasSpecificPlatform = !isBankAccount && PLATFORMS.includes(depPf);

    const sortByRelevance = (a: UnpaidTicket, b: UnpaidTicket) => {
      const aExact = a.amount === dep.amount ? 0 : 1;
      const bExact = b.amount === dep.amount ? 0 : 1;
      if (aExact !== bExact) return aExact - bExact;
      const aDiff = getDiffDaysAbs(dep.date, a.date);
      const bDiff = getDiffDaysAbs(dep.date, b.date);
      if (aDiff !== bDiff) return aDiff - bDiff;
      return (b.date || '').localeCompare(a.date || '');
    };

    const grossTickets = unpaidTicketOptions
      .filter((t) => {
        if (t.kind !== 'GROSS') return false;
        if (matchScopeMode !== 'ALL_TIME' && getDiffDaysAbs(dep.date, t.date) > 7) {
          return false;
        }
        if (matchScopeMode === 'PLATFORM_7D' && hasSpecificPlatform) {
          const tPf = normalizePlatformName(t.platform);
          if (dep.strictPlatform) {
            if (tPf !== depPf) return false;
          } else {
            if (tPf !== '미지정' && tPf !== depPf) return false;
          }
        }
        return true;
      })
      .sort(sortByRelevance);

    const expenseTickets = unpaidTicketOptions
      .filter((t) => {
        if (t.kind !== 'EXPENSE') return false;
        if (matchScopeMode !== 'ALL_TIME' && getDiffDaysAbs(dep.date, t.date) > 7) {
          return false;
        }
        if (matchScopeMode === 'PLATFORM_7D' && hasSpecificPlatform) {
          const tPf = normalizePlatformName(t.platform);
          if (tPf !== '미지정' && tPf !== depPf) return false;
        }
        return true;
      })
      .sort(sortByRelevance);

    const totalCount = grossTickets.length + expenseTickets.length;
    const exactMatchCount = [...grossTickets, ...expenseTickets].filter(
      (t) => t.amount === dep.amount
    ).length;

    return {
      grossTickets,
      expenseTickets,
      totalCount,
      exactMatchCount,
      depPf,
      hasSpecificPlatform,
    };
  };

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
    setExpenses((prev) =>
      prev.map((item) => {
        if (!item.selected || item.source !== 'RECEIPT') return item;
        return { ...item, costType: nextCostType };
      })
    );
  };

  const handleAddQuickAdvance = () => {
    const amt = toNumber(quickAmount);
    if (amt <= 0) {
      alert('주유·대납 금액을 입력해 주세요.');
      return;
    }
    const nextList: QuickAdvanceEntry[] = [
      ...quickAdvances,
      {
        id: `qa_${Date.now()}`,
        date: quickDate || getTodayKST(),
        merchant: quickMerchant.trim() || (quickKind === 'FUEL' ? '대납 주유비' : '대납 부대비'),
        kind: quickKind,
        amount: amt,
      },
    ];
    setQuickAdvances(nextList);
    setQuickAmount('');
    setQuickMerchant('');
  };

  const handleRemoveQuickAdvance = (id: string) => {
    setQuickAdvances((prev) => prev.filter((q) => q.id !== id));
  };

  // 바깥 영역 클릭으로 창이 실수로 닫히지 않고, 명시적 닫기 시 미저장 항목 안내
  const handleSafeCloseModal = () => {
    if (saving) return;
    const hasUnsaved =
      dispatches.length > 0 ||
      expenses.length > 0 ||
      quickAdvances.length > 0 ||
      deposits.length > 0;
    if (
      hasUnsaved &&
      !window.confirm(
        `아직 저장·매칭하지 않은 내역이 남아 있습니다.\n(일지 ${dispatches.length}건 · 경비 ${expenses.length}건 · 미매칭 입금 ${deposits.length}건)\n정말 창을 닫으시겠습니까?`
      )
    ) {
      return;
    }
    setModalOpen(false);
    setDispatches([]);
    setExpenses([]);
    setQuickAdvances([]);
    setDeposits([]);
    setSkipped([]);
    setOpenmileCashAlerts([]);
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
          matchBadge: '수동 선택 대기',
          matchType: 'UNMATCHED',
        };
      })
    );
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

    const openmileAssignFees = new Map<
      string,
      { date: string; plate: string; feeDeducted: number; estimatedGross: number }
    >();
    const openmilePointPaidSet = new Set<string>();

    try {
      for (let fIdx = 0; fIdx < files.length; fIdx++) {
        const file = files[fIdx];
        const explicitFilePlatform = detectPlatformFromFileName(file.name);
        let detectedColorPlatform: string | null = null;
        let isLightBackground = false;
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
            const prepared = await prepareUniversalSlices(file);
            slices = prepared.slices;
            detectedColorPlatform = prepared.detectedColorPlatform;
            isLightBackground = prepared.isLightBackground;
          }
        } catch (err: any) {
          errors.push(`${file.name}: ${err?.message || '파일 처리 실패'}`);
          continue;
        }

        const lockedPlatform = isExcel
          ? explicitFilePlatform
          : detectedColorPlatform || explicitFilePlatform;

        for (let sIdx = 0; sIdx < slices.length; sIdx++) {
          setProgressText(
            slices.length > 1
              ? `만능 분석 중... (${fIdx + 1}/${files.length}장 · 구간 ${sIdx + 1}/${slices.length})`
              : files.length > 1
              ? `만능 분석 중... (${fIdx + 1}/${files.length}장)`
              : lockedPlatform
              ? `[${lockedPlatform}] 화면 인식 · AI 분석 중...`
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
            const combinedScreenText = `${String(d.ledgerPlatform || '')} ${JSON.stringify(
              d.ledgerEntries || []
            )} ${JSON.stringify(d.dispatches || [])}`;
            const isBankStatementScreen =
              BANK_STATEMENT_SIGNATURE_PATTERN.test(combinedScreenText) ||
              (isLightBackground &&
                Array.isArray(d.ledgerEntries) &&
                d.ledgerEntries.length > 0 &&
                !OPENMILE_SIGNATURE_PATTERN.test(combinedScreenText) &&
                !LOGI_SIGNATURE_PATTERN.test(combinedScreenText) &&
                !ICON_SIGNATURE_PATTERN.test(combinedScreenText));

            // 1) 운행 일지 수집
            const rawDispatches = Array.isArray(d.dispatches) ? d.dispatches : [];
            rawDispatches.forEach((raw: any, idx: number) => {
              const date =
                typeof raw.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.date)
                  ? raw.date
                  : today;
              const dep = String(raw.departure || '').trim();
              const dst = String(raw.destination || '').trim();
              const startTime = String(raw.startTime || '').trim();
              const endTime = String(raw.endTime || '').trim();
              const memo = String(raw.memo || '').trim();
              const rawStatus = String(raw.status || '').trim();

              const platform = lockedPlatform
                ? lockedPlatform
                : OPENMILE_SIGNATURE_PATTERN.test(`${dep} ${dst} ${memo}`)
                ? '오픈마일'
                : ICON_SIGNATURE_PATTERN.test(`${dep} ${dst} ${memo}`)
                ? '아이콘'
                : LOGI_SIGNATURE_PATTERN.test(`${dep} ${dst} ${memo}`)
                ? '로지'
                : PLATFORMS.includes(raw.platform)
                ? raw.platform
                : '로지';

              const gross = parseStrictAmount(raw.grossAmount, {
                allowShorthandTenThousand: platform === '아이콘',
              });

              if (
                Boolean(raw.isCancelled) ||
                CANCELLED_DISPATCH_PATTERN.test(`${rawStatus} ${memo} ${dep} ${dst}`)
              ) {
                collectedSkipped.push({
                  tempId: `uni_skip_disp_${Date.now()}_${fIdx}_${sIdx}_${idx}`,
                  date,
                  amount: gross,
                  description: `${dep || '출발지'} → ${dst || '도착지'} ${memo ? `(${memo})` : ''}`.trim(),
                  reason: '취소 오더 자동 제외',
                });
                return;
              }

              const feeRate = platform === '기타어플' ? String(raw.feeRate ?? '20') : '20';
              const isCashPaid = false;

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

              const existsInBatch = [...dispatches, ...collectedDispatches].some((c) => {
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

            // 2) 영수증·카드 경비 수집
            const rawExpenses = Array.isArray(d.expenses) ? d.expenses : [];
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
                advanceKind: isFuel ? 'FUEL' : 'EXTRA',
                count: 1,
                uncertainFields,
              });
            });

            // 3) 마일리지·은행 입출금 내역 수집 + 오픈마일 현금결제 건 자동 색출
            const rawLedger = Array.isArray(d.ledgerEntries) ? d.ledgerEntries : [];
            const isOpenmileScreen =
              !isBankStatementScreen &&
              (lockedPlatform === '오픈마일' ||
                d.ledgerPlatform === '오픈마일' ||
                rawLedger.some((e: any) =>
                  OPENMILE_SIGNATURE_PATTERN.test(String(e?.description || ''))
                ));
            const isLogiScreen =
              !isBankStatementScreen &&
              (lockedPlatform === '로지' ||
                rawLedger.some((e: any) =>
                  LOGI_SIGNATURE_PATTERN.test(String(e?.description || ''))
                ));
            const isIconScreen =
              !isBankStatementScreen &&
              (lockedPlatform === '아이콘' ||
                rawLedger.some((e: any) =>
                  ICON_SIGNATURE_PATTERN.test(String(e?.description || ''))
                ));

            rawLedger.forEach((entry: any, idx: number) => {
              const description = String(entry.description || '').trim();
              const date =
                typeof entry.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(entry.date)
                  ? entry.date
                  : today;
              const rawAmtField = entry.amount;
              const hadPlus =
                typeof rawAmtField === 'string' && rawAmtField.trim().startsWith('+');
              const isNegative =
                (typeof rawAmtField === 'string' && rawAmtField.trim().startsWith('-')) ||
                (typeof rawAmtField === 'number' && rawAmtField < 0);
              const absAmt = parseStrictAmount(rawAmtField, {
                allowShorthandTenThousand: false,
                hasPlusSign: hadPlus,
              });
              const signedAmt = isNegative ? -absAmt : absAmt;
              const balance = parseStrictAmount(entry.balance, {
                allowShorthandTenThousand: false,
              });
              const senderName = String(entry.senderName || '').trim();
              const normDesc = description.replace(/\s+/g, '');

              const resolvedPlatform = isBankStatementScreen
                ? '은행'
                : lockedPlatform
                ? lockedPlatform
                : isOpenmileScreen || OPENMILE_SIGNATURE_PATTERN.test(description)
                ? '오픈마일'
                : isLogiScreen || LOGI_SIGNATURE_PATTERN.test(description)
                ? '로지'
                : isIconScreen || ICON_SIGNATURE_PATTERN.test(description)
                ? '아이콘'
                : normalizePlatformName(String(entry.platform || d.ledgerPlatform || '은행'));

              const isStrict = Boolean(
                !isBankStatementScreen &&
                  (lockedPlatform ||
                    isOpenmileScreen ||
                    isLogiScreen ||
                    isIconScreen ||
                    PLATFORMS.includes(resolvedPlatform))
              );

              const dedupKey =
                balance > 0
                  ? `${resolvedPlatform}|${date}|${signedAmt}|${balance}|${normDesc}`
                  : `${resolvedPlatform}|${date}|${signedAmt}|${normDesc}|${senderName}|${sIdx}`;
              if (balance > 0 && seenLedgerKeys.has(dedupKey)) return;
              seenLedgerKeys.add(dedupKey);

              if (resolvedPlatform === '오픈마일') {
                const plate = extractPlateNumber(description);
                if (plate) {
                  const key = `${date}|${plate}`;
                  if (normDesc.includes('기사배정') && signedAmt < 0) {
                    const feeAbs = Math.abs(signedAmt);
                    openmileAssignFees.set(key, {
                      date,
                      plate,
                      feeDeducted: feeAbs,
                      estimatedGross: Math.round(feeAbs * 5),
                    });
                  } else if (normDesc.includes('운행완료') && signedAmt > 0) {
                    openmilePointPaidSet.add(key);
                  }
                }
              }

              if (CANCELLED_DISPATCH_PATTERN.test(`${description} ${senderName}`)) {
                collectedSkipped.push({
                  tempId: `uni_skip_${Date.now()}_${fIdx}_${sIdx}_${idx}`,
                  date,
                  amount: signedAmt,
                  description: senderName ? `${senderName} (${description})` : description,
                  reason: '취소 오더/내역 자동 제외',
                });
                return;
              }

              if (
                entry.kind === 'SKIP' ||
                normDesc.includes('기사배정') ||
                normDesc.includes('포인트출금') ||
                normDesc.includes('전일오더정산') ||
                normDesc.includes('잔액이동')
              ) {
                collectedSkipped.push({
                  tempId: `uni_skip_${Date.now()}_${fIdx}_${sIdx}_${idx}`,
                  date,
                  amount: signedAmt,
                  description: senderName ? `${senderName} (${description})` : description,
                  reason: getSkipReason(description, signedAmt),
                });
                return;
              }

              if (entry.kind === 'EXPENSE_DEDUCTION' && signedAmt < 0) {
                const absVal = Math.abs(signedAmt);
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
                  platform: resolvedPlatform === '은행' ? '공통' : resolvedPlatform,
                  amount: formatComma(absVal),
                  merchant: description,
                  evidenceType: '계좌이체',
                  taxHint: category === '세금/원천징수' ? '기납부세액(경비제외·환급용)' : '',
                  costType: 'SELF',
                  advanceKind: 'EXTRA',
                  count: 1,
                  uncertainFields: [],
                });
                return;
              }

              if (signedAmt > 0) {
                collectedDeposits.push({
                  tempId: `uni_dep_${Date.now()}_${fIdx}_${sIdx}_${idx}`,
                  selected: false,
                  platform: resolvedPlatform,
                  strictPlatform: isStrict,
                  date,
                  amount: signedAmt,
                  description,
                  senderName,
                  kind:
                    entry.kind === 'DEPOSIT_SETTLEMENT' || normDesc.includes('운행완료')
                      ? 'DEPOSIT_SETTLEMENT'
                      : 'DEPOSIT_OTHER',
                  targets: [],
                  matchBadge: '수동 선택 대기',
                  matchType: 'UNMATCHED',
                });
              }
            });
          } catch (sliceErr: any) {
            errors.push(`${file.name}: ${sliceErr?.message || '분석 오류'}`);
          }
        }
      }

      const detectedCashAlerts: OpenmileCashAlert[] = [];
      openmileAssignFees.forEach((info, key) => {
        if (openmilePointPaidSet.has(key)) return;
        const matchedExisting = existingRecords.find(
          (r) =>
            normalizePlatformName(r.platform || '') === '오픈마일' &&
            r.date === info.date &&
            (r.grossAmount === info.estimatedGross || (r.memo || '').includes(info.plate))
        );

        detectedCashAlerts.push({
          id: `cash_alert_${key}`,
          date: info.date,
          plate: info.plate,
          feeDeducted: info.feeDeducted,
          estimatedGross: info.estimatedGross,
          matchedRecordId: matchedExisting?.id,
          matchedRecordSummary: matchedExisting
            ? `${matchedExisting.departure} → ${matchedExisting.destination} (${matchedExisting.grossAmount.toLocaleString()}원 · ${
                matchedExisting.isGrossPaid ? '입금완료 상태' : '미수금 상태'
              })`
            : undefined,
        });

        collectedDispatches.forEach((disp) => {
          if (
            disp.platform === '오픈마일' &&
            disp.date === info.date &&
            (toNumber(disp.grossAmount) === info.estimatedGross || disp.memo.includes(info.plate))
          ) {
            disp.isCashWarning = true;
            disp.isCashPaid = false;
            if (!disp.memo.includes(info.plate)) {
              disp.memo = `[현금결제확인 · ${info.plate}] ${disp.memo}`.trim();
            }
          }
        });
      });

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

      // 기존에 모달에 열려 있던 미매칭/미저장 데이터를 덮어쓰지 않고 뒤에 누적
      setOpenmileCashAlerts((prev) => [...prev, ...detectedCashAlerts]);
      setMatchScopeMode('PLATFORM_7D');
      setDispatches((prev) => [...prev, ...collectedDispatches]);
      setExpenses((prev) => [...prev, ...collectedExpenses]);
      setDeposits((prev) => [...prev, ...collectedDeposits]);
      setSkipped((prev) => [...prev, ...collectedSkipped]);

      if (!modalOpen) {
        if (collectedDispatches.length > 0) setActiveTab('dispatches');
        else if (collectedDeposits.length > 0) setActiveTab('deposits');
        else if (collectedExpenses.length > 0) setActiveTab('expenses');
        else setActiveTab('skipped');
      }

      setModalOpen(true);

      if (errors.length > 0) {
        alert(`일부 파일에서 오류가 있었습니다:\n${errors.join('\n')}`);
      }
    } finally {
      setLoading(false);
      setProgressText('');
    }
  };

  const handleMarkExistingRecordUnpaid = async (recordId: string, plate: string) => {
    const { error } = await supabase
      .from('driving_records')
      .update({ is_gross_paid: false })
      .eq('id', recordId);
    if (error) {
      alert('미수금 전환 실패: ' + error.message);
      return;
    }
    onUniversalSaved({
      addedRecords: [],
      updatedRecords: [{ id: recordId, isGrossPaid: false }],
      addedExpenses: [],
    });
    setOpenmileCashAlerts((prev) =>
      prev.map((a) =>
        a.matchedRecordId === recordId
          ? {
              ...a,
              matchedRecordSummary: a.matchedRecordSummary?.replace('입금완료 상태', '미수금 전환됨'),
            }
          : a
      )
    );
    alert(`[${plate}] 건을 미수금(미입금) 상태로 전환했습니다. 이제 청구 관리 탭에서 확인·청구하실 수 있습니다.`);
  };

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
        const kindTag = ticket.kind === 'GROSS' ? '🚗운임' : '⛽주유/대납';
        const nextTargets: MatchTarget[] = [
          ...d.targets,
          {
            recordId: ticket.recordId,
            kind: ticket.kind,
            label: `${kindTag} · ${ticket.label}`,
            expectedAmount: ticket.amount,
          },
        ];
        return {
          ...d,
          selected: true,
          targets: nextTargets,
          matchBadge:
            nextTargets.length > 1
              ? `수동 선택 (${nextTargets.length}건)`
              : '수동 매칭 완료',
          matchType: 'MANUAL',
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
              ? '수동 선택 대기'
              : nextTargets.length > 1
              ? `수동 선택 (${nextTargets.length}건)`
              : '수동 매칭 완료',
          matchType: nextTargets.length === 0 ? 'UNMATCHED' : 'MANUAL',
        };
      })
    );
  };

  const selectedDispatches = dispatches.filter((d) => d.selected);
  const selectedSelfExpenses = displayedExpenses.filter(
    (e) => e.selected && e.costType === 'SELF' && toNumber(e.amount) > 0
  );
  const selectedAdvanceExpenses = expenses.filter(
    (e) => e.selected && e.costType === 'ADVANCE' && toNumber(e.amount) > 0
  );
  const selectedDeposits = deposits.filter((d) => d.selected && d.targets.length > 0);
  const totalActions =
    selectedDispatches.length +
    selectedSelfExpenses.length +
    selectedAdvanceExpenses.length +
    quickAdvances.length +
    selectedDeposits.length;

  // 일지·경비·주유비 및 매칭된 입금 건은 DB에 즉시 저장하고, 아직 매칭되지 않은 입금 건들은 창에 그대로 유지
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

      // STEP 1-A: 운행 일지 등록
      if (selectedDispatches.length > 0) {
        const recordPayloads = selectedDispatches.map((d, idx) => {
          const realId = `rec_uni_${baseTs}_${idx}`;
          tempIdToRealId.set(d.tempId, realId);

          const gross = toNumber(d.grossAmount);
          const feeRate = d.platform === '기타어플' ? toNumber(d.feeRate) : 20;
          const net = Math.round(gross - gross * (feeRate / 100));
          const isPaidNow = Boolean(d.isCashPaid);
          const recDate = d.date || getTodayKST();

          return {
            id: realId,
            user_id: userId,
            date: recDate,
            start_time: d.startTime || '-',
            end_time: d.endTime || '-',
            departure: d.departure.trim() || '확인필요',
            destination: d.destination.trim() || '확인필요',
            gross_amount: gross,
            fee_rate: feeRate,
            fuel_amount: 0,
            extra_expense_amount: 0,
            tip_amount: 0,
            is_gross_paid: isPaidNow,
            is_expense_paid: false,
            net_amount: net,
            total_claim_amount: gross,
            payment_method: '현금',
            platform: d.platform,
            memo: d.memo.trim(),
            ...(isPaidNow ? { paid_at: recDate } : {}),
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
            fuelAmount: 0,
            extraExpenseAmount: 0,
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

      // STEP 1-B: 대납 주유·경비 별도 건 등록
      const standaloneItems: Array<{
        tempId: string;
        date: string;
        merchant: string;
        kind: 'FUEL' | 'EXTRA';
        amount: number;
        isCard: boolean;
      }> = [];

      selectedAdvanceExpenses.forEach((e) => {
        standaloneItems.push({
          tempId: e.tempId,
          date: e.date || getTodayKST(),
          merchant: e.merchant.trim() || (e.advanceKind === 'FUEL' ? '대납 주유비' : '대납 부대비'),
          kind: e.advanceKind,
          amount: toNumber(e.amount),
          isCard: e.evidenceType.includes('카드'),
        });
      });

      quickAdvances.forEach((qa) => {
        standaloneItems.push({
          tempId: qa.id,
          date: qa.date || getTodayKST(),
          merchant: qa.merchant.trim() || (qa.kind === 'FUEL' ? '대납 주유비' : '대납 부대비'),
          kind: qa.kind,
          amount: qa.amount,
          isCard: true,
        });
      });

      if (standaloneItems.length > 0) {
        const standalonePayloads = standaloneItems.map((it, idx) => {
          const realId = `rec_adv_${baseTs}_${idx}`;
          tempIdToRealId.set(it.tempId, realId);
          return {
            id: realId,
            user_id: userId,
            date: it.date,
            start_time: '-',
            end_time: '-',
            departure: it.merchant,
            destination: it.kind === 'FUEL' ? '주유비 청구' : '대납 청구',
            gross_amount: 0,
            fee_rate: 0,
            fuel_amount: it.kind === 'FUEL' ? it.amount : 0,
            extra_expense_amount: it.kind === 'EXTRA' ? it.amount : 0,
            tip_amount: 0,
            is_gross_paid: true,
            is_expense_paid: false,
            net_amount: 0,
            total_claim_amount: it.amount,
            payment_method: it.isCard ? '카드' : '현금',
            platform: '미지정',
            memo: `[대납주유·단독] ${it.merchant} (${it.amount.toLocaleString()}원)`,
          };
        });

        let { error } = await supabase.from('driving_records').insert(standalonePayloads);
        if (
          error &&
          ['payment_method', 'platform', 'memo', 'column'].some((k) => error.message.includes(k))
        ) {
          const fb = standalonePayloads.map((p: any) => {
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
          alert('대납 주유비 별도 등록 실패: ' + error.message);
          return;
        }

        standalonePayloads.forEach((p: any) => {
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
            platform: '미지정',
            memo: p.memo,
          });
        });
      }

      // STEP 2: 본인 경비·공제 DB 저장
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

      // STEP 3: 수동입금매칭으로 선택된 기존/신규 일지만 완납 처리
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

      // 이미 DB에 저장 완료된 일지·경비·매칭완료 입금만 목록에서 제거하고, 아직 매칭 안 된 입금은 창에 그대로 보존
      const savedDispatchIds = new globalThis.Set(selectedDispatches.map((d) => d.tempId));
      const savedExpenseIds = new globalThis.Set([
        ...selectedSelfExpenses.map((e) => e.tempId),
        ...selectedAdvanceExpenses.map((e) => e.tempId),
      ]);
      const savedDepositIds = new globalThis.Set(selectedDeposits.map((d) => d.tempId));

      const remainingDispatches = dispatches.filter((d) => !savedDispatchIds.has(d.tempId));
      const remainingExpenses = expenses.filter(
        (e) => !savedExpenseIds.has(e.tempId) && !e.selected
      );
      const remainingDeposits = deposits.filter((d) => !savedDepositIds.has(d.tempId));

      setDispatches(remainingDispatches);
      setExpenses(remainingExpenses);
      setQuickAdvances([]);
      setDeposits(remainingDeposits);

      if (remainingDeposits.length > 0) {
        setActiveTab('deposits');
        alert(
          `1차 저장 완료! (일지 ${selectedDispatches.length}건 · 경비/주유 ${
            selectedSelfExpenses.length + standaloneItems.length
          }건 · 입금매칭 ${settledCount}건 반영)\n\n` +
            `📌 아직 매칭하지 않은 입금 내역 ${remainingDeposits.length}건이 창에 남아 있습니다.\n` +
            `이어서 매칭하거나 [+ 스샷 추가 업로드]로 다른 자료를 더 올릴 수 있습니다.`
        );
      } else {
        setModalOpen(false);
        setSkipped([]);
        setOpenmileCashAlerts([]);
        alert(
          `통합 장부 반영 완료!\n• 운행 일지 등록: ${selectedDispatches.length}건\n• 본인 경비 등록: ${selectedSelfExpenses.length}건\n• 대납 주유비 별도 등록: ${standaloneItems.length}건\n• 수동입금매칭 완료: ${settledCount}건`
        );
      }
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
        <Sparkles className="w-4 h-4 text-[#38BDF8] shrink-0" />
        {loading
          ? progressText || 'AI가 스샷·영수증 통합 분석 중...'
          : '📸 만능 통합 업로드 (스샷 · 영수증 · 마일리지 · 엑셀/CSV 한 번에)'}
      </button>

      {modalOpen && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center p-2.5 sm:p-4 bg-black/85 backdrop-blur-sm">
          <div className="w-full max-w-5xl glass-card rounded-2xl p-4 sm:p-6 shadow-2xl relative max-h-[92vh] flex flex-col border border-[#8B5CF6]/50">
            <div className="flex items-start justify-between gap-2 mb-3">
              <div>
                <h3 className="text-sm sm:text-base font-extrabold text-white flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#38BDF8]" />
                  만능 통합 정리 (1. 일지 → 2. 경비·별도 주유비 → 3. 수동 입금매칭)
                </h3>
                <p className="text-[11px] text-slate-300 mt-1">
                  일지·경비를 먼저 저장해도 미매칭 입금 건은 창에 그대로 남아 이어서 매칭할 수 있습니다. (창 밖 클릭 닫힘 방지 적용)
                </p>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={handleSafeCloseModal}
                className="text-slate-400 hover:text-white p-1 cursor-pointer"
                title="닫기"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* 오픈마일 현금결제 건 자동 감지 알림 배너 */}
            {openmileCashAlerts.length > 0 && (
              <div className="mb-3 p-3 rounded-xl bg-amber-500/15 border border-amber-400/50 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs font-extrabold text-amber-300">
                  <span>
                    ⚠️ 오픈마일 현금결제(마일리지 미충전) 의심 {openmileCashAlerts.length}건 발견!
                  </span>
                  <span className="text-[10px] font-normal text-amber-200">
                    수수료 차감만 있고 +운행완료 입금이 없는 차량번호
                  </span>
                </div>
                <div className="space-y-1.5 max-h-28 overflow-y-auto pr-1">
                  {openmileCashAlerts.map((alertItem) => (
                    <div
                      key={alertItem.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#0B1120]/80 border border-amber-400/30 text-[11px]"
                    >
                      <div className="flex flex-wrap items-center gap-2 text-white">
                        <span className="font-mono font-bold text-[#38BDF8]">{alertItem.date}</span>
                        <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-extrabold">
                          🚗 {alertItem.plate}
                        </span>
                        <span>
                          수수료 -{alertItem.feeDeducted.toLocaleString()}원 → 추정 운임{' '}
                          <strong className="text-amber-300">
                            {alertItem.estimatedGross.toLocaleString()}원
                          </strong>
                        </span>
                        {alertItem.matchedRecordSummary && (
                          <span className="text-slate-300">
                            ({alertItem.matchedRecordSummary})
                          </span>
                        )}
                      </div>
                      {alertItem.matchedRecordId &&
                        alertItem.matchedRecordSummary?.includes('입금완료 상태') && (
                          <button
                            type="button"
                            onClick={() =>
                              handleMarkExistingRecordUnpaid(
                                alertItem.matchedRecordId!,
                                alertItem.plate
                              )
                            }
                            className="px-2.5 py-1 rounded-lg bg-[#EC4899] hover:bg-[#DB2777] text-white text-[10px] font-extrabold cursor-pointer"
                          >
                            미수금으로 전환
                          </button>
                        )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 mb-3">
              <button
                type="button"
                onClick={() => setActiveTab('dispatches')}
                className={`py-2 px-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 border transition-all cursor-pointer ${
                  activeTab === 'dispatches'
                    ? 'bg-[#8B5CF6]/25 border-[#8B5CF6] text-white'
                    : 'bg-[#0B1120] border-white/10 text-slate-400 hover:text-white'
                }`}
              >
                <Car className="w-3.5 h-3.5 text-[#C4B5FD]" />
                1. 일지 ({selectedDispatches.length}/{dispatches.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('expenses')}
                className={`py-2 px-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 border transition-all cursor-pointer ${
                  activeTab === 'expenses'
                    ? 'bg-[#EC4899]/25 border-[#EC4899] text-[#F472B6]'
                    : 'bg-[#0B1120] border-white/10 text-slate-400 hover:text-white'
                }`}
              >
                <Receipt className="w-3.5 h-3.5" />
                2. 경비 ({selectedSelfExpenses.length + selectedAdvanceExpenses.length}/{displayedExpenses.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('deposits')}
                className={`py-2 px-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 border transition-all cursor-pointer ${
                  activeTab === 'deposits'
                    ? 'bg-[#38BDF8]/25 border-[#38BDF8] text-[#38BDF8]'
                    : 'bg-[#0B1120] border-white/10 text-slate-400 hover:text-white'
                }`}
              >
                <ArrowDownCircle className="w-3.5 h-3.5" />
                3. 수동입금매칭 ({selectedDeposits.length}/{deposits.length})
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

            {/* ================= TAB 1: 운행 일지 ================= */}
            {activeTab === 'dispatches' && (
              <div className="overflow-y-auto pr-1 space-y-2.5 flex-1">
                {dispatches.length === 0 ? (
                  <div className="text-center py-10 text-slate-400 text-xs">
                    대기 중인 운행 일지가 없습니다.
                  </div>
                ) : (
                  dispatches.map((item, idx) => (
                    <div
                      key={item.tempId}
                      className={`p-3.5 rounded-xl border space-y-2 ${
                        item.isCashWarning
                          ? 'bg-amber-500/15 border-amber-400'
                          : item.isDuplicate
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
                          {item.isCashWarning && (
                            <span className="px-2 py-0.5 rounded bg-amber-500 text-[#0B1120] text-[10px] font-extrabold">
                              ⚠️ 현금결제 건 (수금 확인 필요)
                            </span>
                          )}
                          {item.isDuplicate && (
                            <span className="px-2 py-0.5 rounded bg-[#EC4899] text-white text-[10px] font-extrabold flex items-center gap-1">
                              <AlertTriangle className="w-3 h-3" /> {item.duplicateReason}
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
                            💵 수동 입금완료 표시
                          </label>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setDispatches((prev) => prev.filter((d) => d.tempId !== item.tempId))
                          }
                          className="text-slate-400 hover:text-[#EC4899] p-1 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-12 gap-2">
                        <div className="sm:col-span-2">
                          <select
                            value={item.platform}
                            onChange={(e) =>
                              updateDispatch(item.tempId, { platform: e.target.value })
                            }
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
                            일괄 별도주유청구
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
                        <Layers className="w-3 h-3" /> 월별 합산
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
                      대기 중인 경비·공제 내역이 없습니다.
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
                                    updateExpense(item.tempId, { costType: 'SELF' })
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
                                    updateExpense(item.tempId, { costType: 'ADVANCE' })
                                  }
                                  className={`px-2 py-0.5 text-[10px] font-bold cursor-pointer ${
                                    item.costType === 'ADVANCE'
                                      ? 'bg-[#EC4899] text-white'
                                      : 'bg-[#0B1120] text-slate-400'
                                  }`}
                                >
                                  ⛽ 그날 일지에 주유·대납 별도등록
                                </button>
                              </div>
                            )}
                            {item.taxHint && (
                              <span className="text-[10px] text-slate-300 flex items-center gap-1">
                                <Info className="w-3 h-3 text-[#38BDF8]" /> {item.taxHint}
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
                              <Trash2 className="w-4 h-4" />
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
                          <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-amber-300">
                            <div className="flex items-center gap-2">
                              <select
                                value={item.advanceKind}
                                onChange={(e) =>
                                  updateExpense(item.tempId, {
                                    advanceKind: e.target.value as 'FUEL' | 'EXTRA',
                                  })
                                }
                                className="px-2 py-1 rounded-lg text-xs"
                              >
                                <option value="FUEL">대납 주유비</option>
                                <option value="EXTRA">대납 톨비/부대비</option>
                              </select>
                              <span>
                                → 탁송 운임과 합치지 않고 <strong>{item.date}</strong> 일지에 별도 단독 건(미입금)으로 등록됩니다.
                              </span>
                            </div>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </>
            )}

            {/* ================= TAB 3: 수동 입금 매칭 ================= */}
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
                          수동 매칭건 모두 선택 ({selectedDeposits.length}/{matchedDepositsList.length})
                        </span>
                      </label>
                    )}

                    <div className="flex flex-wrap rounded-lg overflow-hidden border border-[#38BDF8]/40 bg-black/40 p-0.5 gap-0.5">
                      <button
                        type="button"
                        onClick={() => setMatchScopeMode('PLATFORM_7D')}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-extrabold cursor-pointer transition-all ${
                          matchScopeMode === 'PLATFORM_7D'
                            ? 'bg-[#38BDF8] text-[#0B1120]'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        🎯 앱별/은행 + ±7일 이내
                      </button>
                      <button
                        type="button"
                        onClick={() => setMatchScopeMode('ALL_7D')}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-extrabold cursor-pointer transition-all ${
                          matchScopeMode === 'ALL_7D'
                            ? 'bg-[#38BDF8] text-[#0B1120]'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        📅 모든 앱 ±7일 이내
                      </button>
                      <button
                        type="button"
                        onClick={() => setMatchScopeMode('ALL_TIME')}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-extrabold cursor-pointer transition-all ${
                          matchScopeMode === 'ALL_TIME'
                            ? 'bg-[#38BDF8] text-[#0B1120]'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        전체 기간 ({unpaidTicketOptions.length}건)
                      </button>
                    </div>
                  </div>

                  {selectedDeposits.length > 0 && (
                    <button
                      type="button"
                      onClick={handleClearSelectedDepositTargets}
                      className="px-2.5 py-1 rounded-lg bg-[#EC4899]/20 hover:bg-[#EC4899]/30 text-[#F472B6] font-bold cursor-pointer"
                    >
                      선택 매칭 일괄해제
                    </button>
                  )}
                </div>

                {/* 주유비·대납비 그날 일지에 별도 등록 바 */}
                <div className="bg-[#0B1120] border border-amber-400/35 rounded-xl p-2.5 mb-2.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="font-extrabold text-amber-300 flex items-center gap-1.5">
                      <Fuel className="w-3.5 h-3.5" />
                      주유·대납비 그날 일지에 별도 건으로 바로 추가 (탁송 운임과 분리 등록)
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-1.5">
                    <div className="sm:col-span-3">
                      <input
                        type="date"
                        value={quickDate}
                        onChange={(e) => setQuickDate(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg text-xs"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <input
                        type="text"
                        value={quickMerchant}
                        onChange={(e) => setQuickMerchant(e.target.value)}
                        placeholder="주유소명/내용 (예: 문경주유소)"
                        className="w-full px-2.5 py-1.5 rounded-lg text-xs"
                      />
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
                        + 별도 건 추가
                      </button>
                    </div>
                  </div>

                  {quickAdvances.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {quickAdvances.map((qa) => (
                        <span
                          key={qa.id}
                          className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-amber-500/20 border border-amber-400/40 text-amber-200 text-[11px] font-bold"
                        >
                          ⛽ [{qa.date}] {qa.merchant} ·{' '}
                          {qa.kind === 'FUEL' ? '주유' : '대납'} {qa.amount.toLocaleString()}원
                          <button
                            type="button"
                            onClick={() => handleRemoveQuickAdvance(qa.id)}
                            className="hover:text-white cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="overflow-y-auto pr-1 space-y-2.5 flex-1">
                  {deposits.length === 0 ? (
                    <div className="text-center py-10 text-slate-400 text-xs">
                      대기 중인 입금 내역이 없습니다.
                    </div>
                  ) : (
                    deposits.map((dep) => {
                      const matched = dep.targets.length > 0;
                      const sumExpected = dep.targets.reduce((s, t) => s + t.expectedAmount, 0);
                      const diff = matched ? dep.amount - sumExpected : 0;
                      const {
                        grossTickets,
                        expenseTickets,
                        totalCount,
                        exactMatchCount,
                        depPf,
                        hasSpecificPlatform,
                      } = getCategorizedTicketsForDeposit(dep);

                      const scopeLabel =
                        matchScopeMode === 'PLATFORM_7D' && hasSpecificPlatform
                          ? `${depPf} 전용 · ±7일 이내`
                          : matchScopeMode !== 'ALL_TIME'
                          ? '은행/전체 · ±7일 이내'
                          : '전체 기간';

                      return (
                        <div
                          key={dep.tempId}
                          className={`p-3.5 rounded-xl border space-y-2.5 ${
                            dep.selected && matched
                              ? 'bg-[#0B1120] border-[#38BDF8]/50'
                              : 'bg-[#0B1120]/70 border-white/15'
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
                              <select
                                value={dep.platform}
                                onChange={(e) =>
                                  setDeposits((prev) =>
                                    prev.map((d) =>
                                      d.tempId === dep.tempId
                                        ? {
                                            ...d,
                                            platform: e.target.value,
                                            strictPlatform: PLATFORMS.includes(e.target.value),
                                          }
                                        : d
                                    )
                                  )
                                }
                                className="px-2 py-0.5 rounded text-[11px] font-bold"
                                title="입금 출처(은행/앱) 변경"
                              >
                                <option value="은행">은행</option>
                                {PLATFORMS.map((p) => (
                                  <option key={p} value={p}>
                                    {p}
                                  </option>
                                ))}
                                <option value="미지정">미지정</option>
                              </select>
                              {dep.strictPlatform && (
                                <span className="px-1.5 py-0.5 rounded bg-[#38BDF8]/15 text-[#38BDF8] border border-[#38BDF8]/35 text-[10px] font-extrabold">
                                  앱 확정
                                </span>
                              )}
                              <span className="text-xs font-bold text-slate-200">{dep.date}</span>
                              {dep.senderName && (
                                <span className="px-2 py-0.5 rounded bg-[#8B5CF6]/20 text-[#C4B5FD] text-[10px] font-bold">
                                  입금자: {dep.senderName}
                                </span>
                              )}
                              <span className="text-xs text-slate-300">{dep.description}</span>
                            </div>

                            <div className="flex items-center gap-2">
                              {exactMatchCount > 0 && !matched && (
                                <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-400/40 text-[10px] font-extrabold">
                                  ✨ 동일금액 후보 {exactMatchCount}건
                                </span>
                              )}
                              <span className="text-sm font-extrabold text-[#38BDF8]">
                                +{dep.amount.toLocaleString()}원
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-bold flex items-center gap-1 ${
                                  matched
                                    ? 'bg-[#38BDF8]/20 text-[#38BDF8] border border-[#38BDF8]/40'
                                    : 'bg-slate-700/60 text-slate-300 border border-white/15'
                                }`}
                              >
                                <Link2 className="w-3 h-3" /> {dep.matchBadge}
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
                                    <X className="w-3.5 h-3.5" />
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
                              {totalCount === 0
                                ? `⚠️ [${scopeLabel}] 일치하는 미수금 없음 (상단 필터 변경 가능)`
                                : `+ 매칭할 미수금 선택 (${scopeLabel} · 운임 ${grossTickets.length}건 / 주유·대납 ${expenseTickets.length}건)`}
                            </option>

                            {grossTickets.length > 0 && (
                              <optgroup label={`🚗 미입금 탁송 운임 (${grossTickets.length}건)`}>
                                {grossTickets.map((opt) => (
                                  <option key={opt.ticketKey} value={opt.ticketKey}>
                                    {opt.amount === dep.amount ? '✨ [금액일치] ' : ''}
                                    {opt.label}
                                  </option>
                                ))}
                              </optgroup>
                            )}

                            {expenseTickets.length > 0 && (
                              <optgroup label={`⛽ 미입금 주유·대납비 (${expenseTickets.length}건)`}>
                                {expenseTickets.map((opt) => (
                                  <option key={opt.ticketKey} value={opt.ticketKey}>
                                    {opt.amount === dep.amount ? '✨ [금액일치] ' : ''}
                                    {opt.label}
                                  </option>
                                ))}
                              </optgroup>
                            )}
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
                <PlusCircle className="w-4 h-4" /> 스샷·자료 추가 업로드
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleSafeCloseModal}
                className="px-4 py-2.5 bg-[#0B1120] border border-white/15 hover:bg-white/10 text-slate-300 rounded-xl text-xs font-bold cursor-pointer"
              >
                닫기
              </button>
              <button
                type="button"
                disabled={saving || totalActions === 0}
                onClick={handleSaveAllSequentially}
                className="flex-1 py-2.5 hp-primary-btn rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <CheckCircle2 className="w-4 h-4" />
                {saving
                  ? '일지 → 경비 → 수동입금 순서대로 저장 중...'
                  : `선택 항목 저장 (일지 ${selectedDispatches.length} · 경비/별도주유 ${
                      selectedSelfExpenses.length + selectedAdvanceExpenses.length + quickAdvances.length
                    } · 수동입금 ${selectedDeposits.length})`}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
