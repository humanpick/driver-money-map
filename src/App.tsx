import React, { useState, useEffect, useRef } from 'react';
import { createClient } from '@supabase/supabase-js';
import { useRegisterSW } from 'virtual:pwa-register/react';
import {
  Wallet, Calendar, Clock, MapPin, TrendingUp, DollarSign, FileText, User, LogOut,
  KeyRound, X, CheckCircle2, AlertCircle, PlusCircle, CreditCard, Receipt, Trash2,
  Copy, Car, Filter, RotateCcw, CalendarDays, ShieldCheck, ChevronRight, Smartphone,
  Fuel, AlertTriangle, MessageSquare, Check, Edit2, Coins, Sparkles, Phone,
  RefreshCw, UserX, ShieldAlert, BarChart3, Megaphone, Users, Download,
  Award, Crown, BookmarkPlus, Radio, Send, Building2, Info, Map, Target, Navigation, Search, PieChart, Activity, ChevronLeft, Camera, Layers
} from 'lucide-react';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';
const supabase = createClient(supabaseUrl, supabaseAnonKey);

const APP_VERSION = '1.0.28-test';
const ADMIN_DEFAULT_EMAIL = 'beat4989@naver.com';
const ADMIN_DEFAULT_NAME = '김탁송';
const ADMIN_DEFAULT_PHONE = '01091417586';
const KAKAO_CHAT_URL = 'https://open.kakao.com/o/gshehyWi';
const KAKAO_CHAT_CODE = '7586';
const LOCAL_OWNER_KEY = 'jundriver_local_owner';
const PLATFORMS = [
  { name: '로지', defaultFee: '20' },
  { name: '아이콘', defaultFee: '20' },
  { name: '오픈마일', defaultFee: '20' },
  { name: '카카오T', defaultFee: '20' },
  { name: '티맵', defaultFee: '20' },
  { name: '기타어플', defaultFee: '20' },
];

const EXPENSE_PLATFORMS = ['공통', ...PLATFORMS.map(p => p.name)];
const OFF_DAY_PRESETS = ['정기 휴무', '차량 정비/검사', '병원/개인용무', '가족 행사', '우천/기상악화', '컨디션 휴식'];
const WEEKDAY_LABELS = ['일', '월', '화', '수', '목', '금', '토'];

const DURATION_CHIPS = [
  { label: '30분', mins: 30 },
  { label: '1시간', mins: 60 },
  { label: '1시간 30분', mins: 90 },
  { label: '2시간', mins: 120 },
  { label: '3시간+', mins: 180 },
];

const INLINE_EXPENSE_CATEGORIES = [
  { label: '주유비', icon: '⛽' },
  { label: '톨비', icon: '🛣️' },
  { label: '식대', icon: '🍚' },
  { label: '복귀교통비', icon: '🚌' },
];

interface InlineExpenseItem {
  id: string;
  category: string;
  amount: string;
  costType: 'SELF' | 'ADVANCE';
  paymentMethod: '카드' | '현금';
  uncertain?: boolean;
}

interface BulkDispatchDraft {
  tempId: string;
  selected: boolean;
  isDuplicate: boolean;
  platform: string;
  date: string;
  startTime: string;
  departure: string;
  destination: string;
  grossAmount: string;
  feeRate: string;
  uncertain: boolean;
}

const compressImageToBase64 = (file: File, maxWidth = 1024, quality = 0.8): Promise<{ base64: string; mimeType: string }> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('이미지 캔버스 초기화 실패'));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        resolve({ base64: dataUrl, mimeType: 'image/jpeg' });
      };
      img.onerror = () => reject(new Error('이미지 로드 실패'));
      img.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error('파일 읽기 실패'));
    reader.readAsDataURL(file);
  });
};

const getNowTimeKST = () => {
  const now = new Date();
  const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  return kst.toISOString().substring(11, 16);
};

const addMinutesToTime = (timeStr: string, mins: number) => {
  const [h, m] = (timeStr || getNowTimeKST()).split(':').map(Number);
  const totalMins = (h * 60 + m + mins) % (24 * 60);
  const nh = String(Math.floor(totalMins / 60)).padStart(2, '0');
  const nm = String(totalMins % 60).padStart(2, '0');
  return `${nh}:${nm}`;
};

const getTodayKST = () => {
  const now = new Date();
  const kstOffset = 9 * 60 * 60 * 1000;
  const kstDate = new Date(now.getTime() + kstOffset);
  return kstDate.toISOString().split('T')[0];
};

const getPrevMonthPrefix = (monthPrefix: string) => {
  const [y, m] = monthPrefix.split('-').map(Number);
  const d = new Date(y, m - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

const getDayOfWeekKor = (dateStr: string) => {
  const days = ['일', '월', '화', '수', '목', '금', '토'];
  const [y, m, d] = dateStr.split('-').map(Number);
  return days[new Date(y, m - 1, d).getDay()];
};

const formatNumberWithComma = (val: string | number) => {
  if (val === '' || val === null || val === undefined) return '';
  const numStr = String(val).replace(/[^0-9]/g, '');
  if (!numStr) return '';
  return Number(numStr).toLocaleString('ko-KR');
};

const cleanNumber = (val: string | number): number => {
  if (typeof val === 'number') return val;
  if (!val) return 0;
  const numStr = String(val).replace(/[^0-9]/g, '');
  return Number(numStr) || 0;
};

const formatPhoneNumber = (val: string) => {
  if (!val) return '';
  const num = val.replace(/[^0-9]/g, '');
  if (num.length === 11) return num.replace(/(\d{3})(\d{4})(\d{4})/, '\$1-\$2-\$3');
  else if (num.length === 10) return num.replace(/(\d{3})(\d{3})(\d{4})/, '\$1-\$2-\$3');
  return num;
};

const forceClearAndReload = async () => {
  try {
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
    }
    if ('serviceWorker' in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map((reg) => reg.unregister()));
    }
  } catch (e) {}
  window.location.reload();
};

const MAX_AUTO_RELOAD = 2;
const checkServerVersion = async (): Promise<'latest' | 'reloading' | 'stale' | 'unknown'> => {
  try {
    const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return 'unknown';
    const data = await res.json();
    const serverVersion = data?.version;
    if (!serverVersion) return 'unknown';

    if (serverVersion === APP_VERSION) {
      sessionStorage.removeItem('app_reloaded_version');
      sessionStorage.removeItem('app_reload_attempts');
      return 'latest';
    }

    const lastAttempted = sessionStorage.getItem('app_reloaded_version');
    const attempts = lastAttempted === serverVersion ? Number(sessionStorage.getItem('app_reload_attempts') || '0') : 0;
    if (attempts >= MAX_AUTO_RELOAD) return 'stale';

    sessionStorage.setItem('app_reloaded_version', serverVersion);
    sessionStorage.setItem('app_reload_attempts', String(attempts + 1));
    await forceClearAndReload();
    return 'reloading';
  } catch (e) {
    return 'unknown';
  }
};

interface DrivingRecord {
  id: string; userId?: string; date: string; startTime: string; endTime: string;
  departure: string; destination: string; grossAmount: number; feeRate: number;
  fuelAmount: number; extraExpenseAmount: number; tipAmount: number;
  isGrossPaid: boolean; isExpensePaid: boolean;
  netAmount: number; totalClaimAmount: number;
  paymentMethod?: '현금' | '카드';
  platform?: string;
  memo?: string;
  claimSentAt?: string;
  paidAt?: string;
}
interface ExpenseRecord { id: string; date: string; category: string; amount: number; memo: string; platform?: string; }
interface BankAccount { id: string; bankName: string; accountNumber: string; holder: string; }
interface MemberProfile {
  id: string; email: string; name: string; phone: string; role: string; createdAt: string;
  lastLoginAt?: string; loginCount?: number; recordCount?: number; monthlyGross?: number;
  lastMonthGross?: number; recoveredAmount?: number; recoveredCount?: number;
  joinType?: 'group' | 'referral'; kakaoId?: string; referrer?: string;
  approvalStatus?: 'pending' | 'approved' | 'rejected'; marketingAgreed?: boolean;
  createdAtFull?: string;
}
interface NoticeItem { id: string; title: string; content: string; isActive: boolean; updatedAt?: string; }
interface MonthlyFixed { id: string; memo: string; amount: number; platform?: string; }

const TRADE_CENTERS = [
  { id: '1', name: '수원 도이치오토월드', tier: 'S', region: '수도권', addr: '경기 수원시 권선구 권선로 308-5', desc: '전국 최대 실내 복합단지.' },
  { id: '2', name: '수원 SK V1 모터스', tier: 'S', region: '수도권', addr: '경기 수원시 권선구 평동로79번길 45', desc: '도이치오토월드 옆.' },
  { id: '3', name: '인천 엠파크 (허브/타워)', tier: 'S', region: '수도권', addr: '인천 서구 봉수대로 158', desc: '인천 권역 최대 메가 허브.' },
  { id: '4', name: '용인 오토허브', tier: 'S', region: '수도권', addr: '경기 용인시 기흥구 중부대로 242', desc: '경부 신갈IC 인근 초대형 복합단지.' },
  { id: '5', name: '부천 KB차차차 (국민차매매단지)', tier: 'S', region: '수도권', addr: '경기 부천시 오정구 송내대로 450', desc: '부천/인천 권역 핵심 단지.' },
  { id: '6', name: '서울 서서울모터리움', tier: 'A', region: '수도권', addr: '서울 강서구 양천로53길 30', desc: '서울 서부권 최대 실내 단지.' },
  { id: '7', name: '서울 가양 오토플렉스', tier: 'A', region: '수도권', addr: '서울 강서구 양천로 390', desc: '가양동 중고차 매매 중심지.' },
  { id: '8', name: '서울 장한평 중고차매매시장', tier: 'A', region: '수도권', addr: '서울 성동구 자동차시장1길 94', desc: '대한민국 중고차 시장의 원조.' },
  { id: '9', name: '김포 국민차매매단지', tier: 'A', region: '수도권', addr: '경기 김포시 고촌읍 아라육로152번길 45', desc: '수도권 서북부 대형 실내.' },
  { id: '10', name: '부산 경동오토필드', tier: 'A', region: '영남권', addr: '부산 기장군 장안읍 반룡산단3로 95', desc: '영남권 최대 규모.' },
  { id: '11', name: '대구 엠월드', tier: 'A', region: '영남권', addr: '대구 서구 문화로 37', desc: '대구 경북 권역 최대 실내 단지.' },
  { id: '12', name: '부산 사직오토랜드', tier: 'A', region: '영남권', addr: '부산 연제구 경기장로 15', desc: '전통의 부산 대표 단지.' },
  { id: '13', name: '창원 디오오토갤러리', tier: 'B', region: '영남권', addr: '경남 창원시 마산회원구 무역로 21', desc: '경남권 핵심 매매단지.' },
  { id: '14', name: '대전 디오토몰', tier: 'A', region: '충청권', addr: '대전 유성구 복용동로 35', desc: '충청권 최대 실내 복합단지.' },
  { id: '15', name: '청주 오토월드', tier: 'B', region: '충청권', addr: '충북 청주시 청원구 2순환로 50', desc: '충북권 탁송 콜 다수 발생.' },
  { id: '16', name: '광주 엠플러스 (M Plus)', tier: 'A', region: '호남권', addr: '광주 서구 매월1로62번길 16', desc: '호남권 최대 프리미엄 실내 단지.' },
  { id: '17', name: '광주 풍암매매단지', tier: 'A', region: '호남권', addr: '광주 서구 송암로 73', desc: '호남권 전통의 중고차 중심지.' },
  { id: '18', name: '전주 월드컵매매단지', tier: 'B', region: '호남권', addr: '전북 전주시 덕진구 온고을로 860', desc: '전북권 핵심 거점.' }
];

const AUCTION_SCHEDULES = [
  { day: '월요일', hex: '#38BDF8', locations: [
    { name: '안성 롯데렌탈', tier: 'S', addr: '경기도 안성시 공도읍 내가천리 12', tag: '롯데' },
    { name: '광혜원 오토보이', tier: 'B', addr: '충북 진천군 광혜원면 금천길 37', tag: '오토보이' }
  ] },
  { day: '화요일', hex: '#EC4899', locations: [
    { name: '분당 현대글로비스', tier: 'S', addr: '경기도 광주시 능평로 167', tag: '글로비스' },
    { name: '부강 케이카', tier: 'A', addr: '세종특별자치시 부강면 문곡리 산 249', tag: '케이카' },
    { name: '시화 현대글로비스', tier: 'S', addr: '경기도 시흥시 정왕천로 271', tag: '글로비스' },
    { name: '천안 구성동 sk경매장', tier: 'B', addr: '충남 천안시 동남구 구성동', tag: 'SK' }
  ] },
  { day: '수요일', hex: '#10B981', locations: [
    { name: '안성오토허브 (구)aj옥션셀카옥션', tier: 'S', addr: '경기도 안성시 원곡면 문터길 60', tag: '오토허브' }
  ] },
  { day: '목요일', hex: '#F59E0B', locations: [
    { name: '오산 케이카', tier: 'A', addr: '경기도 오산시 은계동 7-30', tag: '케이카' },
    { name: '양산 현대글로비스', tier: 'S', addr: '경남 양산시 산막동 572-1', tag: '글로비스' },
    { name: '광혜원 오토보이', tier: 'B', addr: '충북 진천군 광혜원면 금천길 37', tag: '오토보이' },
    { name: '인천 현대글로비스', tier: 'S', addr: '인천광역시 서구 가좌동 173-203', tag: '글로비스' }
  ] },
  { day: '금요일', hex: '#8B5CF6', locations: [
    { name: '시화 현대글로비스', tier: 'S', addr: '경기도 시흥시 정왕천로 271', tag: '글로비스' },
    { name: '분당 현대글로비스', tier: 'S', addr: '경기도 광주시 능평로 167', tag: '글로비스' }
  ] }
];

const calcRecoveredForRecord = (r: { claimSentAt?: string; isGrossPaid: boolean; isExpensePaid: boolean; grossAmount: number; fuelAmount: number; extraExpenseAmount: number }) => {
  if (!r.claimSentAt) return 0;
  return (r.isGrossPaid ? r.grossAmount : 0) + (r.isExpensePaid ? (r.fuelAmount + r.extraExpenseAmount) : 0);
};

export default function App() {
  const swRegistrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const { needRefresh: [needRefresh, setNeedRefresh], updateServiceWorker } = useRegisterSW({
    onRegistered(r) { if (r) swRegistrationRef.current = r; },
    onRegisterError(error) {},
  });
  useEffect(() => { if (needRefresh) updateServiceWorker(true); }, [needRefresh, updateServiceWorker]);

  const forceUpdateChannelRef = useRef<any>(null);
  const [updateStuck, setUpdateStuck] = useState(false);

  useEffect(() => {
    const runCheck = async () => {
      try { await swRegistrationRef.current?.update(); } catch (e) {}
      const result = await checkServerVersion();
      if (result === 'stale') setUpdateStuck(true);
      else if (result === 'latest') setUpdateStuck(false);
    };
    runCheck();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') runCheck();
    };
    document.addEventListener('visibilitychange', handleVisibility);
    const timer = window.setInterval(runCheck, 30 * 60 * 1000);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const channel = supabase
      .channel('app-force-update')
      .on('broadcast', { event: 'force-reload' }, async () => {
        const result = await checkServerVersion();
        if (result === 'stale') setUpdateStuck(true);
      })
      .subscribe();
    forceUpdateChannelRef.current = channel;
    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  const handleBroadcastForceUpdate = async () => {
    if (!window.confirm('배포 후 public/version.json 버전을 올리셨나요?\n현재 앱을 사용 중인 모든 기사님 화면이 새 버전인지 확인하고, 새 버전이면 새로고침합니다.')) return;
    if (forceUpdateChannelRef.current) {
      await forceUpdateChannelRef.current
