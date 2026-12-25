import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Eye, EyeOff, Link2, LogOut, ReceiptText } from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  connectFinanceAccount,
  disconnectFinanceAccount,
  FINANCE_PROJECT_ID,
  subscribeDailyExpenses,
  subscribeFinanceAuth,
  type FinanceExpenseTx,
} from '../lib/finance';
import { formatDateId, shiftDateDays } from '../lib/storage';

const SHORT_DAYS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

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

export function FinanceSummaryCard({
  selectedDate,
  compact = false,
}: {
  selectedDate: string;
  compact?: boolean;
}) {
  const [financeUser, setFinanceUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [expenses, setExpenses] = useState<FinanceExpenseTx[] | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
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
      if (!u) setExpenses(null);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!financeUser) return;
    setErrorMsg(null);
    const unsub = subscribeDailyExpenses(
      financeUser.uid,
      (list) => setExpenses(list),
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
    setExpenses(null);
    setErrorMsg(null);
  };

  const { dayItems, dayTotal, last7Days, avg7 } = useMemo(() => {
    const all = expenses || [];
    const byDate: Record<string, number> = {};
    for (const tx of all) {
      byDate[tx.date] = (byDate[tx.date] || 0) + tx.amount;
    }

    const items = all.filter((tx) => tx.date === selectedDate);
    const total = byDate[selectedDate] || 0;

    const days = Array.from({ length: 7 }, (_, i) => {
      const d = shiftDateDays(selectedDate, i - 6);
      return { date: d, label: getShortDayLabel(d), total: byDate[d] || 0 };
    });
    const maxVal = Math.max(...days.map((x) => x.total), 1);
    const total7 = days.reduce((sum, x) => sum + x.total, 0);

    return {
      dayItems: items,
      dayTotal: total,
      last7Days: days.map((x) => ({ ...x, pct: Math.round((x.total / maxVal) * 100) })),
      avg7: total7 / 7,
    };
  }, [expenses, selectedDate]);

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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-rose-500 via-orange-500 to-amber-500 text-white shadow-md ring-1 ring-white/30">
            <ReceiptText className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-extrabold tracking-tight text-[var(--ink)]">
              Pengeluaran Harian
            </h2>
            <p className="text-xs font-medium text-[var(--muted)]">{formatDateId(selectedDate)}</p>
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
            menampilkan ringkasan pengeluaran harian Anda di sini (<em>read-only</em>).
          </p>
          <button
            type="button"
            disabled={isConnecting}
            onClick={handleConnect}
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

      {/* Daily Expense View */}
      {financeUser && expenses !== null && (
        <div className="mt-4 space-y-4">
          {/* Today's total */}
          <div className="flex flex-wrap items-end justify-between gap-2 rounded-[22px] bg-gradient-to-br from-rose-500 via-orange-500 to-amber-500 p-4 text-white shadow-[0_14px_34px_-16px_rgba(244,63,94,0.48)]">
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

          {/* 7-day capsule chart */}
          <div className="grid grid-cols-7 gap-2 rounded-2xl border border-[var(--line)] bg-white/45 px-3 py-3 dark:bg-white/[0.035]">
            {last7Days.map((d) => {
              const isSelected = d.date === selectedDate;
              return (
                <div key={d.date} className="flex flex-col items-center gap-1.5">
                  <span className="font-mono text-[10px] font-semibold tabular-nums text-[var(--muted)]">
                    {d.total > 0 ? showMoney(d.total, true) : '-'}
                  </span>
                  <div className="flex h-14 w-3 items-end overflow-hidden rounded-full bg-black/[0.06] dark:bg-white/[0.08]">
                    <div
                      className={`w-full rounded-full transition-all duration-300 ${
                        isSelected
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
                </div>
              );
            })}
          </div>

          {/* Transaction list for selected date */}
          {dayItems.length === 0 ? (
            <p className="rounded-2xl border border-[var(--line)] bg-white/40 px-3.5 py-3 text-center text-xs text-[var(--muted)] dark:bg-white/[0.03]">
              Belum ada pengeluaran tercatat pada tanggal ini.
            </p>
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
        </div>
      )}
    </section>
  );
}
