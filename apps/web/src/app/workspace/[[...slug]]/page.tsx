import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import StaffShell from '@/features/identity/staff-shell';
import '../workstation.css';
import '../../pilot-theme.css';

export const metadata = { title: 'Staff workspace · LabBuddy' };

export default async function WorkspaceCatchAllPage({
  params,
}: {
  params: Promise<{ slug?: string[] }>;
}) {
  if (!(await cookies()).has('LABSESSION')) redirect('/login');
  const { slug } = await params;
  return <StaffShell initialSlug={slug} />;
}
