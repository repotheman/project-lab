import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { useSchemaForm } from '@/hooks/use-schema-form';
import { Button } from '@/components/ui/button';
import { choices, message, type Row, type Save } from './api';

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

export function GrantEditor({row,assignment,revision,save}:{row?:Row;assignment:boolean;revision:string;save:Save}) {
  const type=assignment?'roles':'permissions';
  const options=useQuery({queryKey:['admin',revision,'options',type],gcTime:0,
    queryFn:({signal})=>choices(type,revision,signal)});
  const [selected,setSelected]=useState(assignment?row?.roleIds??[]:row?.permissionCodes??[]);
  if(options.isPending) return <p role="status">Checking delegable access…</p>;
  if(options.error) return <p role="alert">{message(options.error)}</p>;
  const effective=assignment?[...new Set(options.data.filter(o=>selected.includes(o.id)).flatMap(o=>o.codes))]:selected;
  return <form className="grid gap-4" onSubmit={e=>{
    e.preventDefault();
    if(!confirm('Apply these '+type+'? Affected sessions may need to sign in again.')) return;
    void save(assignment?{method:'PUT',path:'employees/'+row!.id+'/roles',body:{expectedVersion:row!.version,roleIds:selected}}
      :{method:row?'PUT':'POST',path:row?'roles/'+row.id:'roles',body:{expectedVersion:row?.version,
        name:new FormData(e.currentTarget).get('name'),permissionCodes:selected}});
  }}>
    {!assignment && <label>Role name<input required maxLength={80} name="name" defaultValue={row?.name}/></label>}
    <fieldset className="grid gap-2 sm:grid-cols-2">
      <legend className="mb-3 font-semibold">{assignment?'Branch roles for '+row?.displayName:'Delegable permissions'}</legend>
      {options.data.map(o=><label key={o.id} className="rounded border border-border p-3">
        <input type="checkbox" checked={selected.includes(o.id)}
          onChange={e=>setSelected(e.target.checked?[...selected,o.id]:selected.filter(id=>id!==o.id))}/> {o.label}
      </label>)}
    </fieldset>
    <p className="text-sm">Effective permissions · {effective.join(', ')||'No access'}</p>
    <Button type="submit" disabled={!assignment&&!selected.length}>{assignment?'Replace branch roles':'Save role'}</Button>
  </form>;
}
