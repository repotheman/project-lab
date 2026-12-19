import { Workstation } from './workstation';

export default function StaffShell() {
  return (
    <main className="workstation mx-auto flex min-h-screen max-w-lg flex-col justify-center gap-5 px-6 py-10">
      <header className="flex items-center gap-3 font-bold text-primary">
        <svg aria-hidden="true" width="32" height="32" viewBox="0 0 32 32" fill="none"
          stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M11 4h10m-8 0v9L5 25q-2 3 2 3h18q4 0 2-3l-8-12V4M10 19h12" />
        </svg>
        LabBuddy
      </header>
      <div className="rounded-lg border border-border bg-card p-7 shadow-sm">
        <Workstation />
      </div>
      <p className="text-sm text-muted-foreground">Shared workstation · Lock before stepping away</p>
    </main>
  );
}
