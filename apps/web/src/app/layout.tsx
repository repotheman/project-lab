import type { ReactNode } from 'react';
import { THEME_INIT_SCRIPT } from '../lib/theme';
import Providers from './providers';
import './globals.css';

export const metadata = {
  title: 'LabBuddy · Laboratory Workspace',
  description: 'Multi-tenant laboratory information management workstation',
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-background font-sans text-foreground antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
