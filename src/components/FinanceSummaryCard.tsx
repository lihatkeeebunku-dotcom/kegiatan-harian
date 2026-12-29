import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Car,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Coffee,
  Eye,
  EyeOff,
  Gamepad2,
  HeartPulse,
  Home,
  Link2,
  LogOut,
  PieChart,
  ReceiptText,
  RefreshCw,
  ShoppingBag,
  SlidersHorizontal,
  Smartphone,
  TrendingDown,
  TrendingUp,
  Utensils,
  Wallet,
  Zap,
} from 'lucide-react';
import { FINANCE_PROJECT_ID } from '../lib/finance';
import { formatDateId, shiftDateDays } from '../lib/storage';
import type { FinanceExpensesState } from '../hooks/useFinanceExpenses';

const SHORT_DAYS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const LIMIT_PRESETS = [50_000, 100_000, 150_000, 250_000];
const LIMIT_STORAGE_KEY = 'jaga_finance_daily_limit';
const APP_URL_STORAGE_KEY = 'jaga_finance_app_url';

function formatRupiahNumber(value: number): string {
  return new Intl.NumberFormat('id-ID').format(Math.round(Math.abs(value)));
}

function formatRupiah(value: number): string {
  return `Rp ${formatRupiahNumber(value)}`;
}

function formatCompactRupiah(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${(abs / 1_000_000).toFixed(1).replace('.0', '')}jt`;
  if (abs >= 1_000) return `${Math.round(abs / 1_000)}rb`;
  return `${Math.round(abs)}`;
}

function getShortDayLabel(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  return SHORT_DAYS[dt.getUTCDay()];
}

function getDayNumber(isoDate: string): string {
  const parts = isoDate.split('-');
  return String(Number(parts[2] || 0));
}

function sanitizeHttpUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

type CategoryVisual = {
  Icon: typeof Wallet;
  tintClass: string;
  barClass: string;
};

function getCategoryVisual(tag: string, title = ''): CategoryVisual {
  const text = `${tag} ${title}`.toLowerCase();
  if (/\b(kopi|coffee|cafe|kafe|boba|teh|minum|drink)\b/.test(text)) {
    return {
      Icon: Coffee,
      tintClass: 'bg-amber-500/12 text-amber-700 dark:bg-amber-400/15 dark:text-amber-300',
      barClass: 'bg-amber-500 dark:bg-amber-400',
    };
  }
  if (/\b(makan|food|meal|kuliner|jajan|snack|sarapan|lunch|dinner|resto|warung|bakso|mie|nasi|ayam|soto|sate|gofood|grabfood|shopeefood|kantin|roti)\b/.test(text)) {
    return {
      Icon: Utensils,
      tintClass: 'bg-orange-500/12 text-orange-700 dark:bg-orange-400/15 dark:text-orange-300',
      barClass: 'bg-orange-500 dark:bg-orange-400',
    };
  }
  if (/\b(bensin|bbm|parkir|tol|ojol|gojek|grab|maxim|transport|motor|mobil|service|servis|kereta|bus|taxi|taksi)\b/.test(text)) {
    return {
      Icon: Car,
      tintClass: 'bg-sky-500/12 text-sky-700 dark:bg-sky-400/15 dark:text-sky-300',
      barClass: 'bg-sky-500 dark:bg-sky-400',
    };
  }
  if (/\b(belanja|shopping|market|indomaret|alfamart|supermarket|tokopedia|shopee|lazada|baju|sepatu|fashion|kebutuhan)\b/.test(text)) {
    return {
      Icon: ShoppingBag,
      tintClass: 'bg-violet-500/12 text-violet-700 dark:bg-violet-400/15 dark:text-violet-300',
      barClass: 'bg-violet-500 dark:bg-violet-400',
    };
  }
  if (/\b(listrik|pln|air|pdam|tagihan|bill|iuran|pajak|wifi|internet|indihome)\b/.test(text)) {
    return {
      Icon: Zap,
      tintClass: 'bg-emerald-500/12 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300',
      barClass: 'bg-emerald-500 dark:bg-emerald-400',
    };
  }
  if (/\b(pulsa|kuota|paket\s*data|telkomsel|indosat|xl|tri|smartfren|hp|langganan|netflix|spotify|youtube)\b/.test(text)) {
    return {
      Icon: Smartphone,
      tintClass: 'bg-indigo-500/12 text-indigo-700 dark:bg-indigo-400/15 dark:text-indigo-300',
      barClass: 'bg-indigo-500 dark:bg-indigo-400',
    };
  }
  if (/\b(obat|apotek|dokter|rs|klinik|sehat|kesehatan|vitamin|bpjs)\b/.test(text)) {
    return {
      Icon: HeartPulse,
      tintClass: 'bg-rose-500/12 text-rose-700 dark:bg-rose-400/15 dark:text-rose-300',
      barClass: 'bg-rose-500 dark:bg-rose-400',
    };
  }
  if (/\b(rumah|kos|kontrakan|sewa|furniture|perabot)\b/.test(text)) {
    return {
      Icon: Home,
      tintClass: 'bg-teal-500/12 text-teal-700 dark:bg-teal-400/15 dark:text-teal-300',
      barClass: 'bg-teal-500 dark:bg-teal-400',
    };
  }
  if (/\b(game|hiburan|nonton|bioskop|tiket|wisata|hobi)\b/.test(text)) {
    return {
      Icon: Gamepad2,
      tintClass: 'bg-fuchsia-500/12 text-fuchsia-700 dark:bg-fuchsia-400/15 dark:text-fuchsia-300',
      barClass: 'bg-fuchsia-500 dark:bg-fuchsia-400',
    };
  }
  return {
    Icon: Wallet,
    tintClass: 'bg-slate-500/10 text-slate-700 dark:bg-white/10 dark:text-slate-200',
    barClass: 'bg-slate-500 dark:bg-slate-400',
  };
}

export function FinanceSummaryCard({
  selectedDate,
  onSelectDate,
  finance,
  compact = false,
}: {
  selectedDate: string;
  onSelectDate?: (date: string) => void;
  finance: FinanceExpensesState;
  compact?: boolean;
}) {
  const {
    financeUser,
    authReady,
    expenses,
    rawDocCount,
    skippedCount,
    diagnostics,
    isConnecting,
    isRefreshing,
    lastSyncedAt,
    errorMsg,
    connect,
    disconnect,
    refresh,
  } = finance;

  const [expanded, setExpanded] = useState(false);
  const [insightTab, setInsightTab] = useState<'trend' | 'category'>('trend');
  const [showDiag, setShowDiag] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [hideNumbers, setHideNumbers] = useState<boolean>(() => {
    try {
      return localStorage.getItem('jaga_finance_hide') === '1';
    } catch {
      return false;
    }
  });
  const [dailyLimit, setDailyLimit] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(LIMIT_STORAGE_KEY) || 0);
      return Number.isFinite(saved) && saved > 0 ? saved : 0;
    } catch {
      return 0;
    }
  });
  const [limitDraft, setLimitDraft] = useState<string>(() => (dailyLimit > 0 ? String(dailyLimit) : ''));
  const [financeAppUrl, setFinanceAppUrl] = useState<string>(() => {
    try {
      return sanitizeHttpUrl(localStorage.getItem(APP_URL_STORAGE_KEY) || '');
    } catch {
      return '';
    }
  });
  const [urlDraft, setUrlDraft] = useState<string>(() => financeAppUrl);
  const [settingsNote, setSettingsNote] = useState('');
  const [dragOffset, setDragOffset] = useState(0);
  const swipeStartRef = useRef<{ x: number; y: number; locked: 'x' | 'y' | null } | null>(null);

  const shiftDay = (delta: number) => {
    onSelectDate?.(shiftDateDays(selectedDate, delta));
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!onSelectDate || e.touches.length !== 1) return;
    const t = e.touches[0];
    swipeStartRef.current = { x: t.clientX, y: t.clientY, locked: null };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = swipeStartRef.current;
    if (!start || !onSelectDate || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - start.x;
    const dy = e.touches[0].clientY - start.y;

    if (!start.locked) {
      if (Math.abs(dx) > 10 || Math.abs(dy) > 10) {
        start.locked = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : 'y';
      }
    }
    if (start.locked === 'x') {
      const clamped = Math.max(-42, Math.min(42, dx * 0.45));
      setDragOffset(clamped);
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    setDragOffset(0);
    if (!start || !onSelectDate || start.locked !== 'x') return;
    const changed = e.changedTouches[0];
    if (!changed) return;
    const dx = changed.clientX - start.x;
    const dy = changed.clientY - start.y;
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      shiftDay(dx < 0 ? 1 : -1);
    }
  };

  const handleTouchCancel = () => {
    swipeStartRef.current = null;
    setDragOffset(0);
  };

  const togglePrivacy = () => {
    setHideNumbers((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('jaga_finance_hide', next ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const applyLimit = (value: number) => {
    const clean = Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
    setDailyLimit(clean);
    setLimitDraft(clean > 0 ? String(clean) : '');
    try {
      localStorage.setItem(LIMIT_STORAGE_KEY, String(clean));
    } catch {
      // Ignore storage errors
    }
  };

  const saveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    const numericLimit = Number(limitDraft.replace(/[^\d]/g, ''));
    applyLimit(numericLimit);

    const trimmedUrl = urlDraft.trim();
    if (!trimmedUrl) {
      setFinanceAppUrl('');
      try {
        localStorage.removeItem(APP_URL_STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }
      setSettingsNote('Pengaturan disimpan.');
      window.setTimeout(() => setSettingsNote(''), 2500);
      return;
    }

    const validUrl = sanitizeHttpUrl(trimmedUrl);
    if (!validUrl) {
      setSettingsNote('Link aplikasi keuangan tidak valid. Gunakan format https://...');
      return;
    }
    setFinanceAppUrl(validUrl);
    setUrlDraft(validUrl);
    try {
      localStorage.setItem(APP_URL_STORAGE_KEY, validUrl);
    } catch {
      // Ignore storage errors
    }
    setSettingsNote('Batas harian & tautan cepat tersimpan.');
    window.setTimeout(() => setSettingsNote(''), 2500);
  };

  const { dayItems, dayTotal, last7Days, total7, avg7, avgLinePct, latestTxDate, categoryRows } =
    useMemo(() => {
      const all = expenses || [];
      const byDate: Record<string, number> = {};
      let latest = '';
      for (const tx of all) {
        byDate[tx.date] = (byDate[tx.date] || 0) + tx.amount;
        if (tx.date > latest) latest = tx.date;
      }

      const items = all.filter((tx) => tx.date === selectedDate);
      const total = byDate[selectedDate] || 0;

      const dateSet = new Set<string>();
      const days = Array.from({ length: 7 }, (_, i) => {
        const d = shiftDateDays(selectedDate, i - 6);
        dateSet.add(d);
        return {
          date: d,
          label: getShortDayLabel(d),
          dayNum: getDayNumber(d),
          total: byDate[d] || 0,
        };
      });

      const sum7 = days.reduce((sum, x) => sum + x.total, 0);
      const average7 = sum7 / 7;
      const maxVal = Math.max(...days.map((x) => x.total), dailyLimit > 0 ? dailyLimit : 0, 1);

      // Build category breakdown for the selected 7-day window
      const byCat: Record<string, { tag: string; amount: number; count: number; sampleTitle: string }> = {};
      for (const tx of all) {
        if (!dateSet.has(tx.date)) continue;
        const catKey = (tx.tag || 'Lainnya').trim();
        if (!byCat[catKey]) {
          byCat[catKey] = { tag: catKey, amount: 0, count: 0, sampleTitle: tx.title };
        }
        byCat[catKey].amount += tx.amount;
        byCat[catKey].count += 1;
      }
      const catList = Object.values(byCat)
        .sort((a, b) => b.amount - a.amount)
        .slice(0, 5)
        .map((c) => ({
          ...c,
          pct: sum7 > 0 ? Math.round((c.amount / sum7) * 100) : 0,
        }));

      return {
        dayItems: items,
        dayTotal: total,
        last7Days: days.map((x) => ({ ...x, pct: Math.round((x.total / maxVal) * 100) })),
        total7: sum7,
        avg7: average7,
        avgLinePct: average7 > 0 ? Math.min(95, Math.round((average7 / maxVal) * 100)) : 0,
        latestTxDate: latest,
        categoryRows: catList,
      };
    }, [expenses, selectedDate, dailyLimit]);

  const limitRatio = dailyLimit > 0 ? dayTotal / dailyLimit : 0;
  const isOverLimit = dailyLimit > 0 && dayTotal > dailyLimit;
  const isNearLimit = dailyLimit > 0 && !isOverLimit && limitRatio >= 0.8;
  const diffFromAvg = avg7 > 0 ? Math.round(((dayTotal - avg7) / avg7) * 100) : 0;

  const visibleItems = expanded ? dayItems : dayItems.slice(0, compact ? 3 : 5);
  const showMoney = (val: number, short = false) => {
    if (hideNumbers) return short ? '•••' : 'Rp ••••••';
    return short ? formatCompactRupiah(val) : formatRupiah(val);
  };

  return (
    <section
      aria-label="Pengeluaran Harian"
      className="dash-enter glass-card flex flex-col justify-between rounded-[28px] p-5 sm:p-6"
    >
      {/* Clean single-row header */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <ReceiptText className="h-4 w-4 shrink-0 text-[var(--muted)]" />
            <h2 className="truncate text-base font-extrabold tracking-tight text-[var(--ink)]">
              Pengeluaran Harian
            </h2>
          </div>
          {onSelectDate ? (
            <div className="mt-1 flex items-center gap-1">
              <button
                type="button"
                onClick={() => shiftDay(-1)}
                aria-label="Hari sebelumnya"
                className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--muted)] transition-colors hover:bg-black/[0.05] hover:text-[var(--ink)] dark:hover:bg-white/10 active:scale-90"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="min-w-[82px] text-center text-xs font-semibold text-[var(--muted)] tabular-nums">
                {formatDateId(selectedDate)}
              </span>
              <button
                type="button"
                onClick={() => shiftDay(1)}
                aria-label="Hari berikutnya"
                className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--muted)] transition-colors hover:bg-black/[0.05] hover:text-[var(--ink)] dark:hover:bg-white/10 active:scale-90"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <p className="mt-0.5 text-xs font-medium text-[var(--muted)]">
              {formatDateId(selectedDate)}
            </p>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {financeAppUrl ? (
            <a
              href={financeAppUrl}
              target="_blank"
              rel="noopener noreferrer"
              title="Catat transaksi di Executive Finansial"
              className="dash-spring inline-flex h-10 items-center gap-1 rounded-xl bg-slate-900 px-3 text-xs font-bold text-white whitespace-nowrap hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100 active:scale-95"
            >
              <span>Catat</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
          ) : (
            <button
              type="button"
              onClick={() => setShowSettings(true)}
              title="Atur tautan cepat Executive Finansial"
              className="dash-spring inline-flex h-10 items-center gap-1 rounded-xl bg-slate-900 px-3 text-xs font-bold text-white whitespace-nowrap hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100 active:scale-95"
            >
              <span>Catat</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          )}

          {financeUser && (
            <>
              <button
                type="button"
                onClick={refresh}
                disabled={isRefreshing}
                aria-label="Segarkan pengeluaran harian"
                title={
                  lastSyncedAt
                    ? `Segarkan dari server (terakhir ${new Date(lastSyncedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })})`
                    : 'Segarkan dari server'
                }
                className="dash-spring flex h-10 w-10 items-center justify-center rounded-xl text-[var(--ink)] transition-colors hover:bg-black/[0.05] disabled:opacity-50 dark:hover:bg-white/10 active:scale-90"
              >
                <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={togglePrivacy}
                aria-label={hideNumbers ? 'Tampilkan nominal' : 'Sembunyikan nominal'}
                className="dash-spring flex h-10 w-10 items-center justify-center rounded-xl text-[var(--ink)] transition-colors hover:bg-black/[0.05] dark:hover:bg-white/10 active:scale-90"
              >
                {hideNumbers ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => {
              setLimitDraft(dailyLimit > 0 ? String(dailyLimit) : '');
              setUrlDraft(financeAppUrl);
              setSettingsNote('');
              setShowSettings((v) => !v);
            }}
            aria-label="Atur batas pengeluaran harian"
            title="Batas harian & pengaturan"
            className={`dash-spring flex h-10 w-10 items-center justify-center rounded-xl transition-colors active:scale-90 ${
              showSettings
                ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                : 'text-[var(--ink)] hover:bg-black/[0.05] dark:hover:bg-white/10'
            }`}
          >
            <SlidersHorizontal className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Inline Settings: Daily Limit, Quick Link & Disconnect */}
      {showSettings && (
        <form
          onSubmit={saveSettings}
          className="mt-4 space-y-3.5 rounded-2xl bg-black/[0.03] p-4 text-xs dark:bg-white/[0.05]"
        >
          <div>
            <label className="block font-bold text-[var(--ink)]">
              Batas Pengeluaran Harian (Rp)
            </label>
            <input
              type="text"
              inputMode="numeric"
              placeholder="Contoh: 100000 (kosongkan untuk nonaktif)"
              value={limitDraft}
              onChange={(e) => setLimitDraft(e.target.value)}
              className="mt-1.5 min-h-[42px] w-full rounded-xl border border-[var(--line)] bg-[var(--surface-solid)] px-3 font-mono text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {LIMIT_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => applyLimit(preset)}
                  className={`min-h-[34px] rounded-lg px-3 font-mono text-[11px] font-bold transition-colors ${
                    dailyLimit === preset
                      ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                      : 'bg-white/75 text-[var(--ink)] hover:bg-white dark:bg-white/10 dark:hover:bg-white/20'
                  }`}
                >
                  {formatCompactRupiah(preset)}
                </button>
              ))}
              {dailyLimit > 0 && (
                <button
                  type="button"
                  onClick={() => applyLimit(0)}
                  className="min-h-[34px] rounded-lg px-2.5 text-[11px] font-semibold text-[var(--muted)] hover:text-rose-600"
                >
                  Hapus batas
                </button>
              )}
            </div>
          </div>

          <div>
            <label className="block font-bold text-[var(--ink)]">
              Tautan Aplikasi Executive Finansial
            </label>
            <input
              type="url"
              placeholder="https://keuangan-anda.vercel.app"
              value={urlDraft}
              onChange={(e) => setUrlDraft(e.target.value)}
              className="mt-1.5 min-h-[42px] w-full rounded-xl border border-[var(--line)] bg-[var(--surface-solid)] px-3 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
            />
            <p className="mt-1 text-[11px] text-[var(--muted)]">
              Dipakai oleh tombol <strong>Catat</strong> untuk langsung membuka aplikasi keuangan.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-3">
            {financeUser ? (
              <button
                type="button"
                onClick={disconnect}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-semibold text-rose-600 hover:bg-rose-500/10 dark:text-rose-300"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Putuskan akun</span>
              </button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2.5">
              {settingsNote && (
                <span className="text-[11px] font-medium text-[var(--muted)]">{settingsNote}</span>
              )}
              <button
                type="submit"
                className="min-h-[38px] rounded-xl bg-slate-900 px-4 text-xs font-bold text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100"
              >
                Simpan
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Not Connected State */}
      {authReady && !financeUser && (
        <div className="mt-4 flex flex-col gap-3 rounded-2xl bg-black/[0.025] p-5 dark:bg-white/[0.04]">
          <p className="text-xs leading-relaxed text-[var(--muted)]">
            Hubungkan akun Google yang sama dengan aplikasi{' '}
            <strong className="font-semibold text-[var(--ink)]">Executive Finansial</strong> untuk
            menampilkan ringkasan pengeluaran harian Anda secara otomatis (<em>read-only</em>).
          </p>
          <button
            type="button"
            disabled={isConnecting}
            onClick={connect}
            className="dash-spring inline-flex min-h-[44px] w-fit items-center gap-2 rounded-xl bg-slate-900 px-4 text-xs font-bold text-white shadow-sm hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100 active:scale-95 disabled:opacity-60"
          >
            <Link2 className="h-4 w-4" />
            <span>{isConnecting ? 'Menghubungkan...' : 'Hubungkan Akun Keuangan'}</span>
          </button>
        </div>
      )}

      {/* Error Box */}
      {errorMsg && (
        <div className="mt-3 rounded-2xl bg-rose-500/10 px-4 py-3 text-xs leading-relaxed text-rose-700 dark:text-rose-200">
          <p>{errorMsg}</p>
          {errorMsg.includes(FINANCE_PROJECT_ID) && (
            <a
              href={`https://console.firebase.google.com/project/${FINANCE_PROJECT_ID}/authentication/settings`}
              target="_blank"
              rel="noreferrer"
              className="mt-1.5 inline-block font-bold underline"
            >
              Buka Pengaturan Authorized Domains →
            </a>
          )}
        </div>
      )}

      {/* Loading State */}
      {financeUser && expenses === null && !errorMsg && (
        <div className="mt-4 space-y-3" aria-busy="true">
          <div className="h-32 animate-pulse rounded-3xl bg-black/[0.06] dark:bg-white/[0.06]" />
          <div className="h-24 animate-pulse rounded-2xl bg-black/[0.04] dark:bg-white/[0.04]" />
        </div>
      )}

      {/* Daily Expense View (swipe left/right to shift day) */}
      {financeUser && expenses !== null && (
        <div
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchCancel}
          style={{
            transform: dragOffset !== 0 ? `translateX(${dragOffset}px)` : undefined,
            transition: dragOffset === 0 ? 'transform 180ms cubic-bezier(0.16, 1, 0.3, 1)' : 'none',
          }}
          className="mt-4 space-y-5 touch-pan-y select-none"
        >
          {/* Matte Obsidian Neo-Bank Balance Card */}
          <div className="relative overflow-hidden rounded-[24px] bg-gradient-to-br from-[#111729] via-[#18203a] to-[#1e2948] p-5 text-white shadow-[0_18px_36px_-18px_rgba(15,23,42,0.55)] ring-1 ring-white/10">
            {/* Subtle ambient glow matched to budget state */}
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute -right-12 -top-14 h-44 w-44 rounded-full blur-3xl transition-colors duration-500 ${
                isOverLimit
                  ? 'bg-rose-500/35'
                  : isNearLimit
                    ? 'bg-amber-400/30'
                    : 'bg-emerald-400/22'
              }`}
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-16 -left-12 h-40 w-40 rounded-full bg-indigo-500/22 blur-3xl"
            />

            <div className="relative z-10 flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-medium text-slate-300/90">
                  Total keluar · {dayItems.length} transaksi
                </p>
                <div className="mt-1.5 flex items-baseline gap-1.5">
                  <span className="text-sm font-semibold text-slate-400">Rp</span>
                  <span className="font-mono text-3xl font-extrabold tracking-tight tabular-nums text-white sm:text-[34px]">
                    {hideNumbers ? '••••••' : formatRupiahNumber(dayTotal)}
                  </span>
                </div>
              </div>

              {/* Clean unboxed comparison indicator */}
              {avg7 > 0 && !hideNumbers && (
                <div className="shrink-0 text-right">
                  <p className="text-[10px] font-medium text-slate-400">vs rata-rata</p>
                  <p
                    className={`mt-0.5 inline-flex items-center gap-1 font-mono text-xs font-bold tabular-nums ${
                      dayTotal > avg7
                        ? 'text-rose-300'
                        : 'text-emerald-300'
                    }`}
                  >
                    {dayTotal > avg7 ? (
                      <TrendingUp className="h-3.5 w-3.5" />
                    ) : (
                      <TrendingDown className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {diffFromAvg > 0 ? `+${diffFromAvg}%` : `${diffFromAvg}%`}
                    </span>
                  </p>
                </div>
              )}
            </div>

            {/* Secondary 7-day strip */}
            <div className="relative z-10 mt-4 flex items-center justify-between gap-4 border-t border-white/10 pt-3 text-[11px]">
              <div>
                <span className="text-slate-400">7 hari terakhir</span>
                <p className="mt-0.5 font-mono font-bold tabular-nums text-slate-100">
                  {showMoney(total7, true)}
                </p>
              </div>
              <div className="text-right">
                <span className="text-slate-400">Rata-rata / hari</span>
                <p className="mt-0.5 font-mono font-bold tabular-nums text-slate-100">
                  {showMoney(avg7, true)}
                </p>
              </div>
            </div>

            {/* Daily budget meter (only when user set a limit) */}
            {dailyLimit > 0 && (
              <div className="relative z-10 mt-3.5">
                <div className="flex items-center justify-between gap-2 text-[11px] font-medium">
                  <span
                    className={`inline-flex items-center gap-1 ${
                      isOverLimit
                        ? 'text-rose-300'
                        : isNearLimit
                          ? 'text-amber-200'
                          : 'text-emerald-300'
                    }`}
                  >
                    {(isOverLimit || isNearLimit) && <AlertTriangle className="h-3.5 w-3.5" />}
                    {isOverLimit
                      ? `Lewat batas +${showMoney(dayTotal - dailyLimit, true)}`
                      : isNearLimit
                        ? `Mendekati batas (${Math.round(limitRatio * 100)}%)`
                        : `Sisa ${showMoney(dailyLimit - dayTotal, true)}`}
                  </span>
                  <span className="font-mono tabular-nums text-slate-300">
                    Batas {showMoney(dailyLimit, true)}
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/12">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      isOverLimit
                        ? 'bg-rose-400'
                        : isNearLimit
                          ? 'bg-amber-300'
                          : 'bg-emerald-400'
                    }`}
                    style={{ width: `${Math.min(100, Math.round(limitRatio * 100))}%` }}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Insight Section: Segmented Tabs (7 Hari | Kategori) */}
          <div>
            <div className="mb-3 flex items-center justify-between gap-2">
              <div
                role="tablist"
                aria-label="Tampilan analisis pengeluaran"
                className="inline-flex rounded-xl bg-black/[0.045] p-1 dark:bg-white/[0.07]"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={insightTab === 'trend'}
                  onClick={() => setInsightTab('trend')}
                  className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-lg px-3 text-[11px] font-bold whitespace-nowrap transition-all ${
                    insightTab === 'trend'
                      ? 'bg-[var(--surface-solid)] text-[var(--ink)] shadow-sm dark:bg-slate-800'
                      : 'text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <BarChart3 className="h-3.5 w-3.5" />
                  <span>7 Hari</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={insightTab === 'category'}
                  onClick={() => setInsightTab('category')}
                  className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-lg px-3 text-[11px] font-bold whitespace-nowrap transition-all ${
                    insightTab === 'category'
                      ? 'bg-[var(--surface-solid)] text-[var(--ink)] shadow-sm dark:bg-slate-800'
                      : 'text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <PieChart className="h-3.5 w-3.5" />
                  <span>Kategori</span>
                </button>
              </div>

              {onSelectDate && insightTab === 'trend' && (
                <span className="text-[10px] text-[var(--muted)]">Ketuk batang / geser</span>
              )}
            </div>

            {insightTab === 'trend' ? (
              <div className="relative pt-1">
                <div className="relative grid grid-cols-7 gap-1.5">
                  {/* Subtle dashed average reference line */}
                  {avgLinePct > 8 && (
                    <div
                      aria-hidden="true"
                      style={{ bottom: `calc(20px + ${Math.round((avgLinePct / 100) * 76)}px)` }}
                      className="pointer-events-none absolute inset-x-1 border-t border-dashed border-slate-400/45 dark:border-slate-500/45"
                    />
                  )}
                  {last7Days.map((d) => {
                    const isSelected = d.date === selectedDate;
                    const over = dailyLimit > 0 && d.total > dailyLimit;
                    const barHeightPx = d.total > 0 ? Math.max(10, Math.round((d.pct / 100) * 76)) : 4;
                    return (
                      <button
                        key={d.date}
                        type="button"
                        onClick={() => onSelectDate?.(d.date)}
                        title={`${formatDateId(d.date)}: ${showMoney(d.total)}`}
                        className="group flex flex-col items-center gap-1.5 rounded-xl py-1 transition-colors hover:bg-black/[0.03] dark:hover:bg-white/[0.05]"
                      >
                        <span
                          className={`font-mono text-[10px] tabular-nums transition-colors ${
                            isSelected
                              ? 'font-bold text-[var(--ink)]'
                              : 'font-medium text-[var(--muted)]'
                          }`}
                        >
                          {d.total > 0 ? showMoney(d.total, true) : '–'}
                        </span>
                        <div className="flex h-[76px] w-full items-end justify-center px-1">
                          <div
                            style={{ height: `${barHeightPx}px` }}
                            className={`w-full max-w-[26px] rounded-t-lg rounded-b-sm transition-all duration-300 ${
                              over
                                ? 'bg-gradient-to-t from-rose-600 to-rose-400'
                                : isSelected
                                  ? 'bg-slate-900 dark:bg-indigo-400'
                                  : d.total > 0
                                    ? 'bg-slate-300/80 group-hover:bg-slate-400 dark:bg-white/20 dark:group-hover:bg-white/35'
                                    : 'bg-black/[0.07] dark:bg-white/[0.08]'
                            }`}
                          />
                        </div>
                        <span
                          className={`text-[10px] leading-none tabular-nums ${
                            isSelected
                              ? 'font-extrabold text-[var(--ink)]'
                              : 'font-medium text-[var(--muted)]'
                          }`}
                        >
                          {d.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : categoryRows.length === 0 ? (
              <p className="py-6 text-center text-xs text-[var(--muted)]">
                Belum ada data kategori pada 7 hari ini.
              </p>
            ) : (
              <div className="space-y-3 py-1">
                {categoryRows.map((cat) => {
                  const visual = getCategoryVisual(cat.tag, cat.sampleTitle);
                  const CatIcon = visual.Icon;
                  return (
                    <div key={cat.tag} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${visual.tintClass}`}
                          >
                            <CatIcon className="h-3.5 w-3.5" />
                          </span>
                          <span className="truncate font-semibold text-[var(--ink)]">{cat.tag}</span>
                          <span className="shrink-0 text-[11px] text-[var(--muted)] tabular-nums">
                            · {cat.pct}%
                          </span>
                        </div>
                        <span className="shrink-0 font-mono text-xs font-bold tabular-nums text-[var(--ink)]">
                          {showMoney(cat.amount, true)}
                        </span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-black/[0.06] dark:bg-white/[0.08]">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${visual.barClass}`}
                          style={{ width: `${Math.max(cat.pct, 4)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Transaction List — clean hairline dividers, no boxy nesting */}
          <div className="border-t border-[var(--line)] pt-3">
            {dayItems.length === 0 ? (
              <div className="flex flex-col items-center gap-2.5 py-4 text-center">
                <p className="text-xs text-[var(--muted)]">
                  Belum ada pengeluaran pada {formatDateId(selectedDate)}.
                </p>
                {rawDocCount > 0 && skippedCount > 0 && expenses.length === 0 && (
                  <p className="text-[11px] text-amber-700 dark:text-amber-300">
                    Ditemukan {rawDocCount} catatan di server, tetapi format tanggal/nominal belum cocok.
                  </p>
                )}
                {latestTxDate && latestTxDate !== selectedDate && onSelectDate && (
                  <button
                    type="button"
                    onClick={() => onSelectDate(latestTxDate)}
                    className="dash-spring inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 text-xs font-bold text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100 active:scale-95"
                  >
                    <span>Lihat terbaru ({formatDateId(latestTxDate)})</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ) : (
              <div>
                <div className="divide-y divide-[var(--line)]">
                  {visibleItems.map((tx) => {
                    const visual = getCategoryVisual(tx.tag, tx.title);
                    const RowIcon = visual.Icon;
                    return (
                      <div
                        key={tx.id}
                        className="flex items-center justify-between gap-3 py-2.5 first:pt-1"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${visual.tintClass}`}
                          >
                            <RowIcon className="h-4 w-4" />
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-[13px] font-semibold text-[var(--ink)]">
                              {tx.title}
                            </p>
                            <p className="truncate text-[11px] text-[var(--muted)]">{tx.tag}</p>
                          </div>
                        </div>
                        <span className="shrink-0 font-mono text-[13px] font-bold tabular-nums text-[var(--ink)]">
                          −{showMoney(tx.amount)}
                        </span>
                      </div>
                    );
                  })}
                </div>
                {dayItems.length > (compact ? 3 : 5) && (
                  <button
                    type="button"
                    onClick={() => setExpanded((v) => !v)}
                    className="mt-1 inline-flex min-h-[38px] w-full items-center justify-center gap-1 rounded-xl text-xs font-bold text-[var(--muted)] transition-colors hover:bg-black/[0.03] hover:text-[var(--ink)] dark:hover:bg-white/[0.05]"
                  >
                    <span>{expanded ? 'Ringkas' : `Lihat semua (${dayItems.length})`}</span>
                    {expanded ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Quiet sync metadata footer + expandable diagnostic details */}
          <div className="space-y-1.5 border-t border-[var(--line)] pt-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[var(--muted)] tabular-nums">
              <span className="truncate">
                {financeUser.email || 'Terhubung'} · {rawDocCount} data
                {latestTxDate ? ` · terbaru ${formatDateId(latestTxDate)}` : ''}
              </span>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowDiag((v) => !v)}
                  className="font-semibold underline decoration-dotted hover:text-[var(--ink)]"
                >
                  {showDiag ? 'Tutup detail' : 'Detail sync'}
                </button>
                {lastSyncedAt && (
                  <span>
                    Sinkron{' '}
                    {new Date(lastSyncedAt).toLocaleTimeString('id-ID', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                )}
              </div>
            </div>

            {showDiag && diagnostics && (
              <div className="space-y-1 rounded-xl bg-black/[0.03] p-2.5 font-mono text-[10px] leading-relaxed text-[var(--muted)] dark:bg-white/[0.04]">
                <p>
                  Total dokumen: <strong className="text-[var(--ink)]">{diagnostics.rawDocCount}</strong>{' '}
                  · Pengeluaran: <strong className="text-[var(--ink)]">{diagnostics.parsedExpenseCount}</strong>{' '}
                  · Pemasukan: {diagnostics.incomeCount} · Transfer: {diagnostics.transferCount} ·
                  Dilewati: <strong className="text-[var(--ink)]">{diagnostics.skippedCount}</strong>
                </p>
                {diagnostics.newestDocSummary && (
                  <p className="break-all">Terbaru di server: {diagnostics.newestDocSummary}</p>
                )}
                {diagnostics.skippedSample && (
                  <p className="break-all text-amber-700 dark:text-amber-300">
                    Contoh dilewati: {diagnostics.skippedSample}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
