'use client';

import {useEffect, useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {CommercialApiError,getJson,mutateJson} from '../price-draft-preview/api';
import {AccessReauthPrompt} from '../organization/access-reauth';
import type {Session} from '@/lib/api/session';

const labels={visits:'Visits',pendingSamples:'Pending specimens',pendingTests:'Pending tests',
  pendingApprovals:'Awaiting authorization',overdueTests:'Overdue tests',releasedReports:'Reports released'};
const amounts={billed:'Billed after adjustments',collected:'Collected',refunded:'Refunded',net:'Net collected',outstanding:'Outstanding through day'};
type Day=Partial<Record<keyof typeof labels,number>>&{date:string;zone:string;money?:Record<string,string>[]};
type Job={id:string;state:string;createdAt:string;attempts:number;errorCode?:string;nextRun?:string;successor?:string;requester:boolean};
type Event={id:string;at:string;actorId?:string;entityType:string;action:string;entityId:string;scope:string};
type Backup={checkedAt?:string;completedAt?:string;outcome:string};
type DashboardTab='Daily'|'Audit'|'Jobs'|'Backup';
type Props={context:string;branch:string;permissions:string[];backup:boolean;initialTab?:DashboardTab;onTabChange?:(tab:DashboardTab)=>void;close:()=>void;
  onSessionUpdate:(s:Session)=>void;open:(task:string)=>void};
const button='rounded-[8px] border border-[var(--lb-divider-strong)] bg-card px-3 py-1.5 text-sm font-medium text-foreground transition-colors disabled:opacity-50 hover:bg-[var(--lb-hover-bg)]';
const stamp=(value:string)=>new Date(value).toLocaleString();
export function Dashboard({context,branch,permissions,backup,initialTab,onTabChange,close,onSessionUpdate,open}:Props){
  const can=(code:string)=>permissions.includes(code);
  const tabs=(['Daily','Audit','Jobs','Backup'] as const).filter((_,i)=>[can('dashboard.read'),can('audit.read'),can('jobs.read'),backup][i]);
  const [tab,setTab]=useState<DashboardTab>(initialTab && tabs.includes(initialTab) ? initialTab : tabs[0]);
  useEffect(()=>{
    if(initialTab && tabs.includes(initialTab) && initialTab !== tab){
      setTab(initialTab);
      setPage(0);setTarget(undefined);setMessage('');setVerify(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[initialTab]);
  const [date,setDate]=useState('');
  const [state,setState]=useState('FAILED');
  const [page,setPage]=useState(0);
  const [action,setAction]=useState('');
  const [target,setTarget]=useState<Job>();
  const [reason,setReason]=useState('');
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const [verify,setVerify]=useState(false);
  const [key,setKey]=useState('');
  const auditDate=date||new Date().toISOString().slice(0,10);
  const from=new Date(auditDate+'T00:00:00Z');
  const audit=new URLSearchParams({from:from.toISOString(),to:new Date(+from+86400000).toISOString(),page:String(page)});
  if(action)audit.set('action',action);
  const path=tab==='Daily'?'dashboard'+(date?'?date='+date:''):tab==='Jobs'?'admin/jobs?state='+state+'&page='+page:
    tab==='Backup'?'admin/backups':'audit-events?'+audit;
  const query=useQuery({queryKey:['operations',context,path],retry:false,gcTime:0,
    queryFn:({signal})=>getJson(path,context,signal),refetchInterval:tab==='Jobs'&&!target?15000:false});
  const day=tab==='Daily'?(query.data as {branches:Day[]}|undefined)?.branches[0]:undefined;
  const jobs=tab==='Jobs'?query.data as Job[]|undefined:undefined;
  const events=tab==='Audit'?query.data as Event[]|undefined:undefined;
  const check=tab==='Backup'?query.data as Backup|undefined:undefined;
  function reset(){setPage(0);setTarget(undefined);setMessage('');setVerify(false);}
  async function retry(){
    if(!target||busy||!reason.trim())return;
    setBusy(true);
    try{
      const next=await mutateJson('POST','admin/jobs/'+target.id+'/retry',context,{reason:reason.trim()},key) as {id:string};
      reset();setMessage('Retry queued. Open Report history to check generation.');
      try{await mutateJson('POST','reports/'+next.id+'/generate',context,{},crypto.randomUUID());
        setMessage('Generation requested. Check Report history for the released file.');}catch{/* Pending work stays resumable. */}
      await query.refetch();
    }catch(e){
      if(e instanceof CommercialApiError&&e.status===403){setVerify(true);setMessage('Check access and verify before retrying.');}
      else setMessage('Refresh jobs. If the report inputs changed, review the authorized results again.');
    }finally{setBusy(false);}
  }
  return <section className="mx-auto grid max-w-6xl gap-4 p-5">
    <header className="flex flex-wrap items-center gap-3"><button className={button} onClick={close}>Back</button>
      <h2 className="mr-auto text-xl font-semibold">Dashboard · {branch}</h2>
      <button className={button} onClick={()=>void query.refetch()}>Refresh</button></header>
    <nav aria-label="Dashboard sections" className="flex flex-wrap gap-2">{tabs.map(t=><button key={t} type="button" data-lb-control="true" className={button+(t===tab?' !border-primary !bg-primary !text-primary-foreground':'')}
      aria-pressed={t===tab} onClick={()=>{reset();setTab(t);onTabChange?.(t);}}>{t}</button>)}</nav>
    <div className="flex flex-wrap items-center gap-3">
    {(tab==='Daily'||tab==='Audit')&&<label>{tab==='Daily'?'Branch date':'Audit date (UTC)'} <input className={button} type="date"
      value={date||(tab==='Daily'?day?.date??'':auditDate)} onChange={e=>{setDate(e.target.value);reset();}}/></label>}
    {tab==='Audit'&&<form onSubmit={e=>{e.preventDefault();setAction(String(new FormData(e.currentTarget).get('action')).trim());reset();}}>
      <input className={button} aria-label="Exact action" placeholder="Exact action" name="action" defaultValue={action} maxLength={120}/>
      <button className={button}>Filter</button></form>}
    {tab==='Jobs'&&<label>Report jobs <select className={button} value={state} onChange={e=>{setState(e.target.value);reset();}}>
      {['FAILED','PENDING','RELEASED'].map(s=><option key={s}>{s}</option>)}</select></label>}
    </div>
    {message&&<p role="status">{message}</p>}
    {verify&&<AccessReauthPrompt revision={context} onVerified={s=>{onSessionUpdate(s);setVerify(false);setMessage('Verified. Confirm the retry to continue.');}}/>}
    {query.isError?<p role="alert">Unable to load this view. Refresh or reopen the workspace to check access.</p>:
      query.isPending?<p>Loading…</p>:<>
    {day&&<>
      <p>Activity in {day.zone}. Pending and overdue counts show current progress for work created that day.</p>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">{(Object.keys(labels) as (keyof typeof labels)[]).map(k=>
        day[k]!==undefined&&<div className="rounded-lg border p-4" key={k}>{labels[k]}<strong className="block text-2xl">{day[k]}</strong></div>)}</div>
      {day.money?.map(row=><section key={row.currency}><h3 className="font-semibold">{row.currency}</h3>
        <dl className="flex flex-wrap gap-6">{Object.entries(amounts).map(([k,label])=>row[k]!==undefined&&
          <div key={k}><dt>{label}</dt><dd className="font-semibold tabular-nums">{row[k]}</dd></div>)}</dl></section>)}
      {day.money?.length===0&&<p>No financial postings through this date.</p>}
      <p>Only permitted totals appear. Switch branches from the workspace.</p>
      <div className="flex flex-wrap gap-2">{day.pendingSamples!==undefined&&<button className={button} onClick={()=>open('samples')}>Specimen tracking</button>}
        {day.pendingTests!==undefined&&<button className={button} onClick={()=>open('work')}>Laboratory worklist</button>}
        {day.releasedReports!==undefined&&<button className={button} onClick={()=>open('reports')}>Report history</button>}</div>
    </>}
    {check&&<section><h3>Organization backup · {check.outcome}</h3>
      {check.checkedAt&&<p>Checked {stamp(check.checkedAt)}</p>}
      {check.completedAt?<p>Completed {stamp(check.completedAt)} · {Math.max(0,Math.floor((Date.now()-Date.parse(check.completedAt))/3600000))} hours ago</p>:
        <p>Backup age unknown. Ask the operator to verify the backup.</p>}</section>}
    {events?.map(e=><div key={e.id} className="border-b py-2 text-sm"><strong>{e.action}</strong> · {stamp(e.at)} · {e.scope}
      <p>{e.entityType} {e.entityId} · Actor {e.actorId??'Unavailable'}</p></div>)}
    {jobs?.map(j=><div key={j.id} className="border-b py-2 text-sm">
      <strong>{j.state}</strong> · {stamp(j.createdAt)} · {j.attempts} attempts · {j.id}
      {j.errorCode&&<p>{j.errorCode.replaceAll('_',' ')} · Check Report history before retrying.</p>}
      {j.nextRun&&<p>Next check {stamp(j.nextRun)}</p>}
      {j.successor?<p>Retried as {j.successor}</p>:j.state==='FAILED'&&j.requester&&
        ['jobs.retry','report.release','report.read'].every(can)&&<button className={button} onClick={()=>{
          setTarget(j);setReason('');setKey(crypto.randomUUID());setMessage('');}}>Retry report</button>}</div>)}
    {target&&<form className="grid gap-2" onSubmit={e=>{e.preventDefault();void retry();}}>
      <label>Reason to retry {target.id} <input required maxLength={250} className={button} value={reason}
        onChange={e=>{setReason(e.target.value);setKey(crypto.randomUUID());}}/></label>
      <button className={button} disabled={busy||verify||query.isFetching||!reason.trim()}>Confirm retry and release unchanged report</button>
      <button type="button" className={button} onClick={()=>setTarget(undefined)}>Cancel</button></form>}
    {(jobs||events)&&<div className="flex items-center gap-3">{!(jobs??events)?.length&&<p>No matching records.</p>}
      <button className={button} disabled={!page} onClick={()=>setPage(page-1)}>Previous</button>
      <button className={button} disabled={(jobs??events)?.length!==25} onClick={()=>setPage(page+1)}>Next</button></div>}
    </>}
  </section>;
}
