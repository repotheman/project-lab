import { ServiceStatus } from '@/features/foundation/service-status';

export default function Home() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-16">
      <header className="flex items-center gap-3 font-bold text-primary">
        <svg aria-hidden="true" width="32" height="32" viewBox="0 0 32 32" fill="none"
          stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M11 4h10m-8 0v9L5 25q-2 3 2 3h18q4 0 2-3l-8-12V4M10 19h12" />
        </svg>
        LabBuddy
      </header>
      <h1 className="mt-10 mb-5 text-3xl font-semibold tracking-tight">System status</h1>
      <ServiceStatus />
      <a href="/workspace" className="mt-6 inline-block font-semibold text-primary underline">Staff workspace</a>
      <p className="mt-4 text-sm text-muted-foreground">Development environment · Synthetic data only</p>
    </main>
  );
}
