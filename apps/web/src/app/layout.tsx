import type { ReactNode } from 'react';
import Providers from './providers';
import './globals.css';

export const metadata = { title: 'LabBuddy · System status' };

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en"><body><Providers>{children}</Providers></body></html>;
}
