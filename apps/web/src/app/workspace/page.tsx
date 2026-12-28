import StaffShell from '@/features/identity/staff-shell';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import './workstation.css';
import '../pilot-theme.css';

export const metadata = { title: 'Staff workspace · LabBuddy' };

export default async function WorkspacePage() {
  if (!(await cookies()).has('LABSESSION')) redirect('/login');
  return <StaffShell />;
}

