'use client';

export default function GlobalError({ reset }: { reset: () => void }) {
  return <html lang="en"><body><main>
    <h1>LabBuddy could not load</h1>
    <button type="button" onClick={reset}>Try again</button>
  </main></body></html>;
}
