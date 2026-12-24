'use client';

import { useState } from 'react';

// Private projection of MvpAccess.Comparison. No runtime transport or write capability.
const actions = ['GRANT', 'REVOKE', 'RESTRICT', 'RELAX'] as const;
type Action = typeof actions[number];
export interface EmployeeComparison {
  code: string;
  current: boolean;
  difference: 'MATCH' | 'STAGED_GRANT' | 'STAGED_RESTRICTION' | 'UNEXPLAINED';
  proposed: {
    allowed: boolean;
    restricted: boolean;
    sources: readonly string[];
    assignable: readonly Action[];
  };
}

interface Props {
  subject: string;
  scope: string;
  revision: string;
  expectedRevision: string;
  rows: readonly EmployeeComparison[];
}

export function EmployeeChangePreview(props: Props) {
  if (!props.revision || props.revision !== props.expectedRevision || !props.subject || !props.scope ||
      new Set(props.rows.map(row => row.code)).size !== props.rows.length ||
      props.rows.some(row => row.difference === 'UNEXPLAINED')) {
    return <p role="alert">Refresh the employee and resolve access differences before previewing changes.</p>;
  }
  return <Selection key={JSON.stringify([props.subject, props.scope, props.revision, props.rows])} {...props} />;
}

function Selection({subject,scope,rows}: Props) {
  const [action,setAction] = useState<Action>('GRANT');
  const [codes,setCodes] = useState<string[]>([]);
  const [reason,setReason] = useState('');
  const [preview,setPreview] = useState(false);
  return <section className="grid gap-3">
    <h3>Individual permissions · {subject} · {scope}</h3>
    <p>Private preview only. Role grants remain independent. No changes are saved.</p>
    <label>Action <select value={action} onChange={event=>{
      setAction(event.target.value as Action); setCodes([]); setPreview(false); setReason('');
    }}>
      <option value="GRANT">Grant directly</option><option value="REVOKE">Remove direct grant</option>
      <option value="RESTRICT">Deny</option><option value="RELAX">Remove denial</option>
    </select></label>
    <table className="text-left text-sm">
      <thead><tr><th>Permission</th><th>Current</th><th>Staged</th><th>Sources</th><th>Your assignment rights</th></tr></thead>
      <tbody>{rows.map(({code,current,proposed:p})=>{
        const eligible=p.assignable.includes(action) && (action!=='RELAX'||p.assignable.includes('GRANT'));
        return <tr key={code}>
          <th><label><input type="checkbox" disabled={!eligible} checked={codes.includes(code)}
            onChange={e=>{setPreview(false);setCodes(e.target.checked?[...codes,code]:codes.filter(c=>c!==code));}}/> {code}</label></th>
          <td>{current?'Allowed':'Denied'}</td>
          <td>{p.restricted?'Explicit denial':p.allowed?'Allowed':'Denied'}</td>
          <td>{p.sources.join(', ')||'None'}</td>
          <td>{actions.filter(a=>p.assignable.includes(a)).join(', ')||'None'}</td>
        </tr>;
      })}</tbody>
    </table>
    <label>Reason <input maxLength={500} value={reason} onChange={e=>{setPreview(false);setReason(e.target.value);}}/></label>
    <button type="button" disabled={!codes.length||!reason.trim()} onClick={()=>setPreview(true)}>Review selection</button>
    {preview&&<p role="status">{action} · {codes.join(', ')} · {reason.trim()}</p>}
  </section>;
}
