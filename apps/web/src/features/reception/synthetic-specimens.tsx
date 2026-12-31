'use client';

import { type ComponentProps, type FormEvent, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { Alert, Badge, Button, ConfirmDialog, DataTable } from '@/components/ui';
import { AccessReauthPrompt } from '../organization/access-reauth';
import { CommercialApiError, getJson, readProblemCode } from '../price-draft-preview/api';

const states=['PENDING_COLLECTION','COLLECTED','RECEIVED','PROCESSING','PROCESSED','REJECTED'] as const;
const stateNames:Record<string,string>={
  PENDING_COLLECTION:'Pending collection',COLLECTED:'Collected',RECEIVED:'Received',
  PROCESSING:'Processing',PROCESSED:'Processed',REJECTED:'Rejected',
};
const specimen=z.object({
  id:z.uuid(),patient:z.uuid(),order:z.uuid(),sampleNumber:z.string(),state:z.enum(states),
  version:z.number().int(),urgent:z.boolean(),replaces:z.uuid().nullish(),replacement:z.uuid().nullish(),
  cancelled:z.boolean(),plannedAt:z.string(),replacementReason:z.string().nullish(),
});
const event=z.object({state:z.string(),version:z.number(),recordedAt:z.string(),reason:z.string().nullish()});
const reason=z.object({code:z.string(),description:z.string()});
const patientSummary=z.object({id:z.uuid(),fullName:z.string(),patientNo:z.string()});
const labelEvent=z.object({id:z.uuid(),kind:z.string(),reason:z.string().nullish(),recordedAt:z.string()});
type Specimen=z.infer<typeof specimen>;
type Props={
  revision:string;
  permissions:string[];
  close:()=>void;
  onSessionUpdate:ComponentProps<typeof AccessReauthPrompt>['onVerified'];
  initialOrder?:string;
  onInitialOrderConsumed?:()=>void;
  onOpenWorklist?:(sampleNumber:string)=>void;
};
const endpoint='/api/v1/reception/synthetic/specimens';

async function call(revision:string,path:string,body?:object,key?:string,abort?:AbortSignal) {
  const headers=new Headers({'X-Context-Revision':revision});
  const timeout=AbortSignal.timeout(15000);
  const signal=abort?AbortSignal.any([abort,timeout]):timeout;
  if (body) {
    const csrf=await fetch('/api/v1/auth/csrf',{signal,cache:'no-store'});
    if (!csrf.ok) throw new Error('Refresh the session before continuing.');
    headers.set('X-CSRF-TOKEN',z.object({token:z.string()}).parse(await csrf.json()).token);
    headers.set('Idempotency-Key',key!);
    headers.set('Content-Type','application/json');
  }
  const response=await fetch(endpoint+path,{headers,signal,cache:'no-store',
    method:body?'POST':'GET',body:body && JSON.stringify(body)});
  if (!response.ok) throw new CommercialApiError(response.status,await readProblemCode(response));
  return response;
}
function failure(error:unknown) {
  if(error instanceof CommercialApiError) {
    if(error.code==='FRESH_MFA_REQUIRED') return 'Verify MFA and retry this action.';
    if(error.status===409) return 'The specimen or session changed. Reopen the specimen before trying again.';
    if(error.status===404) return 'No matching specimen is available in this branch.';
    if(error.status===403) return 'Check your specimen permissions for this branch.';
  }
  return 'Check the specimen details and try again.';
}
const time=(value:string)=>new Date(value).toLocaleString();

export function SyntheticSpecimens({revision,permissions,close,onSessionUpdate,initialOrder,onInitialOrderConsumed,onOpenWorklist}:Props) {
  const cache=useQueryClient();
  const has=(code:string)=>permissions.includes(code);
  const [selected,setSelected]=useState<string>();
  const selectedHeading=useRef<HTMLHeadingElement>(null);
  const [state,setState]=useState('');
  const [page,setPage]=useState(0);
  const [urgent,setUrgent]=useState(false);
  const [search,setSearch]=useState('');
  const [term,setTerm]=useState('');
  const [patientFilter,setPatientFilter]=useState<z.infer<typeof patientSummary>>();
  const [validation,setValidation]=useState('');
  const [labelHistory,setLabelHistory]=useState(false);
  const [confirmation,setConfirmation]=useState<{path:string;body:object;label:string;sample:string}>();
  useEffect(()=>{
    const timer=setTimeout(()=>setTerm(search.trim()),250);
    return ()=>clearTimeout(timer);
  },[search]);
  const [filters,setFilters]=useState<Record<string,string>>(():Record<string,string>=>initialOrder?{order:initialOrder}:{});
  useEffect(()=>{
    if(initialOrder) onInitialOrderConsumed?.();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[]);
  const [verify,setVerify]=useState(false);
  const retry=useRef<{request:string;key:string}>(undefined);
  const submitting=useRef(false);
  const key=['synthetic-specimens',revision];
  const queue=useQuery({queryKey:[...key,state,page,urgent,filters,patientFilter?.id],gcTime:0,retry:false,queryFn:async({signal})=>{
    const params=new URLSearchParams({...filters,page:String(page),...(patientFilter?{patient:patientFilter.id}:{})});
    if (state) params.set('state',state);
    if (urgent) params.set('urgent','true');
    return z.array(specimen).parse(await (await call(revision,'?'+params,undefined,undefined,signal)).json());
  }});
  const detail=useQuery({queryKey:[...key,selected,'detail'],enabled:!!selected,gcTime:0,retry:false,
    queryFn:async({signal})=>specimen.parse(await (await call(revision,'/'+selected,undefined,undefined,signal)).json())});
  const history=useQuery({queryKey:[...key,selected,'history'],enabled:!!selected,gcTime:0,retry:false,
    queryFn:async({signal})=>z.array(event).parse(await (await call(revision,'/'+selected+'/events',undefined,undefined,signal)).json())});
  const labels=useQuery({queryKey:[...key,selected,'label-history'],enabled:!!selected&&labelHistory&&has('sample.label'),gcTime:0,retry:false,
    queryFn:async({signal})=>z.array(labelEvent).parse(await (await call(revision,'/'+selected+'/label-history',undefined,undefined,signal)).json())});
  const reasons=useQuery({queryKey:[...key,'reasons'],enabled:!!selected&&has('sample.reject'),gcTime:0,retry:false,
    queryFn:async({signal})=>z.array(reason).parse(await (await call(revision,'/rejection-reasons',undefined,undefined,signal)).json())});
  const patient=useQuery({queryKey:[...key,detail.data?.patient,'patient'],enabled:has('patient.read')&&!!detail.data,gcTime:0,retry:false,
    queryFn:async({signal})=>patientSummary.parse(await getJson('patients/'+detail.data!.patient+'?receptionSelection=true',revision,signal))});
  const patientSearch=useQuery({queryKey:[...key,'patient-search',term],enabled:has('patient.read')&&!patientFilter&&term.length>=2,
    gcTime:0,retry:false,queryFn:async({signal})=>{
      const response=await fetch('/api/v1/auth/csrf',{signal,cache:'no-store'});
      if(!response.ok) throw new CommercialApiError(response.status);
      const {token}=z.object({token:z.string()}).parse(await response.json());
      const match=/^PAT-/i.test(term)?{patientNo:term}:{name:term};
      const result=await fetch('/api/v1/patients/search',{method:'POST',signal,cache:'no-store',
        headers:{'X-CSRF-TOKEN':token,'X-Context-Revision':revision,'Content-Type':'application/json'},
        body:JSON.stringify({...match,page:0,size:6})});
      if(!result.ok) throw new CommercialApiError(result.status);
      return z.object({items:z.array(patientSummary)}).parse(await result.json()).items;
    }});
  const scan=useMutation({mutationFn:async(value:string)=>specimen.parse(
    await (await call(revision,'/scan?barcode='+encodeURIComponent(value))).json()),
  onSuccess:value=>openSample(value.id)});
  const mutation=useMutation({
    mutationFn:async({path,body,label,print}:{path:string;body:object;label?:Specimen;print?:boolean})=>{
      const signature=JSON.stringify([path,body]);
      if (retry.current?.request!==signature) retry.current={request:signature,key:crypto.randomUUID()};
      const response=await call(revision,path,body,retry.current.key);
      if (label) {
        const url=URL.createObjectURL(await response.blob());
        if(print){
          const frame=document.createElement('iframe');
          frame.hidden=true;
          frame.title='Specimen label';
          frame.onload=()=>frame.contentWindow?.print();
          frame.src=url;
          document.body.append(frame);
          setTimeout(()=>frame.remove(),60_000);
        }else{
          const link=document.createElement('a');
          link.href=url;
          link.download=label.sampleNumber+'.pdf';
          link.click();
        }
        setTimeout(()=>URL.revokeObjectURL(url),60_000);
      } else if (path.endsWith('/recollect')) openSample(specimen.parse(await response.json()).id);
    },
    onSuccess:async()=>{
      retry.current=undefined;
      await cache.invalidateQueries({queryKey:key});
    },
    onSettled:()=>{submitting.current=false;},
  });
  function openSample(id:string) {
    setSelected(id);setValidation('');setLabelHistory(false);
  }
  function submit(form:FormEvent<HTMLFormElement>,sample:Specimen) {
    form.preventDefault();
    if (submitting.current) return;
    const data=new FormData(form.currentTarget);
    const action=String(data.get('action'));
    const explanation=String(data.get('reason') ?? '').trim();
    setValidation('');
    if (action==='issue-label' || action==='reprint-label') {
      if (action==='reprint-label' && !explanation) {setValidation('Enter a reason for reprinting.');return;}
      submitting.current=true;
      const trigger=(form.nativeEvent as SubmitEvent).submitter;
      mutation.mutate({path:'/'+sample.id+'/label',body:action==='issue-label'?{}:{reason:explanation},label:sample,
        print:trigger instanceof HTMLButtonElement&&trigger.value==='print'});
    } else {
      if (!patient.data||patient.data.id!==sample.patient||
          String(data.get('patient')).trim().toUpperCase()!==patient.data.patientNo.toUpperCase()) {
        setValidation('The patient number does not match this specimen. Check the patient and try again.');
        return;
      }
      const request={path:'/'+sample.id+(action==='recollect'?'/recollect':'/events/'+action),body:{
        patient:sample.patient,order:sample.order,sampleNumber:String(data.get('sample')).trim().toUpperCase(),expectedVersion:sample.version,
        reason:explanation || null,rejectionCode:data.get('rejectionCode') || null,
      }};
      if(action==='REJECTED'||action==='recollect'){
        setConfirmation({...request,label:action==='REJECTED'?'Reject specimen':'Plan replacement specimen',sample:sample.sampleNumber});
        return;
      }
      submitting.current=true;
      mutation.mutate(request);
    }
  }
  const sample=detail.data;
  useEffect(()=>{
    if(sample?.id===selected) selectedHeading.current?.focus();
  },[sample?.id,selected]);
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
    <Button variant="ghost" size="sm" onClick={close} disabled={mutation.isPending}>Back to workspace</Button>
    <div className="flex items-center gap-2"><h2 className="text-xl font-semibold">Specimens</h2><Badge>Demo</Badge></div>
    {filters.order && (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-mint-border bg-mint-soft/60 px-3 py-2 text-xs text-foreground dark:bg-mint-soft">
        <span>Showing specimens for the selected booking</span>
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
    <div className="grid gap-3 rounded-lg border border-border bg-card p-3 md:grid-cols-2">
      <form className="flex items-end gap-2" onSubmit={e=>{e.preventDefault();scan.mutate(String(new FormData(e.currentTarget).get('barcode')).trim());}}>
        <label className="min-w-0 flex-1">Specimen barcode <input name="barcode" required autoComplete="off" /></label>
        <Button type="submit" variant="mint" loading={scan.isPending} disabled={mutation.isPending}>Find specimen</Button>
      </form>
      {has('patient.read')&&<div>
        {patientFilter?<div className="flex flex-wrap items-center gap-2">
          <span>{patientFilter.fullName} · {patientFilter.patientNo}</span>
          <Button size="sm" variant="secondary" onClick={()=>{setPatientFilter(undefined);setSearch('');setPage(0);}}>Clear patient filter</Button>
        </div>:<>
          <label>Find a patient <input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Name or patient number" /></label>
          {term===search.trim()&&patientSearch.isFetching&&<p role="status">Searching patients…</p>}
          {term===search.trim()&&patientSearch.isError&&<p role="alert">Patient search is unavailable.</p>}
          {term===search.trim()&&patientSearch.data?.length===0&&<p>No matching patients.</p>}
          {term===search.trim()&&patientSearch.data?.map(match=><Button key={match.id} size="sm" variant="ghost"
            onClick={()=>{setPatientFilter(match);setPage(0);}}>{match.fullName} · {match.patientNo}</Button>)}
        </>}
      </div>}
    </div>
    <div role="group" aria-label="Specimen queue state" className="flex flex-wrap gap-1 border-b border-border pb-2">
      {['',...states].map(value=><Button key={value} size="sm" aria-pressed={state===value}
        variant={state===value?'primary':'ghost'} onClick={()=>{setState(value);setPage(0);}}>{stateNames[value]??'All specimens'}</Button>)}
    </div>
    <label><input type="checkbox" checked={urgent} onChange={e=>{setUrgent(e.target.checked);setPage(0);}}/> Urgent only</label>
    <form className="flex flex-wrap items-end gap-3" onSubmit={event=>{
      event.preventDefault();
      const form=new FormData(event.currentTarget);
      const next:Record<string,string>=filters.order?{order:filters.order}:{};
      const from=String(form.get('from') ?? '');
      const through=String(form.get('through') ?? '');
      if (from) next.from=from+'T00:00:00Z';
      if (through) next.before=new Date(Date.parse(through+'T00:00:00Z')+86400000).toISOString();
      setFilters(next);
      setPage(0);
    }}>
      <label>Planned from (UTC) <input type="date" name="from"/></label>
      <label>Planned through (UTC) <input type="date" name="through"/></label>
      <Button type="submit" variant="secondary">Filter specimens</Button>
    </form>
    {queue.isPending && <p role="status">Loading specimens…</p>}
    {queue.isError && <p role="alert">Specimen queue is unavailable in this workspace.</p>}
    {queue.data?.length===0 && <p>No specimens match.</p>}
    {!!queue.data?.length&&<DataTable ariaLabel="Specimen queue" className="[&_td]:p-2 [&_th]:bg-muted [&_th]:p-2">
      <thead><tr>{['Sample number','Planned','Priority','Status'].map(label=><th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{queue.data.map(value=><tr key={value.id} className="border-t border-border" aria-selected={selected===value.id}>
        <td><Button variant="secondary" size="sm" className="lb-mono" disabled={mutation.isPending} onClick={()=>openSample(value.id)}>{value.sampleNumber}</Button></td>
        <td className="whitespace-nowrap">{time(value.plannedAt)}</td>
        <td><Badge tone={value.urgent?'warning':'neutral'}>{value.urgent?'Urgent':'Routine'}</Badge></td>
        <td><Badge tone={value.cancelled||value.state==='REJECTED'?'danger':value.state==='PROCESSED'?'mint':'neutral'}>
          {value.cancelled?'Cancelled':stateNames[value.state]}</Badge></td>
      </tr>)}</tbody>
    </DataTable>}
    <div className="flex flex-wrap gap-2">
      <Button variant="secondary" size="sm" disabled={page===0} onClick={()=>setPage(value=>value-1)}>Previous specimens</Button>
      <Button variant="secondary" size="sm" disabled={queue.data?.length!==25} onClick={()=>setPage(value=>value+1)}>Next specimens</Button>
    </div>
    {scan.isError && <Alert tone="danger" role="alert">{failure(scan.error)}</Alert>}
    {selected&&detail.isPending&&<p role="status">Opening specimen…</p>}
    {detail.isError && <p role="alert">The selected specimen is unavailable.</p>}
    {sample && <section aria-label="Selected specimen" className="space-y-3 rounded-lg border border-border bg-card p-3">
      <h3 ref={selectedHeading} tabIndex={-1} className="lb-mono scroll-mt-36 break-all font-semibold">{sample.sampleNumber}</h3>
      <Badge tone={sample.state==='REJECTED'?'danger':'neutral'}>{sample.cancelled?'Cancelled':stateNames[sample.state]}</Badge>
      {patient.data?<p><strong>{patient.data.fullName}</strong> · <span className="lb-mono">{patient.data.patientNo}</span></p>:
        <p className="text-sm text-muted-foreground">{patient.isFetching?'Opening patient identity…':'Patient identity is unavailable with your current access.'}</p>}
      {sample.replacementReason&&<p className="text-sm">{sample.replacementReason}</p>}
      <div className="flex flex-wrap gap-2">
      {sample.replaces && <Button size="sm" variant="secondary" onClick={()=>openSample(sample.replaces!)}>Open original specimen</Button>}
      {sample.replacement && <Button size="sm" variant="secondary" onClick={()=>openSample(sample.replacement!)}>Open replacement specimen</Button>}
      {!sample.cancelled&&['RECEIVED','PROCESSING','PROCESSED'].includes(sample.state)&&onOpenWorklist&&
        <Button size="sm" variant="secondary" onClick={()=>onOpenWorklist(sample.sampleNumber)}>Open laboratory worklist</Button>}
      {['sample.reject','sample.process','sample.label'].some(has) &&
        <Button size="sm" variant="secondary" onClick={()=>setVerify(value=>!value)}>Re-verify MFA</Button>}
      </div>
      {verify && <AccessReauthPrompt revision={revision} onVerified={session=>{setVerify(false);onSessionUpdate(session);}}/>}
      {actions.length>0 && <form key={sample.id+':'+sample.version} className="flex flex-wrap items-end gap-3" onSubmit={e=>submit(e,sample)}>
        <label>Specimen action <select name="action">{actions.map(action=>
          <option key={action.id} value={action.id}>{action.label}</option>)}</select></label>
        <label>Confirm patient number <input name="patient" autoComplete="off" required disabled={!patient.data}/></label>
        <label>Confirm sample number <input name="sample" required /></label>
        {reasons.data && <label>Rejection reason <select name="rejectionCode"><option value="">Choose reason</option>
          {reasons.data.map(value=><option key={value.code} value={value.code}>{value.description}</option>)}</select></label>}
        <label>Reason or note <input name="reason" maxLength={500} /></label>
        <Button type="submit" variant="mint" loading={mutation.isPending} disabled={!patient.data}>Record specimen action</Button>
      </form>}
      {has('sample.label') && !sample.cancelled && sample.state!=='REJECTED' && <form className="flex flex-wrap items-end gap-3" onSubmit={e=>submit(e,sample)}>
        <label>Label action <select name="action"><option value="issue-label">Generate label</option>
          <option value="reprint-label">Reprint label</option></select></label>
        <label>Reprint reason <input name="reason" maxLength={500} /></label>
        <Button type="submit" variant="secondary" disabled={mutation.isPending}>Download specimen label</Button>
        <Button type="submit" value="print" variant="secondary" disabled={mutation.isPending}>Print specimen label</Button>
      </form>}
      {validation&&<Alert tone="danger" role="alert">{validation}</Alert>}
      {mutation.isError && <Alert tone="danger" role="alert">{failure(mutation.error)}</Alert>}
      {mutation.isSuccess && <p role="status">Specimen request recorded.</p>}
      <h4 className="font-medium">Specimen history</h4>
      {history.isError&&<p role="alert">Specimen history is unavailable.</p>}
      <ol className="space-y-1 text-sm">{history.data?.map(entry=><li key={entry.version}>
        <strong>{stateNames[entry.state]??entry.state}</strong> · {time(entry.recordedAt)} {entry.reason}</li>)}</ol>
      {has('sample.label')&&<Button size="sm" variant="secondary" aria-expanded={labelHistory}
        onClick={()=>setLabelHistory(show=>!show)}>Label history</Button>}
      {labelHistory&&<div className="text-sm">
        {labels.isPending&&<p role="status">Loading label history…</p>}
        {labels.isError&&<p role="alert">Label history is unavailable.</p>}
        {labels.data?.length===0&&<p>No labels recorded.</p>}
        <ol>{labels.data?.map(entry=><li key={entry.id}>{entry.kind==='REPRINTED'?'Reprinted':'Issued'} · {time(entry.recordedAt)} {entry.reason}</li>)}</ol>
      </div>}
    </section>}
    <ConfirmDialog open={!!confirmation} title={confirmation?.label??''}
      description={patient.data?patient.data.fullName+' · '+patient.data.patientNo+' · '+confirmation?.sample:confirmation?.sample}
      confirmLabel={confirmation?.label??''} onCancel={()=>setConfirmation(undefined)} onConfirm={()=>{
        if(!confirmation||submitting.current) return;
        setConfirmation(undefined);submitting.current=true;mutation.mutate({path:confirmation.path,body:confirmation.body});
      }}/>
  </section>;
}
