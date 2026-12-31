import type { ReactNode } from 'react';
import StaffShell from '@/features/identity/staff-shell';
import './workstation.css';
import '../pilot-theme.css';

export const metadata = { title: 'Staff workspace · LabBuddy' };

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return <><StaffShell />{children}</>;
}
