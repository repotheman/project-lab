'use client';

import { Button } from '@/components/ui/button';

export default function PageError({ reset }: { reset: () => void }) {
  return <main className="p-8">
    <h1 role="alert" className="mb-4 text-xl">Unable to display this page</h1>
    <Button onClick={reset}>Try again</Button>
  </main>;
}
