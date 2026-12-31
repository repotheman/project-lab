import StaffShell from '@/features/identity/staff-shell';
import '../workspace/workstation.css';
import '../pilot-theme.css';

export const metadata = { title: 'Staff sign in · LabBuddy' };

export default function LoginPage() {
  return <StaffShell />;
}
