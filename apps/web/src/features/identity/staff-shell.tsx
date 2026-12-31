import { Workstation } from './workstation';

export default function StaffShell({ initialSlug }: { initialSlug?: string[] }) {
  return (
    <main className="workstation min-h-screen w-full bg-[#fafafa]">
      <Workstation initialSlug={initialSlug} />
    </main>
  );
}
