import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Eye,
  EyeOff,
  Link2,
  LogOut,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  connectFinanceAccount,
  disconnectFinanceAccount,
  FINANCE_PROJECT_ID,
  subscribeFinanceAuth,
  subscribeFinanceSummary,
  type FinanceSnapshot,
} from '../lib/finance';

function formatRupiah(value: number): string {
  const abs = Math.abs(Math.round(value));
  const formatted = new Intl.NumberFormat('id-ID').format(abs);
  return `${value < 0 ? '-' : ''}Rp ${formatted}`;
}

function formatCompactRupiah(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1_000_000_000) return `${sign}Rp ${(abs / 1_000_000_000).toFixed(1)}M`;
  if (abs >= 1_000_000) return `${sign}Rp ${(abs / 1_000_000).toFixed(1)}jt`;
  if (abs >= 1_000) return `${sign}Rp ${Math.round(abs / 1_000)}rb`;
  return `${sign}Rp ${Math.round(abs)}`;
}

export function FinanceSummaryCard({ compact = false }: { compact?: boolean }) {
  const [financeUser, setFinanceUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [snapshot, setSnapshot] = useState<FinanceSnapshot | null>(null);
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>('');
  const [isConnecting, setIsConnecting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [hideNumbers, setHideNumbers] = useState<boolean>(() => {
    try {
      return localStorage.getItem('jaga_finance_hide') === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const unsub = subscribeFinanceAuth((u) => {
      setFinanceUser(u);
      setAuthReady(true);
      if (!u) {
        setSnapshot(null);
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!financeUser) return;
    setErrorMsg(null);
    const unsub = subscribeFinanceSummary(
      financeUser.uid,
      (data) => {
        setSnapshot(data);
        setSelectedMonthKey((prev) =>
          prev && data.months.some((m) => m.key === prev)
            ? prev
            : data.months[data.months.length - 1]?.key || ''
        );
      },
      (msg) => setErrorMsg(msg)
    );
    return () => unsub();
  }, [financeUser]);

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

  const handleConnect = async () => {
    setIsConnecting(true);
    setErrorMsg(null);
    try {
      await connectFinanceAccount();
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/unauthorized-domain') {
        setErrorMsg(
          `Domain "${window.location.hostname}" belum diizinkan di Firebase project ${FINANCE_PROJECT_ID} → Authentication → Settings → Authorized domains.`
        );
      } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setErrorMsg('Koneksi akun keuangan dibatalkan.');
      } else {
        setErrorMsg(`Gagal menghubungkan akun keuangan (${code || 'unknown'}).`);
      }
    } finally {
      setIsConnecting(false);
    }
  };

  const handleDisconnect = async () => {
    await disconnectFinanceAccount();
    setSnapshot(null);
    setSelectedMonthKey('');
    setErrorMsg(null);
  };

  const months = snapshot?.months || [];
  const activeIdx = months.findIndex((m) => m.key === selectedMonthKey);
  const activeMonth = activeIdx >= 0 ? months[activeIdx] : months[months.length - 1] || null;
  const prevMonth = activeIdx > 0 ? months[activeIdx - 1] : null;
  const delta = activeMonth && prevMonth ? activeMonth.netWorth - prevMonth.netWorth : null;
  const marginPct =
    activeMonth && activeMonth.inflow > 0
      ? ((activeMonth.inflow - activeMonth.outflow) / activeMonth.inflow) * 100
      : 0;

  const balanceEntries = useMemo(() => {
    if (!activeMonth || !snapshot) return [];
    return Object.entries(activeMonth.balances)
      .filter(([, val]) => Number.isFinite(val))
      .map(([id, val]) => ({
        id,
        name: snapshot.accountNames[id] || id,
        val,
      }))
      .sort((a, b) => b.val - a.val);
  }, [activeMonth, snapshot]);

  const sparkline = useMemo(() => {
    if (months.length < 2) return null;
    const recent = months.slice(-6);
    const vals = recent.map((m) => m.netWorth);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const span = max - min || 1;
    const w = 240;
    const h = 42;
    const pts = recent.map((m, i) => {
      const x = (i / (recent.length - 1)) * w;
      const y = h - 4 - ((m.netWorth - min) / span) * (h - 8);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    return { d: `M ${pts.join(' L ')}`, w, h };
  }, [months]);

  const showMoney = (val: number, short = false) => {
    if (hideNumbers) return 'Rp ••••••';
    return short ? formatCompactRupiah(val) : formatRupiah(val);
  };

  return (
    <section
      aria-label="Ringkasan Executive Finansial"
      className="dash-enter glass-card flex flex-col justify-between rounded-[28px] p-5 sm:p-6"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 via-teal-600 to-cyan-700 text-white shadow-md ring-1 ring-white/30">
            <Wallet className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-extrabold tracking-tight text-[var(--ink)]">
              Executive Finansial
            </h2>
            <p className="text-xs font-medium text-[var(--muted)]">
              {financeUser
                ? `Terhubung · ${financeUser.email || 'Akun Google'}`
                : 'Ringkasan saldo & arus kas langsung'}
            </p>
          </div>
        </div>

        {financeUser && (
          <div className="flex items-center gap-1.5">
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
              onClick={handleDisconnect}
              aria-label="Putuskan koneksi keuangan"
              title="Putuskan koneksi"
              className="dash-spring flex h-9 w-9 items-center justify-center rounded-xl bg-white/60 text-[var(--muted)] hover:bg-rose-500/15 hover:text-rose-600 dark:bg-white/10 dark:hover:bg-rose-500/20 dark:hover:text-rose-300 active:scale-90"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      {/* Not Connected State */}
      {authReady && !financeUser && (
        <div className="mt-4 flex flex-col gap-3 rounded-[22px] border border-dashed border-[var(--line)] bg-white/45 p-4 dark:bg-white/[0.04]">
          <p className="text-xs leading-relaxed text-[var(--muted)]">
            Hubungkan akun Google yang sama dengan aplikasi{' '}
            <strong className="font-semibold text-[var(--ink)]">Executive Finansial</strong> untuk
            menampilkan saldo bersih, pemasukan, pengeluaran, dan saldo rekening secara real-time.
            Data hanya dibaca (<em>read-only</em>).
          </p>
          <button
            type="button"
            disabled={isConnecting}
            onClick={handleConnect}
            className="dash-spring inline-flex min-h-[42px] w-fit items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-4 text-xs font-bold text-white shadow-sm hover:from-emerald-500 hover:to-teal-500 active:scale-95 disabled:opacity-60"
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

      {/* Connected Empty / Loading State */}
      {financeUser && !activeMonth && !errorMsg && (
        <p className="mt-4 text-xs text-[var(--muted)]">
          {snapshot === null
            ? 'Memuat ringkasan keuangan...'
            : 'Belum ada data bulan tersimpan di akun Executive Finansial ini.'}
        </p>
      )}

      {/* Connected Data View */}
      {financeUser && activeMonth && (
        <div className="mt-4 space-y-3.5">
          {/* Month selector */}
          {months.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {months.slice(-5).map((m) => (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => setSelectedMonthKey(m.key)}
                  className={`rounded-xl px-2.5 py-1 text-[11px] font-bold transition-colors ${
                    m.key === activeMonth.key
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'bg-white/55 text-[var(--muted)] hover:bg-white dark:bg-white/10 dark:text-[var(--muted)] dark:hover:bg-white/20'
                  }`}
                >
                  {m.shortLabel}
                </button>
              ))}
            </div>
          )}

          {/* Hero Net Worth */}
          <div className="overflow-hidden rounded-[22px] bg-gradient-to-br from-emerald-600 via-teal-600 to-cyan-700 p-4 text-white shadow-[0_14px_34px_-16px_rgba(13,148,136,0.52)]">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[11px] font-semibold text-emerald-100">
                  Total Kekayaan Bersih · {activeMonth.label}
                </p>
                <p className="mt-1 font-mono text-2xl font-bold tracking-tight tabular-nums sm:text-[26px]">
                  {showMoney(activeMonth.netWorth)}
                </p>
                {delta !== null && (
                  <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-50/90">
                    <TrendingUp className="h-3.5 w-3.5" />
                    <span>
                      {delta >= 0 ? '+' : ''}
                      {showMoney(delta, true)} dari {prevMonth?.shortLabel}
                    </span>
                  </p>
                )}
              </div>
              {sparkline && (
                <svg
                  width={sparkline.w}
                  height={sparkline.h}
                  viewBox={`0 0 ${sparkline.w} ${sparkline.h}`}
                  className="hidden h-10 w-28 shrink-0 opacity-85 sm:block"
                  aria-hidden="true"
                >
                  <path
                    d={sparkline.d}
                    fill="none"
                    stroke="rgba(255,255,255,0.9)"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              )}
            </div>
          </div>

          {/* Inflow / Outflow / Margin */}
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-2xl border border-[var(--line)] bg-white/50 p-2.5 dark:bg-white/[0.04]">
              <div className="flex items-center gap-1 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                <ArrowUpRight className="h-3.5 w-3.5" />
                <span>Masuk</span>
              </div>
              <p className="mt-1 truncate font-mono text-xs font-bold tabular-nums text-[var(--ink)]">
                {showMoney(activeMonth.inflow, true)}
              </p>
            </div>
            <div className="rounded-2xl border border-[var(--line)] bg-white/50 p-2.5 dark:bg-white/[0.04]">
              <div className="flex items-center gap-1 text-[10px] font-semibold text-rose-600 dark:text-rose-300">
                <ArrowDownRight className="h-3.5 w-3.5" />
                <span>Keluar</span>
              </div>
              <p className="mt-1 truncate font-mono text-xs font-bold tabular-nums text-[var(--ink)]">
                {showMoney(activeMonth.outflow, true)}
              </p>
            </div>
            <div className="rounded-2xl border border-[var(--line)] bg-white/50 p-2.5 dark:bg-white/[0.04]">
              <div className="text-[10px] font-semibold text-[var(--muted)]">Margin</div>
              <p
                className={`mt-1 font-mono text-xs font-bold tabular-nums ${
                  marginPct >= 0
                    ? 'text-emerald-700 dark:text-emerald-300'
                    : 'text-rose-600 dark:text-rose-300'
                }`}
              >
                {hideNumbers ? '••%' : `${marginPct.toFixed(1)}%`}
              </p>
            </div>
          </div>

          {/* Account Balances */}
          {!compact && balanceEntries.length > 0 && (
            <div className="grid grid-cols-2 gap-2">
              {balanceEntries.slice(0, 6).map((acc) => (
                <div
                  key={acc.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-[var(--line)] bg-white/45 px-3 py-2 text-xs dark:bg-white/[0.035]"
                >
                  <span className="truncate font-semibold text-[var(--muted)]">{acc.name}</span>
                  <span className="shrink-0 font-mono font-bold tabular-nums text-[var(--ink)]">
                    {showMoney(acc.val, true)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
