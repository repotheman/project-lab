'use client';

import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { RefreshIcon } from '@/components/pilot/icons';
import { readHealth } from '@/lib/api/client';

export function ServiceStatus() {
  const query = useQuery({
    queryKey: ['foundation', 'health'],
    queryFn: ({ signal }) => readHealth(signal),
  });
  const pending = query.isFetching || query.isPending;
  const ok = !pending && !query.isError;
  return (
    <section className="flex flex-wrap items-center justify-between gap-5 rounded-[12px] border border-border bg-card p-6">
      <div className="space-y-1">
        <h2 className="text-sm font-semibold text-foreground">Laboratory service</h2>
        <p
          role="status"
          className={
            pending
              ? 'text-sm text-muted-foreground'
              : query.isError
                ? 'flex items-center gap-2 text-sm font-medium text-destructive'
                : 'flex items-center gap-2 text-sm font-medium text-success'
          }
        >
          {!pending && (
            <span
              aria-hidden="true"
              className={
                ok
                  ? 'size-2 rounded-full bg-[#36c95d]'
                  : 'size-2 rounded-full bg-[#fe432a]'
              }
            />
          )}
          {pending ? 'Checking connection…' : query.isError ? 'Connection unavailable' : 'Connected'}
        </p>
      </div>
      <Button variant="secondary" size="md" loading={query.isFetching} onClick={() => void query.refetch()}>
        {!query.isFetching && <RefreshIcon size={14} />}
        Check again
      </Button>
    </section>
  );
}
