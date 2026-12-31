import { ServiceStatus } from '@/features/foundation/service-status';
import { LabBuddyMark } from '@/components/pilot/icons';
import { ThemeToggle } from '@/components/ui/theme-toggle';

export default function Home() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-16">
      <header className="flex items-center justify-between gap-3 text-foreground">
        <div className="flex items-center gap-3">
          <LabBuddyMark size={32} className="text-[var(--lb-primary-bg)]" />
          <div>
            <span className="text-lg font-semibold tracking-[-0.02em]">LabBuddy</span>
            <span className="lb-mono ml-2 rounded-full border border-border bg-[var(--lb-soft-grey)] px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
              LIMS
            </span>
          </div>
        </div>
        <ThemeToggle variant="compact" />
      </header>
      <h1 className="mt-10 mb-5 text-3xl font-semibold tracking-[-0.03em] text-foreground">
        System status
      </h1>
      <ServiceStatus />
      <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
        <a
          href="/workspace"
          data-lb-control="true"
          className="inline-flex min-h-9.5 items-center rounded-[8px] bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-[var(--lb-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          Staff workspace
        </a>
        <p className="text-xs text-muted-foreground">
          Development environment · Synthetic data only
        </p>
      </div>
    </main>
  );
}
