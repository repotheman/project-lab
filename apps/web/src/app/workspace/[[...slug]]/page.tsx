import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
export default async function WorkspaceCatchAllPage() {
  if (!(await cookies()).has('LABSESSION')) redirect('/login');
  return null;
}
