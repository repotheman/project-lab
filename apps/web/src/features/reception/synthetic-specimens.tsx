'use client';

import { type ComponentProps, type FormEvent, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { AccessReauthPrompt } from '../organization/access-reauth';

const states=['PENDING_COLLECTION','COLLECTED','RECEIVED','PROCESSING','PROCESSED','REJECTED'] as const;
const specimen=z.object({
  id:z.uuid(),patient:z.uuid(),order:z.uuid(),sampleNumber:z.string(),state:z.enum(states),
  version:z.number().int(),urgent:z.boolean(),replaces:z.uuid().nullish(),replacement:z.uuid().nullish(),
  cancelled:z.boolean(),
});
const event=z.object({state:z.string(),version:z.number(),recordedAt:z.string(),reason:z.string().nullish()});
const reason=z.object({code:z.string(),description:z.string()});
type Specimen=z.infer<typeof specimen>;
type Props={
  revision:string;
  permissions:string[];
  close:()=>void;
  onSessionUpdate:ComponentProps<typeof AccessReauthPrompt>['onVerified'];
  initialOrder?:string;
  onInitialOrderConsumed?:()=>void;
};
const endpoint='/api/v1/reception/synthetic/specimens';

async function call(revision:string,path:string,body?:object,key?:string) {
  const headers=new Headers({'X-Context-Revision':revision});
  const signal=AbortSignal.timeout(15000);
  if (body) {
    const csrf=await fetch('/api/v1/auth/csrf',{signal,cache:'no-store'});
    if (!csrf.ok) throw new Error('Refresh the session before continuing.');
    headers.set('X-CSRF-TOKEN',z.object({token:z.string()}).parse(await csrf.json()).token);
    headers.set('Idempotency-Key',key!);
    headers.set('Content-Type','application/json');
  }
  const response=await fetch(endpoint+path,{headers,signal,cache:'no-store',
    method:body?'POST':'GET',body:body && JSON.stringify(body)});
  if (!response.ok) throw new Error('Request failed ('+response.status+'). Check the specimen and your access.');
  return response;
}

export function SyntheticSpecimens({revision,permissions,close,onSessionUpdate,initialOrder,onInitialOrderConsumed}:Props) {
  const cache=useQueryClient();
  const has=(code:string)=>permissions.includes(code);
  const [selected,setSelected]=useState<string>();
  const [state,setState]=useState('');
  const [page,setPage]=useState(0);
  const [urgent,setUrgent]=useState(false);
  const [filters,setFilters]=useState<Record<string,string>>(():Record<string,string>=>initialOrder?{order:initialOrder}:{});
  useEffect(()=>{
    if(initialOrder) onInitialOrderConsumed?.();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[]);
  const [verify,setVerify]=useState(false);
  const retry=useRef<{request:string;key:string}>(undefined);
  const submitting=useRef(false);
  const key=['synthetic-specimens',revision];
  const queue=useQuery({queryKey:[...key,state,page,urgent,filters],retry:false,queryFn:async()=>{
    const params=new URLSearchParams({...filters,page:String(page)});
    if (state) params.set('state',state);
    if (urgent) params.set('urgent','true');
    return z.array(specimen).parse(await (await call(revision,'?'+params)).json());
  }});
  const detail=useQuery({queryKey:[...key,selected,'detail'],enabled:!!selected,retry:false,
    queryFn:async()=>specimen.parse(await (await call(revision,'/'+selected)).json())});
  const history=useQuery({queryKey:[...key,selected,'history'],enabled:!!selected,retry:false,
    queryFn:async()=>z.array(event).parse(await (await call(revision,'/'+selected+'/events')).json())});
  const reasons=useQuery({queryKey:[...key,'reasons'],enabled:has('sample.reject'),retry:false,
    queryFn:async()=>z.array(reason).parse(await (await call(revision,'/rejection-reasons')).json())});
  const scan=useMutation({mutationFn:async(value:string)=>specimen.parse(
    await (await call(revision,'/scan?barcode='+encodeURIComponent(value))).json()),
  onSuccess:value=>setSelected(value.id)});
  const mutation=useMutation({
    mutationFn:async({path,body,label}:{path:string;body:object;label?:Specimen})=>{
      const signature=JSON.stringify([path,body]);
      if (retry.current?.request!==signature) retry.current={request:signature,key:crypto.randomUUID()};
      const response=await call(revision,path,body,retry.current.key);
      if (label) {
        const url=URL.createObjectURL(await response.blob());
        const link=document.createElement('a');
        link.href=url;
        link.download=label.sampleNumber+'.pdf';
        link.click();
        setTimeout(()=>URL.revokeObjectURL(url),1000);
      } else if (path.endsWith('/recollect')) setSelected(specimen.parse(await response.json()).id);
    },
    onSuccess:async()=>{
      retry.current=undefined;
      await cache.invalidateQueries({queryKey:key});
    },
    onSettled:()=>{submitting.current=false;},
  });
  function submit(form:FormEvent<HTMLFormElement>,sample:Specimen) {
    form.preventDefault();
    if (submitting.current) return;
    const data=new FormData(form.currentTarget);
    const action=String(data.get('action'));
    const explanation=String(data.get('reason') ?? '').trim();
    submitting.current=true;
    if (action==='issue-label' || action==='reprint-label') {
      if (action==='reprint-label' && !explanation) {submitting.current=false;return;}
      mutation.mutate({path:'/'+sample.id+'/label',body:action==='issue-label'?{}:{reason:explanation},label:sample});
    } else {
      mutation.mutate({path:'/'+sample.id+(action==='recollect'?'/recollect':'/events/'+action),body:{
        patient:data.get('patient'),order:sample.order,sampleNumber:data.get('sample'),expectedVersion:sample.version,
        reason:explanation || null,rejectionCode:data.get('rejectionCode') || null,
      }});
    }
  }
  const sample=detail.data;
  const actions:{id:string;label:string}[]=[];
  if (sample && !sample.cancelled) {
    if (sample.state==='PENDING_COLLECTION' && has('sample.collect')) actions.push({id:'COLLECTED',label:'Record collection'});
    if (sample.state==='COLLECTED' && has('sample.receive')) actions.push({id:'RECEIVED',label:'Record receipt'});
    if (sample.state==='RECEIVED' && has('sample.process')) actions.push({id:'PROCESSING',label:'Start processing'});
    if (sample.state==='PROCESSING' && has('sample.process')) actions.push({id:'PROCESSED',label:'Complete processing'});
    if (['COLLECTED','RECEIVED','PROCESSING'].includes(sample.state) && has('sample.reject'))
      actions.push({id:'REJECTED',label:'Reject specimen'});
    if (sample.state==='REJECTED' && !sample.replacement && has('sample.collect'))
      actions.push({id:'recollect',label:'Plan replacement specimen'});
  }
  return <section className="space-y-4">
    <button onClick={close} disabled={mutation.isPending}>Back to workspace</button>
    <h2>Synthetic specimens</h2>
    {filters.order && (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-mint-border bg-mint-soft/60 px-3 py-2 text-xs text-foreground dark:bg-mint-soft">
        <span>Filtered to order <span className="lb-mono font-semibold">{filters.order}</span></span>
        <button
          type="button"
          data-lb-control="true"
          className="cursor-pointer rounded-[6px] border border-border bg-card px-2.5 py-1 text-xs font-medium text-foreground hover:bg-[var(--lb-hover-bg)]"
          onClick={() => {
            setFilters(prev => {
              const next = { ...prev };
              delete next.order;
              return next;
            });
            setPage(0);
          }}
        >
          Clear order filter
        </button>
      </div>
    )}
    <form onSubmit={e=>{e.preventDefault();scan.mutate(String(new FormData(e.currentTarget).get('barcode')).trim());}}>
      <label>Specimen barcode <input name="barcode" required /></label>
      <button disabled={scan.isPending || mutation.isPending}>Find specimen</button>
    </form>
    <label>Queue state <select value={state} onChange={e=>{setState(e.target.value);setPage(0);}}>
      <option value="">All states</option>
      {states.map(value=><option key={value}>{value}</option>)}
    </select></label>
    <label><input type="checkbox" checked={urgent} onChange={e=>{setUrgent(e.target.checked);setPage(0);}}/> Urgent only</label>
    <form onSubmit={event=>{
      event.preventDefault();
      const form=new FormData(event.currentTarget);
      const next:Record<string,string>={};
      for (const name of ['sampleNumber','order','patient']) {
        const value=String(form.get(name) ?? '').trim();
        if (value) next[name]=value;
      }
      const from=String(form.get('from') ?? '');
      const through=String(form.get('through') ?? '');
      if (from) next.from=from+'T00:00:00Z';
      if (through) next.before=new Date(Date.parse(through+'T00:00:00Z')+86400000).toISOString();
      setFilters(next);
      setPage(0);
    }}>
      <label>Sample number <input name="sampleNumber" maxLength={60}/></label>
      <label>Order identifier <input name="order" maxLength={36}/></label>
      <label>Patient identifier <input name="patient" maxLength={36}/></label>
      <label>Planned from (UTC) <input type="date" name="from"/></label>
      <label>Planned through (UTC) <input type="date" name="through"/></label>
      <button>Filter specimens</button>
    </form>
    {queue.isPending && <p role="status">Loading specimens…</p>}
    {queue.isError && <p role="alert">Specimen queue is unavailable in this workspace.</p>}
    {queue.data?.length===0 && <p>No specimens match.</p>}
    <ul>{queue.data?.map(value=><li key={value.id}>
      <button disabled={mutation.isPending} onClick={()=>setSelected(value.id)}>{value.sampleNumber}</button> {value.state} {value.urgent?'Urgent':''}
    </li>)}</ul>
    <button disabled={page===0} onClick={()=>setPage(value=>value-1)}>Previous specimens</button>
    <button disabled={queue.data?.length!==25} onClick={()=>setPage(value=>value+1)}>Next specimens</button>
    {scan.isError && <p role="alert">{scan.error.message}</p>}
    {detail.isError && <p role="alert">The selected specimen is unavailable.</p>}
    {sample && <section aria-label="Selected specimen">
      <h3>{sample.sampleNumber}</h3>
      <p>{sample.cancelled?'Cancelled':sample.state} · Order {sample.order}</p>
      <p>Patient identifier {sample.patient}</p>
      {sample.replaces && <button onClick={()=>setSelected(sample.replaces!)}>Open original specimen</button>}
      {sample.replacement && <button onClick={()=>setSelected(sample.replacement!)}>Open replacement specimen</button>}
      {['sample.reject','sample.process','sample.label'].some(has) &&
        <button onClick={()=>setVerify(value=>!value)}>Re-verify MFA</button>}
      {verify && <AccessReauthPrompt revision={revision} onVerified={session=>{setVerify(false);onSessionUpdate(session);}}/>}
      {actions.length>0 && <form key={sample.id} onSubmit={e=>submit(e,sample)}>
        <label>Specimen action <select name="action">{actions.map(action=>
          <option key={action.id} value={action.id}>{action.label}</option>)}</select></label>
        <label>Confirm patient identifier <input name="patient" required /></label>
        <label>Confirm sample number <input name="sample" required /></label>
        {reasons.data && <label>Rejection reason <select name="rejectionCode"><option value="">Choose reason</option>
          {reasons.data.map(value=><option key={value.code} value={value.code}>{value.description}</option>)}</select></label>}
        <label>Reason or note <input name="reason" maxLength={500} /></label>
        <button disabled={mutation.isPending}>Record specimen action</button>
      </form>}
      {has('sample.label') && !sample.cancelled && sample.state!=='REJECTED' && <form onSubmit={e=>submit(e,sample)}>
        <label>Label action <select name="action"><option value="issue-label">Generate label</option>
          <option value="reprint-label">Reprint label</option></select></label>
        <label>Reprint reason <input name="reason" maxLength={500} /></label>
        <button disabled={mutation.isPending}>Download specimen label</button>
      </form>}
      {mutation.isError && <p role="alert">{mutation.error.message}</p>}
      {mutation.isSuccess && <p role="status">Specimen request recorded.</p>}
      <h4>Specimen history</h4>
      <ol>{history.data?.map(entry=><li key={entry.version}>{entry.state} · {entry.recordedAt} {entry.reason}</li>)}</ol>
    </section>}
  </section>;
}
