import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { useSchemaForm } from '@/hooks/use-schema-form';
import { Button } from '@/components/ui/button';
import { choices, message, read, type Row, type Save } from './api';

const accessSchema=z.object({
  membershipId:z.uuid(),branchId:z.uuid(),membershipActive:z.boolean(),
  organizationGrants:z.array(z.string()),
  branchRoles:z.array(z.object({id:z.uuid(),name:z.string(),permissionCodes:z.array(z.string())})),
});

export function EmployeeGrants({row,revision,branchId,branchName}:{
  row:Row;revision:string;branchId:string;branchName:string;
}) {
  const query=useQuery({queryKey:['admin',revision,'access',branchId,row.id],gcTime:0,retry:false,
    queryFn:async({signal})=>{
      const view=accessSchema.parse(await (await read('employees/'+row.id+'/access',revision,signal)).json());
      if(view.membershipId!==row.id || view.branchId!==branchId) throw new RangeError('Scope mismatch');
      return view;
    }});
  if(query.isFetching || query.isPending) return <p role="status">Checking current grants…</p>;
  if(query.error) return <p role="alert">{query.error instanceof RangeError
    ? 'Employee or branch changed. Close this view and reload the directory.' : message(query.error)}</p>;
  const {membershipActive,organizationGrants,branchRoles}=query.data;
  const codes=[...new Set(branchRoles.flatMap(role=>role.permissionCodes))].sort();
  return <section aria-label="Employee grants" className="grid gap-3">
    <h3 className="font-semibold">{row.displayName} · {branchName}</h3>
    {!membershipActive && <p role="alert">Inactive membership. Retained branch roles cannot be used.</p>}
    <p>Organization grants · {organizationGrants.join(', ')||'None'}</p>
    <h4>Branch role grants</h4>
    {codes.length ? <table className="text-left text-sm">
      <thead><tr><th>Permission</th><th>Granted by</th></tr></thead>
      <tbody>{codes.map(code=><tr key={code}><th>{code}</th><td>
        {branchRoles.filter(role=>role.permissionCodes.includes(code)).map(role=>role.name).join(', ')}
      </td></tr>)}</tbody>
    </table> : <p>No branch role grants.</p>}
    <p className="text-sm">Account status, authentication and clinical qualifications are checked separately.</p>
    <button type="button" onClick={()=>void query.refetch()}>Refresh grants</button>
  </section>;
}

const enrollment=z.object({
  displayName:z.string().trim().min(1).max(120),
  login:z.string().regex(/^[a-z0-9._-]{1,64}$/, 'Use a lowercase login.'),
  identityProofRef:z.uuid('Enter the single-use verification reference.'),
});

export function EmployeeForm({row,save}:{row?:Row;save:Save}) {
  const {register,handleSubmit,formState:{errors}}=useSchemaForm(enrollment);
  if(row) return <form className="grid gap-4" onSubmit={e=>{
    e.preventDefault();
    const data=new FormData(e.currentTarget);
    const active=data.has('active');
    if(active!==row.active && !confirm(active?'Reactivate this employee and their existing grants?':'Deactivate this employee throughout this laboratory?')) return;
    void save({path:'employees/'+row.id,method:'PATCH',body:{active,displayName:data.get('displayName'),expectedVersion:row.version}});
  }}>
    <label>Display name<input required name="displayName" maxLength={120} defaultValue={row.displayName}/></label>
    <label><input type="checkbox" name="active" defaultChecked={row.active}/> Active in this laboratory</label>
    <Button type="submit">Save employee</Button>
  </form>;
  return <form className="grid gap-4" onSubmit={handleSubmit(body=>save({path:'employees',method:'POST',body}))}>
    <label>Display name<input required {...register('displayName')}/></label>
    <label>Staff login<input required autoComplete="off" {...register('login')}/></label>
    <label>Verification reference<input required autoComplete="off" {...register('identityProofRef')}/></label>
    <p className="text-sm">Use the private reference issued by your identity operator. Assign branch roles after enrollment.</p>
    {Object.values(errors).map(e=><p key={e.message} role="alert">{e.message}</p>)}
    <Button type="submit">Enroll employee</Button>
  </form>;
}

export function GrantEditor({row,template,assignment,revision,save}:{
  row?:Row;template?:Row;assignment:boolean;revision:string;save:Save;
}) {
  const type=assignment?'roles':'permissions';
  const options=useQuery({queryKey:['admin',revision,'options',type],gcTime:0,
    queryFn:({signal})=>choices(type,revision,signal)});
  const [selected,setSelected]=useState(assignment?row?.roleIds??[]:row?.permissionCodes??template?.permissionCodes??[]);
  if(options.isPending) return <p role="status">Checking delegable access…</p>;
  if(options.error) return <p role="alert">{message(options.error)}</p>;
  const codesFor=(ids:string[])=>[...new Set(options.data.filter(o=>ids.includes(o.id)).flatMap(o=>o.codes))].sort();
  const effective=assignment?codesFor(selected):selected;
  const current=assignment?codesFor(row?.roleIds??[]):row?.permissionCodes??[];
  const added=effective.filter(code=>!current.includes(code));
  const removed=current.filter(code=>!effective.includes(code));
  const unknown=selected.some(id=>!options.data.some(o=>o.id===id));
  return <form className="grid gap-4" onSubmit={e=>{
    e.preventDefault();
    if(unknown || options.isFetching) return;
    if(!confirm('Apply these '+type+'? Affected sessions may need to sign in again.')) return;
    void save(assignment?{method:'PUT',path:'employees/'+row!.id+'/roles',body:{expectedVersion:row!.version,roleIds:selected}}
      :{method:row?'PUT':'POST',path:row?'roles/'+row.id:'roles',body:{expectedVersion:row?.version,
        name:new FormData(e.currentTarget).get('name'),permissionCodes:selected}});
  }}>
    {template && <p>Copying permissions from <strong>{template.name}</strong>. Enter a new name. Employees and future changes are not copied.</p>}
    {!assignment && <label>Role name<input required maxLength={80} name="name" defaultValue={row?.name}/></label>}
    <fieldset className="grid gap-2 sm:grid-cols-2">
      <legend className="mb-3 font-semibold">{assignment?'Branch roles for '+row?.displayName:'Delegable permissions'}</legend>
      {options.data.map(o=><label key={o.id} className="rounded border border-border p-3">
        <input type="checkbox" checked={selected.includes(o.id)}
          onChange={e=>setSelected(e.target.checked?[...selected,o.id]:selected.filter(id=>id!==o.id))}/> {o.label}
      </label>)}
    </fieldset>
    {unknown ? <p role="alert">Some assigned entries are unavailable. Reload before changing access.</p> :
      <div aria-live="polite" className="grid gap-1 text-sm">
        <p>{assignment?'Proposed branch role grants':'Proposed role permissions'} · {effective.join(', ')||'None'}</p>
        <p>Added · {added.join(', ')||'None'}</p>
        <p>Removed · {removed.join(', ')||'None'}</p>
      </div>}
    <Button type="submit" disabled={unknown||options.isFetching||(!assignment&&!selected.length)}>{assignment?'Replace branch roles':'Save role'}</Button>
  </form>;
}
