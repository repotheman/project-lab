'use client';

import { useState } from 'react';
import { PilotButton } from '@/components/pilot/primitives';
import { BuildingIcon } from '@/components/pilot/icons';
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
  return (
    <form
      className="grid gap-4"
      onSubmit={event => {
        event.preventDefault();
        if (selected && member) select(member, selected);
      }}
    >
      <div className="grid gap-1.5">
        <label htmlFor="lb-select-lab" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#1a1a1a]">
          <BuildingIcon size={14} className="text-[#59606a]" />
          Laboratory
        </label>
        <select
          id="lb-select-lab"
          value={member}
          onChange={e => { setMember(e.target.value); setSite(''); }}
          className="h-11 w-full rounded-[8px] border border-[#d0d0d0] bg-white px-3 text-sm text-[#1a1a1a]"
        >
          <option value="" disabled>Choose laboratory</option>
          {[...choices].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </div>
      <div className="grid gap-1.5">
        <label htmlFor="lb-select-branch" className="text-[13px] font-medium text-[#1a1a1a]">
          Branch
        </label>
        <select
          id="lb-select-branch"
          value={selected}
          disabled={!member}
          onChange={e => setSite(e.target.value)}
          className="h-11 w-full rounded-[8px] border border-[#d0d0d0] bg-white px-3 text-sm text-[#1a1a1a]"
        >
          <option value="" disabled>Choose branch</option>
          {branches.map(s => <option key={s.branchId} value={s.branchId}>{s.branchName}</option>)}
        </select>
      </div>
      <PilotButton type="submit" variant="primary" size="lg" disabled={busy || !selected} className="mt-1 w-full font-semibold">
        {busy ? 'Opening…' : 'Open workspace'}
      </PilotButton>
    </form>
  );
}
