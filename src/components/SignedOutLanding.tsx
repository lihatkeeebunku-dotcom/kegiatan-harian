import { Cloud, LayoutGrid, Moon, Sparkles, Sun, Timer } from 'lucide-react';
import { PWAInstallButton } from './PWAControls';
import { BrandLogo } from './BrandLogo';

interface SignedOutLandingProps {
  onSignIn: () => void;
  isSigningIn: boolean;
  notice: string | null;
  isDark: boolean;
  onToggleTheme: () => void;
}

export function SignedOutLanding({
  onSignIn,
  isSigningIn,
  notice,
  isDark,
  onToggleTheme,
}: SignedOutLandingProps) {
  return (
    <div className="aurora-canvas min-h-screen text-[var(--ink)] flex flex-col">
      <div className="nerazzurri-ribbon w-full" aria-hidden="true" />
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-6 px-6 py-5">
        <div className="flex items-center gap-3 shrink-0">
          <BrandLogo size={36} />
          <span className="text-lg font-extrabold tracking-tight text-[var(--ink)] whitespace-nowrap">
            Jaga Harian
          </span>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <PWAInstallButton />
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isDark ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] transition-colors hover:bg-[var(--surface-soft)]"
          >
            {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 items-center px-6 py-8 md:py-16">
        <div className="grid w-full items-center gap-12 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <h1
              className="text-4xl font-extrabold tracking-tight text-[var(--ink)] sm:text-5xl lg:text-[56px] lg:leading-[1.08]"
              style={{ textWrap: 'balance' }}
            >
              Atur tugas harian, shift kerja, sholat, dan latihan di satu ruang tenang.
            </h1>
            <p className="mt-5 max-w-2xl text-base leading-relaxed text-[var(--muted)] sm:text-lg">
              Masuk dengan akun Google Anda untuk mencadangkan jadwal shift, partner jaga, tugas
              harian, serta pengaturan sholat lintas perangkat dengan aman.
            </p>

            <div className="mt-8 flex flex-col items-start gap-4 sm:flex-row sm:items-center">
              <button
                type="button"
                className="gsi-material-button"
                onClick={onSignIn}
                disabled={isSigningIn}
              >
                <span className="gsi-material-button-icon" aria-hidden="true">
                  <svg viewBox="0 0 48 48" width="20" height="20">
                    <path
                      fill="#EA4335"
                      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                    />
                    <path
                      fill="#4285F4"
                      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                    />
                    <path
                      fill="#34A853"
                      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                    />
                  </svg>
                </span>
                <span>{isSigningIn ? 'Menghubungkan...' : 'Sign in with Google'}</span>
              </button>
              <span className="text-xs text-[var(--muted)]">
                Sinkronisasi otomatis · Data pribadi Anda tetap aman
              </span>
            </div>

            {notice && (
              <p
                role="alert"
                className="mt-4 max-w-md rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
              >
                {notice}
              </p>
            )}
          </div>

          <div className="lg:col-span-5">
            <div className="overflow-hidden rounded-3xl border border-[var(--line)] bg-[var(--surface)] shadow-lg shadow-[#012E7A]/10">
              <div className="nerazzurri-stripes-hero flex items-center gap-3.5 border-b border-[#D4AF37]/35 px-6 py-4 text-white">
                <BrandLogo size={42} roundedClass="rounded-xl" />
                <div className="min-w-0">
                  <p className="text-sm font-extrabold tracking-tight text-white">Jaga Harian</p>
                  <p className="text-[11px] text-white/80">
                    Shift · Sholat · Tugas · Latihan
                  </p>
                </div>
              </div>
              <div className="divide-y divide-[var(--line)] p-6">
              <div className="flex items-start gap-4 pb-5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-soft)] text-[var(--accent)]">
                  <Cloud className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-[var(--ink)]">
                    Sinkronisasi antar perangkat
                  </h2>
                  <p className="mt-1 text-sm text-[var(--muted)]">
                    Semua tugas harian, jadwal shift kerja, partner jaga, dan progres latihan
                    tersimpan otomatis dan bisa dibuka dari perangkat mana saja.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-4 py-5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-soft)] text-[var(--accent)]">
                  <Sparkles className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-[var(--ink)]">
                    Pengingat otomatis AI
                  </h2>
                  <p className="mt-1 text-sm text-[var(--muted)]">
                    Tulis tugas dengan kalimat sehari-hari. AI menentukan prioritas dan waktu
                    pengingat yang tidak bentrok dengan shift atau jadwal sholat.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-4 py-5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-soft)] text-[var(--accent)]">
                  <LayoutGrid className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-[var(--ink)]">
                    Widget layar utama interaktif
                  </h2>
                  <p className="mt-1 text-sm text-[var(--muted)]">
                    Atur urutan widget ringkasan sesuai kebutuhan Anda, centang tugas harian, dan
                    sinkronkan jadwal antar perangkat.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-4 pt-5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-soft)] text-[var(--accent)]">
                  <Timer className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-[var(--ink)]">
                    Shift, sholat, & pelatih AI
                  </h2>
                  <p className="mt-1 text-sm text-[var(--muted)]">
                    Lengkapi dengan pindai foto jadwal shift, jadwal sholat Kemenag, latihan
                    terjadwal dengan timer, serta widget layar utama interaktif.
                  </p>
                </div>
              </div>
              </div>
            </div>
          </div>
        </div>
      </main>

      <footer className="mx-auto w-full max-w-6xl px-6 py-6 text-xs text-[var(--muted)]">
        Jaga Harian · Privasi terjaga: foto progres dan daftar lokal tersimpan di perangkat Anda.
      </footer>
    </div>
  );
}
