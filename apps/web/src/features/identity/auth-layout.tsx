import type { ReactNode } from 'react';
import { LabBuddyMark, LockIcon } from '@/components/pilot/icons';
import { ThemeToggle } from '@/components/ui/theme-toggle';

export function AuthSplitLayout({ children }: { children: ReactNode }) {
  return (
    <div className="lb-login-shell min-h-screen w-full bg-background text-foreground lg:grid lg:grid-cols-[minmax(420px,1.02fr)_1fr]">
      {/* Left restrained brand panel — desktop */}
      <aside
        aria-label="LabBuddy overview"
        data-lb-surface="fixed-dark"
        className="lb-auth-grid-bg relative hidden flex-col justify-between overflow-hidden p-10 text-white lg:flex xl:p-14"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-24 size-72 rounded-full opacity-15 blur-3xl"
          style={{ background: '#6bff91' }}
        />

        <div className="relative z-10 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <LabBuddyMark size={32} className="rounded-[8px] text-[#1a1a1a] ring-1 ring-white/20" />
            <span className="text-lg font-semibold tracking-[-0.02em] text-white">LabBuddy</span>
          </div>
          <span className="lb-mono rounded-full border border-[#6bff91]/40 bg-[#1c3b36]/80 px-3 py-1 text-[11px] font-medium tracking-[0.06em] text-[#6bff91]">
            LIMS
          </span>
        </div>

        <div className="relative z-10 my-10 space-y-8">
          <div className="space-y-4">
            <h2 className="max-w-lg text-[40px] font-semibold leading-[1.06] tracking-[-0.035em] text-white xl:text-[50px]">
              Precision for every specimen, result and{' '}
              <span className="inline-block border-b-4 border-[#6bff91] pb-0.5 text-[#6bff91]">
                release.
              </span>
            </h2>
            <p className="max-w-md text-[15px] leading-6 text-[#d2d6dc]">
              Laboratory workstation for reception, patient records, billing, sample tracking and
              clinical reporting.
            </p>
          </div>

          <div aria-hidden="true" className="grid max-w-md grid-cols-12 gap-3 pt-1">
            <div className="col-span-5 flex h-22 flex-col justify-between rounded-[12px] border border-white/15 bg-[#1c3b36] p-3.5">
              <div className="flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-[#6bff91]" />
                <span className="size-2 rounded-full bg-white/40" />
                <span className="size-2 rounded-full bg-white/20" />
              </div>
              <span className="lb-mono text-[10px] tracking-[0.06em] text-[#c7edd3]">
                MULTI-BRANCH
              </span>
            </div>
            <div className="col-span-4 flex h-22 flex-col justify-between rounded-[12px] bg-[#6bff91] p-3.5 text-black">
              <svg
                width="22"
                height="22"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M9 3h6M10 3v6L5 19a1.5 1.5 0 0 0 1.3 2.2h11.4A1.5 1.5 0 0 0 19 19L14 9V3" />
                <path d="M7.5 15h9" />
              </svg>
              <span className="lb-mono text-[10px] font-semibold tracking-[0.06em]">
                WORKLISTS
              </span>
            </div>
            <div className="col-span-3 flex h-22 flex-col justify-between rounded-[12px] bg-[#dfd5cb] p-3.5 text-black">
              <span className="ml-auto size-2.5 rounded-full bg-black" />
              <span className="lb-mono text-[10px] font-semibold tracking-[0.05em]">
                REPORTS
              </span>
            </div>
            <div className="col-span-5 flex h-14 items-center justify-between rounded-[12px] border border-white/15 bg-white/[0.06] px-3.5">
              <span className="lb-mono text-[10px] tracking-[0.06em] text-white/80">
                AUDIT TRAIL
              </span>
              <span className="size-2 rounded-full bg-[#6bff91]" />
            </div>
            <div className="col-span-7 flex h-14 items-center justify-between rounded-[12px] border border-white/15 bg-white/[0.04] px-4">
              <span className="lb-mono text-[10px] tracking-[0.06em] text-[#d2d6dc]">
                ROLE-BASED ACCESS
              </span>
              <span className="h-5 w-1 rounded-full bg-[#6bff91]" />
            </div>
          </div>
        </div>

        <div className="relative z-10 flex items-center justify-between border-t border-white/15 pt-5 text-xs text-[#c1c7d0]">
          <span className="flex items-center gap-2">
            <span className="size-1.5 rounded-full bg-[#6bff91]" aria-hidden="true" />
            Cloud &amp; on-premises workstation
          </span>
          <span className="lb-mono text-[11px] tracking-[0.04em]">SECURE SESSION</span>
        </div>
      </aside>

      {/* Right clean sign-in surface */}
      <div className="relative flex min-h-screen flex-col justify-between bg-card text-foreground">
        <div
          data-lb-surface="fixed-dark"
          className="flex items-center justify-between border-b border-border bg-[#0c0d10] px-5 py-3.5 text-white lg:hidden"
        >
          <div className="flex items-center gap-2.5">
            <LabBuddyMark size={28} className="rounded-[7px] text-[#1a1a1a] ring-1 ring-white/20" />
            <span className="text-base font-semibold tracking-[-0.02em]">LabBuddy</span>
          </div>
          <div className="flex items-center gap-2.5">
            <span className="lb-mono rounded-full border border-[#6bff91]/40 bg-[#1c3b36] px-2.5 py-0.5 text-[10px] font-medium tracking-[0.06em] text-[#6bff91]">
              LIMS
            </span>
          </div>
        </div>

        <div className="flex items-center justify-end px-5 pt-4 sm:px-8 lg:px-10">
          <ThemeToggle variant="compact" />
        </div>

        <div className="flex flex-1 items-center justify-center px-6 py-8 sm:px-10 lg:px-14">
          <div className="w-full max-w-[400px]">{children}</div>
        </div>

        <div className="flex items-center justify-center gap-2 border-t border-border px-6 py-4 text-xs text-muted-foreground">
          <LockIcon size={13} className="shrink-0 text-muted-foreground" />
          <span>Shared workstation · Lock before stepping away</span>
        </div>
      </div>
    </div>
  );
}
