import { PilotBadge } from '@/components/pilot/primitives';
import { AlertTriangleIcon } from '@/components/pilot/icons';

export type PatientSummaryRow = {
  id: string;
  patientNo: string;
  fullName: string;
  maskedMobile?: string;
  ageDisplay: string;
  possibleDuplicate: boolean;
};

export function formatPatientSex(sex?: string) {
  if (!sex) return '';
  const trimmed = sex.trim();
  if (!trimmed) return '';
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1).toLowerCase();
}

export function ContactKindBadge({ kind }: { kind: 'MOBILE' | 'EMAIL' | 'ADDRESS' }) {
  if (kind === 'MOBILE') {
    return <PilotBadge tone="forest">Mobile</PilotBadge>;
  }
  if (kind === 'EMAIL') {
    return <PilotBadge tone="stone">Email</PilotBadge>;
  }
  return <PilotBadge tone="neutral">Address</PilotBadge>;
}

export function PatientMatchesTable({
  rows,
  open,
  caption = 'Matching patients',
}: {
  rows: PatientSummaryRow[];
  open: (id: string) => void;
  caption?: string;
}) {
  return (
    <div
      className="lb-scroll-region overflow-x-auto rounded-[10px] border border-border bg-card"
      tabIndex={0}
      role="region"
      aria-label={caption}
    >
      <div className="min-w-[640px]">
        {/* Sticky proportional column header */}
        <div
          aria-hidden="true"
          className="sticky top-0 z-10 grid grid-cols-[minmax(130px,0.9fr)_minmax(200px,1.7fr)_minmax(100px,0.7fr)_minmax(135px,0.9fr)_minmax(130px,0.8fr)] items-center gap-3 border-b border-border bg-[var(--lb-surface-subtle)] px-4 py-2.5 pl-[19px] text-[11px] font-semibold uppercase tracking-[0.05em] text-muted-foreground"
        >
          <span>Patient ID</span>
          <span>Patient name</span>
          <span>Age</span>
          <span>Mobile</span>
          <span className="text-right">Action</span>
        </div>

        <ul className="divide-y divide-border">
          {rows.map(p => (
            <li key={p.id}>
              <button
                type="button"
                data-lb-control="true"
                onClick={() => open(p.id)}
                className="group grid w-full cursor-pointer grid-cols-[minmax(130px,0.9fr)_minmax(200px,1.7fr)_minmax(100px,0.7fr)_minmax(135px,0.9fr)_minmax(130px,0.8fr)] items-center gap-3 border-l-[3px] border-l-transparent px-4 py-3 text-left transition-colors hover:border-l-[#6bff91] hover:bg-[var(--lb-hover-bg)] focus-visible:border-l-[#36c95d] focus-visible:bg-mint-soft focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
              >
                <span className="lb-mono truncate text-xs font-semibold text-foreground">
                  {p.patientNo}
                </span>
                <span className="truncate text-sm font-medium text-[var(--lb-text)] group-hover:text-foreground">
                  {p.fullName}
                </span>
                <span className="text-xs text-muted-foreground">
                  {p.ageDisplay || '—'}
                </span>
                <span className="lb-mono text-xs text-muted-foreground">
                  {p.maskedMobile || '—'}
                </span>
                <span className="flex justify-end">
                  {p.possibleDuplicate ? (
                    <PilotBadge tone="warning">
                      <AlertTriangleIcon size={11} />
                      Review match
                    </PilotBadge>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground transition-colors group-hover:text-foreground">
                      Open profile <span aria-hidden="true">→</span>
                    </span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
