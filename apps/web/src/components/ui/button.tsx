import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

export function Button({ className, type = 'button', ...props }: ComponentProps<'button'>) {
  return <button type={type} className={cn(
    'rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:brightness-90 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring disabled:opacity-60',
    className
  )} {...props} />;
}
