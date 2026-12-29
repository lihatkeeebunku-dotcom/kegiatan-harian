import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ExternalLink,
  Eye,
  EyeOff,
  Link2,
  LogOut,
  ReceiptText,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import { FINANCE_PROJECT_ID } from '../lib/finance';
import { formatDateId, shiftDateDays } from '../lib/storage';
import type { FinanceExpensesState } from '../hooks/useFinanceExpenses';

const SHORT_DAYS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const LIMIT_PRESETS = [50_000, 100_000, 150_000, 250_000];
const LIMIT_STORAGE_KEY = 'jaga_finance_daily_limit';
const APP_URL_STORAGE_KEY = 'jaga_finance_app_url';

function formatRupiah(value: number): string {
  return `Rp ${new Intl.NumberFormat('id-ID').format(Math.round(Math.abs(value)))}`;
}

function formatCompactRupiah(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${(abs / 1_000_000).toFixed(1)}jt`;
  if (abs >= 1_000) return `${Math.round(abs / 1_000)}rb`;
  return `${Math.round(abs)}`;
}

function getShortDayLabel(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  return SHORT_DAYS[dt.getUTCDay()];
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

  const { dayItems, dayTotal, last7Days, avg7, latestTxDate } = useMemo(() => {
    const all = expenses || [];
    const byDate: Record<string, number> = {};
    let latest = '';
    for (const tx of all) {
      byDate[tx.date] = (byDate[tx.date] || 0) + tx.amount;
      if (tx.date > latest) latest = tx.date;
    }

    const items = all.filter((tx) => tx.date === selectedDate);
    const total = byDate[selectedDate] || 0;

    const days = Array.from({ length: 7 }, (_, i) => {
      const d = shiftDateDays(selectedDate, i - 6);
      return { date: d, label: getShortDayLabel(d), total: byDate[d] || 0 };
    });
    const maxVal = Math.max(...days.map((x) => x.total), dailyLimit > 0 ? dailyLimit : 0, 1);
    const total7 = days.reduce((sum, x) => sum + x.total, 0);

    return {
      dayItems: items,
      dayTotal: total,
      last7Days: days.map((x) => ({ ...x, pct: Math.round((x.total / maxVal) * 100) })),
      avg7: total7 / 7,
      latestTxDate: latest,
    };
  }, [expenses, selectedDate, dailyLimit]);

  const limitRatio = dailyLimit > 0 ? dayTotal / dailyLimit : 0;
  const isOverLimit = dailyLimit > 0 && dayTotal > dailyLimit;
  const isNearLimit = dailyLimit > 0 && !isOverLimit && limitRatio >= 0.8;

  const heroGradient = isOverLimit
    ? 'bg-gradient-to-br from-rose-600 via-red-600 to-rose-700 shadow-[0_14px_34px_-16px_rgba(225,29,72,0.62)]'
    : isNearLimit
      ? 'bg-gradient-to-br from-amber-500 via-orange-500 to-rose-500 shadow-[0_14px_34px_-16px_rgba(245,158,11,0.52)]'
      : 'bg-gradient-to-br from-rose-500 via-orange-500 to-amber-500 shadow-[0_14px_34px_-16px_rgba(244,63,94,0.48)]';

  const visibleItems = expanded ? dayItems : dayItems.slice(0, compact ? 2 : 4);
  const showMoney = (val: number, short = false) => {
    if (hideNumbers) return short ? '•••' : 'Rp ••••••';
    return short ? formatCompactRupiah(val) : formatRupiah(val);
  };

  return (
    <section
      aria-label="Pengeluaran Harian"
      className="dash-enter glass-card flex flex-col justify-between rounded-[28px] p-5 sm:p-6"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-rose-500 via-orange-500 to-amber-500 text-white shadow-md ring-1 ring-white/30">
            <ReceiptText className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-extrabold tracking-tight text-[var(--ink)]">
              Pengeluaran Harian
            </h2>
            {onSelectDate ? (
              <div className="mt-0.5 flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => shiftDay(-1)}
                  aria-label="Hari sebelumnya"
                  className="flex h-6 w-6 items-center justify-center rounded-lg bg-white/60 text-[var(--muted)] hover:bg-white hover:text-[var(--ink)] dark:bg-white/10 dark:hover:bg-white/20 active:scale-90"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <span className="min-w-[82px] text-center text-xs font-semibold text-[var(--muted)]">
                  {formatDateId(selectedDate)}
                </span>
                <button
                  type="button"
                  onClick={() => shiftDay(1)}
                  aria-label="Hari berikutnya"
                  className="flex h-6 w-6 items-center justify-center rounded-lg bg-white/60 text-[var(--muted)] hover:bg-white hover:text-[var(--ink)] dark:bg-white/10 dark:hover:bg-white/20 active:scale-90"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <p className="text-xs font-medium text-[var(--muted)]">{formatDateId(selectedDate)}</p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {financeAppUrl ? (
            <a
              href={financeAppUrl}
              target="_blank"
              rel="noopener noreferrer"
              title="Catat transaksi di Executive Finansial"
              className="dash-spring inline-flex h-9 items-center gap-1 rounded-xl bg-white/65 px-2.5 text-[11px] font-bold text-[var(--ink)] hover:bg-white dark:bg-white/10 dark:hover:bg-white/20 active:scale-95"
            >
              <span>Catat</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          ) : (
            <button
              type="button"
              onClick={() => setShowSettings(true)}
              title="Atur tautan cepat Executive Finansial"
              className="dash-spring inline-flex h-9 items-center gap-1 rounded-xl bg-white/65 px-2.5 text-[11px] font-bold text-[var(--muted)] hover:bg-white hover:text-[var(--ink)] dark:bg-white/10 dark:hover:bg-white/20 active:scale-95"
            >
              <span>Catat</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </button>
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
            title="Batas harian & tautan"
            className={`dash-spring flex h-9 w-9 items-center justify-center rounded-xl active:scale-90 ${
              showSettings
                ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                : 'bg-white/60 text-[var(--ink)] hover:bg-white dark:bg-white/10 dark:hover:bg-white/20'
            }`}
          >
            <SlidersHorizontal className="h-4 w-4" />
          </button>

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
                className="dash-spring flex h-9 w-9 items-center justify-center rounded-xl bg-white/60 text-[var(--ink)] hover:bg-white disabled:opacity-50 dark:bg-white/10 dark:hover:bg-white/20 active:scale-90"
              >
                <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={togglePrivacy}
                aria-label={hideNumbers ? 'Tampilkan nominal' : 'Sembunyikan nominal'}
                className="dash-spring flex h-9 w-9 items-center justify-center rounded-xl bg-white/60 text-[var(--ink)] hover:bg-white dark:bg-white/10 dark:hover:bg-white/20 active:scale-90"
              >
                {hideNumbers ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={disconnect}
                aria-label="Putuskan koneksi keuangan"
                title="Putuskan koneksi"
                className="dash-spring flex h-9 w-9 items-center justify-center rounded-xl bg-white/60 text-[var(--muted)] hover:bg-rose-500/15 hover:text-rose-600 dark:bg-white/10 dark:hover:bg-rose-500/20 dark:hover:text-rose-300 active:scale-90"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Inline Settings: Daily Limit & Quick Link */}
      {showSettings && (
        <form
          onSubmit={saveSettings}
          className="mt-3 space-y-3 rounded-2xl border border-[var(--line)] bg-white/60 p-3.5 text-xs dark:bg-white/[0.05]"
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
              className="mt-1 min-h-[38px] w-full rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3 font-mono text-xs text-[var(--ink)]"
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {LIMIT_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => applyLimit(preset)}
                  className={`rounded-lg px-2.5 py-1 font-mono text-[11px] font-bold transition-colors ${
                    dailyLimit === preset
                      ? 'bg-rose-500 text-white'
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
                  className="rounded-lg bg-white/60 px-2.5 py-1 text-[11px] font-semibold text-[var(--muted)] hover:text-rose-600 dark:bg-white/10"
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
              className="mt-1 min-h-[38px] w-full rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3 text-xs text-[var(--ink)]"
            />
            <p className="mt-1 text-[11px] text-[var(--muted)]">
              Dipakai oleh tombol <strong>Catat</strong> untuk langsung membuka aplikasi keuangan.
            </p>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-[var(--muted)]">{settingsNote}</span>
            <button
              type="submit"
              className="min-h-[34px] rounded-xl bg-[var(--accent)] px-3.5 text-[11px] font-bold text-[var(--on-accent)] hover:bg-[var(--accent-hover)]"
            >
              Simpan
            </button>
          </div>
        </form>
      )}

      {/* Not Connected State */}
      {authReady && !financeUser && (
        <div className="mt-4 flex flex-col gap-3 rounded-[22px] border border-dashed border-[var(--line)] bg-white/45 p-4 dark:bg-white/[0.04]">
          <p className="text-xs leading-relaxed text-[var(--muted)]">
            Hubungkan akun Google yang sama dengan aplikasi{' '}
            <strong className="font-semibold text-[var(--ink)]">Executive Finansial</strong> untuk
            menampilkan ringkasan pengeluaran harian Anda di sini (<em>read-only</em>).
          </p>
          <button
            type="button"
            disabled={isConnecting}
            onClick={connect}
            className="dash-spring inline-flex min-h-[42px] w-fit items-center gap-2 rounded-xl bg-gradient-to-r from-rose-500 to-orange-500 px-4 text-xs font-bold text-white shadow-sm hover:from-rose-400 hover:to-orange-400 active:scale-95 disabled:opacity-60"
          >
            <Link2 className="h-4 w-4" />
            <span>{isConnecting ? 'Menghubungkan...' : 'Hubungkan Akun Keuangan'}</span>
          </button>
        </div>
      )}

      {/* Error Box */}
      {errorMsg && (
        <div className="mt-3 rounded-2xl border border-rose-300/60 bg-rose-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-rose-700 dark:border-rose-400/30 dark:text-rose-200">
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
        <p className="mt-4 text-xs text-[var(--muted)]">Memuat pengeluaran harian...</p>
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
            transition: dragOffset === 0 ? 'transform 180ms ease-out' : 'none',
          }}
          className="mt-4 space-y-4 touch-pan-y select-none"
        >
          {/* Today's total + Daily Limit Meter */}
          <div className={`rounded-[22px] p-4 text-white transition-all ${heroGradient}`}>
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <p className="text-[11px] font-semibold text-rose-50/90">
                  Total keluar · {dayItems.length} transaksi
                </p>
                <p className="mt-1 font-mono text-2xl font-bold tracking-tight tabular-nums sm:text-[26px]">
                  {showMoney(dayTotal)}
                </p>
              </div>
              <div className="text-right">
                <p className="text-[10px] font-semibold text-rose-50/85">Rata-rata 7 hari</p>
                <p className="font-mono text-xs font-bold tabular-nums text-white">
                  {showMoney(avg7, true)}/hari
                </p>
              </div>
            </div>

            {dailyLimit > 0 && (
              <div className="mt-3 border-t border-white/20 pt-2.5">
                <div className="flex items-center justify-between gap-2 text-[11px] font-semibold">
                  <span className="inline-flex items-center gap-1">
                    {(isOverLimit || isNearLimit) && <AlertTriangle className="h-3.5 w-3.5" />}
                    {isOverLimit
                      ? `Melewati batas +${showMoney(dayTotal - dailyLimit, true)}`
                      : isNearLimit
                        ? `Mendekati batas (${Math.round(limitRatio * 100)}%)`
                        : `Sisa ${showMoney(dailyLimit - dayTotal, true)}`}
                  </span>
                  <span className="font-mono tabular-nums text-white/90">
                    Batas {showMoney(dailyLimit, true)}
                  </span>
                </div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-white/25">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      isOverLimit ? 'bg-white' : isNearLimit ? 'bg-amber-200' : 'bg-emerald-200'
                    }`}
                    style={{ width: `${Math.min(100, Math.round(limitRatio * 100))}%` }}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Clickable 7-day capsule chart */}
          <div className="rounded-2xl border border-[var(--line)] bg-white/45 px-3 py-3 dark:bg-white/[0.035]">
            <div className="grid grid-cols-7 gap-1.5">
              {last7Days.map((d) => {
                const isSelected = d.date === selectedDate;
                const over = dailyLimit > 0 && d.total > dailyLimit;
                return (
                  <button
                    key={d.date}
                    type="button"
                    onClick={() => onSelectDate?.(d.date)}
                    title={`${formatDateId(d.date)}: ${showMoney(d.total)}`}
                    className={`flex flex-col items-center gap-1.5 rounded-xl py-1.5 transition-colors ${
                      isSelected
                        ? 'bg-rose-500/10 dark:bg-rose-400/15'
                        : 'hover:bg-white/70 dark:hover:bg-white/10'
                    }`}
                  >
                    <span className="font-mono text-[10px] font-semibold tabular-nums text-[var(--muted)]">
                      {d.total > 0 ? showMoney(d.total, true) : '-'}
                    </span>
                    <div className="flex h-14 w-3 items-end overflow-hidden rounded-full bg-black/[0.06] dark:bg-white/[0.08]">
                      <div
                        className={`w-full rounded-full transition-all duration-300 ${
                          over
                            ? 'bg-gradient-to-t from-red-600 to-rose-400'
                            : isSelected
                              ? 'bg-gradient-to-t from-rose-500 to-orange-400'
                              : d.total > 0
                                ? 'bg-rose-400/55 dark:bg-rose-400/45'
                                : 'bg-transparent'
                        }`}
                        style={{ height: d.total > 0 ? `${Math.max(d.pct, 16)}%` : '0%' }}
                      />
                    </div>
                    <span
                      className={`text-[10px] font-bold ${
                        isSelected ? 'text-rose-600 dark:text-rose-300' : 'text-[var(--muted)]'
                      }`}
                    >
                      {d.label}
                    </span>
                  </button>
                );
              })}
            </div>
            {onSelectDate && (
              <p className="mt-1.5 text-center text-[10px] text-[var(--muted)]">
                Geser kiri/kanan atau ketuk batang hari untuk pindah tanggal
              </p>
            )}
          </div>

          {/* Transaction list for selected date */}
          {dayItems.length === 0 ? (
            <div className="space-y-2 rounded-2xl border border-[var(--line)] bg-white/40 px-3.5 py-3 text-center text-xs text-[var(--muted)] dark:bg-white/[0.03]">
              <p>Belum ada pengeluaran tercatat pada tanggal ini.</p>
              {rawDocCount > 0 && skippedCount > 0 && expenses.length === 0 && (
                <p className="text-[11px] text-amber-700 dark:text-amber-300">
                  Ditemukan {rawDocCount} catatan di server, tetapi format tanggal/nominal belum cocok.
                </p>
              )}
              {latestTxDate && latestTxDate !== selectedDate && onSelectDate && (
                <button
                  type="button"
                  onClick={() => onSelectDate(latestTxDate)}
                  className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent)]/12 px-2.5 py-1 text-[11px] font-bold text-[var(--accent)] hover:bg-[var(--accent)]/20"
                >
                  Lihat terbaru ({formatDateId(latestTxDate)})
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-1.5">
              {visibleItems.map((tx) => (
                <div
                  key={tx.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[var(--line)] bg-white/50 px-3 py-2 text-xs dark:bg-white/[0.04]"
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-[var(--ink)]">{tx.title}</p>
                    <p className="text-[11px] text-[var(--muted)]">{tx.tag}</p>
                  </div>
                  <span className="shrink-0 font-mono font-bold tabular-nums text-rose-600 dark:text-rose-300">
                    -{showMoney(tx.amount)}
                  </span>
                </div>
              ))}
              {dayItems.length > (compact ? 2 : 4) && (
                <button
                  type="button"
                  onClick={() => setExpanded((v) => !v)}
                  className="inline-flex w-full items-center justify-center gap-1 rounded-xl py-1.5 text-xs font-bold text-[var(--muted)] hover:text-[var(--ink)]"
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
          {/* Compact mobile-visible sync confirmation */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[10px] text-[var(--muted)] tabular-nums">
              <span className="truncate">
                {financeUser.email || 'Terhubung'} · {rawDocCount} data
                {latestTxDate ? ` · terbaru ${formatDateId(latestTxDate)}` : ''}
              </span>
              <div className="flex items-center gap-2">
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
              <div className="space-y-1 rounded-xl border border-[var(--line)] bg-white/50 p-2.5 font-mono text-[10px] leading-relaxed text-[var(--muted)] dark:bg-white/[0.04]">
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
