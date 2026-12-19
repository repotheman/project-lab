'use client';

import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { readHealth } from '@/lib/api/client';

export function ServiceStatus() {
  const query = useQuery({
    queryKey: ['foundation', 'health'],
    queryFn: ({ signal }) => readHealth(signal),
  });
  return (
    <section className="flex flex-wrap items-center justify-between gap-5 rounded-lg border border-border bg-card p-6">
      <div>
        <h2 className="font-semibold">Laboratory service</h2>
        <p role="status" className={query.isFetching || query.isPending ? 'text-muted-foreground' :
          query.isError ? 'text-destructive' : 'text-success'}>
          {query.isFetching || query.isPending ? 'Checking connection…' :
            query.isError ? 'Connection unavailable' : 'Connected'}
        </p>
      </div>
      <Button disabled={query.isFetching} onClick={() => void query.refetch()}>Check again</Button>
    </section>
  );
}
