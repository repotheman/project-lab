'use client';

import { useState, useEffect, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AccessError, type Session } from '@/lib/api/session';
import { Button } from '@/components/ui/button';
import { list, message, write, type Row, type Section, type Scope, type Write, type Save } from './api';
import { Settings } from './settings';
import { EmployeeForm, EmployeeGrants, GrantEditor } from './access';
import { EmployeeDiscountRestrictions } from './discount-restrictions';
import { ManageAccess } from './manage-access';
import { RolesPermissions } from './roles-permissions';
import { fetchAccessOverview } from './access-api';

const sections = [
  ['organization','Lab profile','organization.read'],['branches','Branches','branch.read'],
  ['employees','Employees','employee.manage'],['roles','Roles','role.manage'],
] as const;
type Editor={row?:Row;assign?:boolean;inspect?:boolean;manageAccess?:boolean;restrictions?:boolean;template?:Row;d7Roles?:boolean};

export function Administration({scope,revision,close,selected,setSection,onSessionUpdate}:{
  scope:Scope;revision:string;close:()=>void;selected?:Section;setSection:(section:Section)=>void;
  onSessionUpdate?:(next:Session)=>void;
}) {
  const can=(code:string)=>scope.permissions.includes(code);
  const canOrg=(code:string)=>(scope.organizationPermissions??[]).includes(code);
  const canRestrictAny=can('discount.restrict')||canOrg('discount.restrict');
  const visible=sections.filter(item=>can(item[2]));
  const section=visible.find(item=>item[0]===selected)?.[0]??visible[0][0];
  const [page,setPage]=useState(0);
  const [editor,setEditor]=useState<Editor>();
  const [dirty,setDirty]=useState(false);
  const [notice,setNotice]=useState('');
  const last=useRef<{fingerprint:string;key:string}|null>(null);
  const client=useQueryClient();
  const query=useQuery({queryKey:['admin',revision,section,page],gcTime:0,
    queryFn:({signal})=>list(section,revision,page,signal)});
  const accessOverview=useQuery({
    queryKey:['access',scope.organizationId,scope.branchId,scope.membershipId,scope.authorizationVersion,revision,'overview-flag'],
    gcTime:0,retry:false,
    enabled:can('role.manage')||can('employee.manage'),
    queryFn:({signal})=>fetchAccessOverview(revision,signal),
    placeholderData:(prev,prevQuery)=>{
      const k=prevQuery?.queryKey;
      return k&&k[1]===scope.organizationId&&k[2]===scope.branchId&&k[3]===scope.membershipId&&k[4]===scope.authorizationVersion?prev:undefined;
    },
  });
  const boundedD7=accessOverview.data?.boundedAssignment===true;
  const action=useMutation({mutationFn:(input:Write)=>write(input,revision),gcTime:0});
  const failure=query.error??action.error;
  useEffect(()=>{
    if(failure instanceof AccessError && [401,423].includes(failure.status)) location.reload();
  },[failure]);
  useEffect(()=>{
    if(!dirty)return;
    const confirmExit=(e:Event)=>{
      if(!confirm('Discard unsaved changes and sign out?')) e.preventDefault();
    };
    window.addEventListener('staff-exit',confirmExit);
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();};
    window.addEventListener('beforeunload',warn);
    return ()=>{
      window.removeEventListener('beforeunload',warn);
      window.removeEventListener('staff-exit',confirmExit);
    };
  },[dirty]);

  function leave(next:()=>void) {
    if(action.isPending || (dirty&&!confirm('Discard unsaved changes?'))) return;
    setEditor(undefined);setDirty(false);setNotice('');action.reset();last.current=null;next();
  }
  const save:Save=async input=>{
    const fingerprint=JSON.stringify(input);
    if(action.isPending)return;
    if(last.current?.fingerprint!==fingerprint) last.current={fingerprint,key:crypto.randomUUID()};
    try {
      await action.mutateAsync({...input,key:last.current.key});
      last.current=null;
      setDirty(false);setEditor(undefined);setNotice('Changes saved.');
      await client.invalidateQueries({queryKey:['admin']});
      await client.invalidateQueries({queryKey:['identity','session']});
    } catch { /* Keep the entered values and request key for a retry. */ }
  };
  const branch=section==='branches',staff=section==='employees',roles=section==='roles';
  const profile=section==='organization';
  const row=editor?.row;
  const title=visible.find(v=>v[0]===section)?.[1];
  return <section className="administration grid gap-5 border-t border-border pt-5 md:grid-cols-[170px_1fr]">
    <nav className="flex flex-wrap content-start gap-1 md:flex-col" aria-label="Administration">
      {visible.map(([id,label])=><button key={id} aria-current={section===id?'page':undefined}
        className="rounded-md px-3 py-2 text-left aria-[current]:bg-sky-100"
        onClick={()=>leave(()=>{setSection(id);setPage(0);})}>{label}</button>)}
      <button className="mt-3 px-3 text-left" onClick={()=>leave(close)}>← Workspace</button>
    </nav>
    <div className="min-w-0 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xl font-semibold">{roles&&boundedD7?'Roles & Permissions':title}</h2>
        <div className="flex flex-wrap gap-2">
          {roles && !boundedD7 && !editor && (
            <button type="button" className="cursor-pointer rounded border border-border px-3 py-1 text-xs"
              onClick={()=>leave(()=>setEditor({d7Roles:true}))}>Roles &amp; Permissions</button>
          )}
          {editor?<button onClick={()=>leave(()=>{})}>Cancel</button>:
            !profile && !(roles&&boundedD7) && (!branch||can('branch.manage')) && <Button onClick={()=>leave(()=>setEditor({}))}>
              {staff?'Add employee':roles?'Add role':'Add branch'}</Button>}
        </div>
      </div>
      {notice && <p role="status" className="text-success">{notice}</p>}
      {failure && <p role="alert">{message(failure)} <button onClick={()=>leave(()=>void query.refetch())}>Reload</button></p>}
      {!(roles&&boundedD7) && !editor?.d7Roles && query.isPending && <p role="status">Loading {title}…</p>}
      {((roles && boundedD7 && !editor) || editor?.d7Roles) && (
        <RolesPermissions revision={revision} onSessionUpdate={onSessionUpdate} onDirtyChange={setDirty}/>
      )}
      {staff&&editor?.manageAccess&&row ? (
        <ManageAccess row={row} revision={revision} branchId={scope.branchId} branchName={scope.branchName}
          onSessionUpdate={onSessionUpdate} onDirtyChange={setDirty}/>
      ) : staff&&editor?.restrictions&&row ? (
        <EmployeeDiscountRestrictions row={row} revision={revision}
          selfMembershipId={scope.membershipId} branchId={scope.branchId} branchName={scope.branchName}
          canRestrictOrg={canOrg('discount.restrict')} canRestrictBranch={can('discount.restrict')}
          onSessionUpdate={onSessionUpdate}/>
      ) : editor && !editor.d7Roles && <fieldset disabled={action.isPending} onChange={()=>setDirty(true)}>
        {staff&&editor.inspect&&row?<EmployeeGrants row={row} revision={revision} branchId={scope.branchId} branchName={scope.branchName}/>:
          branch||profile?<Settings row={row} branch={branch} manager={scope.membershipId}
          revision={revision} branding={can('template.manage')} save={save}/>:
          staff&&!editor.assign?<EmployeeForm row={row} save={save}/>:
          <GrantEditor row={row} template={editor.template} assignment={!!editor.assign} revision={revision} save={save}/>}
      </fieldset>}
      {action.isPending && <p role="status">Saving…</p>}
      {!editor && !(roles&&boundedD7) && query.data && <>
        {profile?<Profile row={query.data.items[0]} edit={can('organization.manage')?
          ()=>leave(()=>setEditor({row:query.data.items[0]})):undefined}/>:
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50"><tr><th>Name</th><th>{roles?'Permissions':staff?'Login':'Code'}</th>
              {!roles&&<th>Status</th>}<th>Actions</th></tr></thead>
            <tbody>{query.data.items.map(item=>{
              const self=staff&&item.id===scope.membershipId;
              const editable=branch?item.id===scope.branchId&&can('branch.manage'):!self&&item.name!=='Organization owner';
              return <tr key={item.id}>
                <th>{item.displayName??item.name}{self?' (you)':''}</th>
                <td>{item.permissionCodes?.join(', ')??item.login??item.code??'—'}</td>
                {!roles&&<td>{item.active?'Active':'Inactive'}</td>}
                <td><div className="flex gap-3">
                  {editable&&<button onClick={()=>leave(()=>setEditor({row:item}))}>Edit</button>}
                  {staff&&(can('employee.manage')||can('role.manage'))&&<button onClick={()=>leave(()=>setEditor({row:item,manageAccess:true}))}>Manage Access</button>}
                  {staff&&(can('role.manage')||can('employee.manage'))&&<button onClick={()=>leave(()=>setEditor({row:item,inspect:true}))}>View grants</button>}
                  {staff&&canRestrictAny&&<button onClick={()=>leave(()=>setEditor({row:item,restrictions:true}))}>Discount restrictions</button>}
                  {roles&&editable&&<button onClick={()=>leave(()=>setEditor({template:item}))}>Copy role</button>}
                  {staff&&!self&&item.active&&can('employee.manage')&&<button onClick={()=>leave(()=>setEditor({row:item,assign:true}))}>Assign roles</button>}
                  {branch&&editable&&<button onClick={()=>{if(confirm('Deactivate this branch and end access to it?'))
                    void save({method:'PATCH',path:'branches/'+item.id,body:{active:false,expectedVersion:item.version}});}}>Deactivate</button>}
                  {branch&&!editable&&item.id!==scope.branchId&&'Switch location to edit'}
                </div></td>
              </tr>;
            })}</tbody>
          </table>
          {!query.data.items.length&&<p>No matching records.</p>}
          <div className="mt-4 flex justify-between">
            <button disabled={!page} onClick={()=>setPage(page-1)}>Previous</button>
            <span>Page {page+1} · {query.data.total} records</span>
            <button disabled={(page+1)*20>=query.data.total} onClick={()=>setPage(page+1)}>Next</button>
          </div>
        </div>}
      </>}
    </div>
  </section>;
}

function Profile({row,edit}:{row:Row;edit?:()=>void}) {
  return <div className="space-y-4">
    <h3 className="font-semibold">{row.name}</h3>
    <dl className="grid grid-cols-2 gap-3 text-sm">
      {Object.entries({Phone:row.contact?.phone,Address:row.contact?.address,Email:row.contact?.email,
        Registration:row.registration,Accreditation:row.accreditation,Currency:row.currency,
        'Time zone':row.timezone,'Number series':row.numbering?.length,Logo:row.logoId?'Configured':null,
        'Patient mobile':row.mobileRequired==null?null:row.mobileRequired?'Required':'Optional'}).map(([key,value])=>
          <div key={key}><dt className="text-muted-foreground">{key}</dt><dd>{value??'Not configured'}</dd></div>)}
    </dl>
    {edit&&<Button onClick={edit}>Edit profile</Button>}
  </div>;
}
