'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import type { Session } from '@/lib/api/session';

export function Selection({ session, select, busy }: {
  session: Session; busy: boolean; select: (membershipId: string, branchId: string) => void;
}) {
  const choices = new Map(session.scopes.map(s => [s.membershipId, s.organizationName]));
  const [member, setMember] = useState(session.membershipId ??
    (choices.size === 1 ? session.scopes[0]?.membershipId : '') ?? '');
  const [site, setSite] = useState(session.branchId ?? '');
  const branches = session.scopes.filter(s => s.membershipId === member);
  const selected = branches.length === 1 ? branches[0].branchId : site;
  return <form className="grid gap-5" onSubmit={event => {
    event.preventDefault();
    if (selected && member) select(member, selected);
  }}>
    <label>Laboratory
      <select value={member} onChange={e => { setMember(e.target.value); setSite(''); }}>
        <option value="" disabled>Choose laboratory</option>
        {[...choices].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
    </label>
    <label>Branch
      <select value={selected} disabled={!member} onChange={e => setSite(e.target.value)}>
        <option value="" disabled>Choose branch</option>
        {branches.map(s => <option key={s.branchId} value={s.branchId}>{s.branchName}</option>)}
      </select>
    </label>
    <Button type="submit" disabled={busy || !selected}>Open workspace</Button>
  </form>;
}
