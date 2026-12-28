import type { ReactNode } from 'react';
import { LabBuddyMark, LockIcon } from '@/components/pilot/icons';

export function AuthSplitLayout({ children }: { children: ReactNode }) {
  return (
    <div className="lb-login-shell min-h-screen w-full bg-white text-[#1a1a1a] lg:grid lg:grid-cols-[minmax(440px,1.08fr)_1fr]">
      {/* Left editorial brand panel — desktop */}
      <aside
        aria-label="LabBuddy overview"
        className="lb-auth-grid-bg relative hidden flex-col justify-between overflow-hidden p-10 text-white lg:flex xl:p-14"
      >
        {/* Subtle ambient accent shapes */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-24 size-72 rounded-full opacity-20 blur-3xl"
          style={{ background: '#6bff91' }}
        />

        {/* Brand header */}
        <div className="relative z-10 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <LabBuddyMark size={34} className="text-[#1a1a1a] ring-1 ring-white/20 rounded-[8px]" />
            <span className="text-lg font-semibold tracking-[-0.02em] text-white">LabBuddy</span>
          </div>
          <span className="lb-mono rounded-full border border-[#6bff91]/40 bg-[#1c3b36]/80 px-3 py-1 text-[11px] font-medium tracking-[0.06em] text-[#6bff91]">
            LIMS
          </span>
        </div>

        {/* Editorial headline + abstract laboratory geometric composition */}
        <div className="relative z-10 my-10 space-y-8">
          <div className="space-y-5">
            <h2 className="max-w-lg text-[44px] font-semibold leading-[1.04] tracking-[-0.035em] text-white xl:text-[56px]">
              Precision for every specimen, result and{' '}
              <span className="inline-block border-b-4 border-[#6bff91] pb-0.5 text-[#6bff91]">
                release.
              </span>
            </h2>
            <p className="max-w-md text-[15px] leading-6 text-[#d2d6dc]">
              Multi-tenant laboratory workspace for reception, patient records, billing and
              branch-scoped clinical operations.
            </p>
          </div>

          {/* Original abstract geometric vessel / matrix motif */}
          <div aria-hidden="true" className="grid max-w-md grid-cols-12 gap-3 pt-2">
            <div className="col-span-5 flex h-24 flex-col justify-between rounded-[12px] border border-white/15 bg-[#1c3b36] p-3.5">
              <div className="flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-[#6bff91]" />
                <span className="size-2 rounded-full bg-[#bfff04]" />
                <span className="size-2 rounded-full bg-white/30" />
              </div>
              <span className="lb-mono text-[10px] tracking-[0.08em] text-[#bfe9cc]">
                BRANCH · SCOPED
              </span>
            </div>
            <div className="col-span-4 flex h-24 flex-col justify-between rounded-[12px] bg-[#6bff91] p-3.5 text-black">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 3h6M10 3v6L5 19a1.5 1.5 0 0 0 1.3 2.2h11.4A1.5 1.5 0 0 0 19 19L14 9V3" />
                <path d="M7.5 15h9" />
              </svg>
              <span className="lb-mono text-[10px] font-semibold tracking-[0.06em]">
                MANUAL ENTRY
              </span>
            </div>
            <div className="col-span-3 flex h-24 flex-col justify-between rounded-[12px] bg-[#dfd5cb] p-3.5 text-black">
              <span className="ml-auto size-3 rounded-full bg-black" />
              <span className="lb-mono text-[10px] font-semibold tracking-[0.06em]">
                ISO · LAN
              </span>
            </div>
            <div className="col-span-4 flex h-16 items-center justify-between rounded-[12px] border border-white/15 bg-white/[0.06] px-3.5">
              <span className="lb-mono text-[10px] tracking-[0.08em] text-white/75">
                AUDIT READY
              </span>
              <span className="size-2 rounded-full bg-[#6bff91]" />
            </div>
            <div className="col-span-8 flex h-16 items-center gap-3 rounded-[12px] border border-white/15 bg-white/[0.04] px-4">
              <div className="flex flex-1 items-end gap-1.5">
                <span className="h-3 w-full rounded-[2px] bg-white/20" />
                <span className="h-5 w-full rounded-[2px] bg-white/30" />
                <span className="h-4 w-full rounded-[2px] bg-[#bfff04]/80" />
                <span className="h-7 w-full rounded-[2px] bg-[#6bff91]" />
                <span className="h-6 w-full rounded-[2px] bg-[#6bff91]/60" />
                <span className="h-4 w-full rounded-[2px] bg-white/25" />
              </div>
              <span className="lb-mono shrink-0 text-[10px] tracking-[0.08em] text-[#d2d6dc]">
                REV · LOCK
              </span>
            </div>
          </div>
        </div>

        {/* Footer metadata */}
        <div className="relative z-10 flex items-center justify-between border-t border-white/15 pt-5 text-xs text-[#b7bdc6]">
          <span className="flex items-center gap-2">
            <span className="size-1.5 rounded-full bg-[#6bff91]" aria-hidden="true" />
            Cloud &amp; on-premises deployment
          </span>
          <span className="lb-mono text-[11px] tracking-[0.04em]">AUTH · CSRF · MFA</span>
        </div>
      </aside>

      {/* Right quiet sign-in surface */}
      <div className="flex min-h-screen flex-col justify-between bg-white">
        {/* Compact brand header — mobile & tablet only */}
        <div className="flex items-center justify-between border-b border-[#e6e6e6] bg-black px-5 py-3.5 text-white lg:hidden">
          <div className="flex items-center gap-2.5">
            <LabBuddyMark size={28} className="text-[#1a1a1a] ring-1 ring-white/20 rounded-[7px]" />
            <span className="text-base font-semibold tracking-[-0.02em]">LabBuddy</span>
          </div>
          <span className="lb-mono rounded-full border border-[#6bff91]/40 bg-[#1c3b36] px-2.5 py-0.5 text-[10px] font-medium tracking-[0.06em] text-[#6bff91]">
            LIMS
          </span>
        </div>

        {/* Form container */}
        <div className="flex flex-1 items-center justify-center px-6 py-10 sm:px-10 lg:px-14">
          <div className="w-full max-w-[400px]">{children}</div>
        </div>

        {/* Bottom quiet security reminder */}
        <div className="flex items-center justify-center gap-2 border-t border-[#f0f0f0] px-6 py-4 text-xs text-[#59606a]">
          <LockIcon size={13} className="shrink-0 text-[#59606a]" />
          <span>Shared workstation · Lock before stepping away</span>
        </div>
      </div>
    </div>
  );
}
