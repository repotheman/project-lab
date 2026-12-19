import { z } from 'zod';

const health = z.object({ status: z.literal('UP') });

export async function readHealth(signal: AbortSignal) {
  const response = await fetch('/api/v1/health', {
    credentials: 'same-origin',
    cache: 'no-store',
    signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
  });
  if (!response.ok) throw new Error('Service unavailable');
  return health.parse(await response.json());
}
