'use client';

import {useEffect,useRef,useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {Alert,Badge,Button,ConfirmDialog,DataTable} from '@/components/ui';
import {CommercialApiError,getJson,mutateJson} from '../price-draft-preview/api';
import {AccessReauthPrompt} from '../organization/access-reauth';
import type {Session} from '@/lib/api/session';

type Row={item:string;result:string;order:string;patientName:string;patientNumber:string;testName:string;
  eligibility:{eligible:boolean;blockers:string[]}};
type Entry={id:string;number:number;order:string;name:string;state:string;superseded:boolean;
  requester:boolean;awaitingMfa:boolean;previous?:string;recovery?:string;
  patientNumber:string;createdAt:string;releasedAt:string|null;items:{test:string;item:string}[]};
type Proof={digest:string}&({pdf:string}|{pages:string[]});
const input='min-w-28';
const button='rounded-lg border border-border bg-card px-3 py-2 text-sm font-medium hover:bg-muted disabled:opacity-40';
const primary='rounded-lg border border-mint-border bg-[#6bff91] px-3 py-2 text-sm font-medium text-[#111111] disabled:opacity-40';
const layoutLabels={heading:'Laboratory heading',contact:'Contact details',footer:'Footer text',
  left:'Left margin',right:'Right margin',top:'Top margin',bottom:'Bottom margin',font:'Font size'};
const initial={mode:'DIGITAL',heading:'Synthetic laboratory',contact:'',footer:'Synthetic sample only',
  left:14,right:14,top:14,bottom:14,font:10,partial:false,combined:false,requirePaid:true,
  background:null as string|null,logo:null as string|null};
type Template={version:number;id:string;organization:boolean;layout:typeof initial};
type Access={context:string;permissions:string[]};

// The synthetic scanner emits the compact specimen UUID. Both report
// endpoints also accept the human-readable number printed on its label.
function reportSearch(value:string){
  return value.trim().replace(/^([a-f0-9]{8})([a-f0-9]{4})([a-f0-9]{4})([a-f0-9]{4})([a-f0-9]{12})$/i,
    'SYN-$1-$2-$3-$4-$5');
}

async function reportFile(context:string,entry:Entry,print:boolean,signal:AbortSignal){
  const response=await fetch('/api/v1/reports/'+entry.id+'/file?print='+print,
    {headers:{'X-Context-Revision':context},cache:'no-store',redirect:'error',signal});
  if(!response.ok)throw new CommercialApiError(response.status);
  const bytes=await response.blob();
  signal.throwIfAborted();
  return URL.createObjectURL(bytes);
}

function deliverFile(url:string,entry:Entry,print:boolean){
  if(print){
    const frame=document.createElement('iframe');
    frame.hidden=true;
    frame.title='Report print';
    frame.onload=()=>frame.contentWindow?.print();
    frame.src=url;
    document.body.append(frame);
    setTimeout(()=>frame.remove(),60000);
  }else{
    const anchor=document.createElement('a');
    anchor.href=url;
    anchor.download='SYN-'+entry.number+'.pdf';
    anchor.click();
  }
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}
function Pdf({pdf}:{pdf:string}){
  const [url,setUrl]=useState('');
  useEffect(()=>{
    const next=URL.createObjectURL(new Blob([Uint8Array.from(atob(pdf),c=>c.charCodeAt(0))],{type:'application/pdf'}));
    setUrl(next);
    return ()=>URL.revokeObjectURL(next);
  },[pdf]);
  return url?<iframe title="Synthetic preview" src={url} className="w-full h-[65vh]"/>:null;
}

export function ReportHistory({context,permissions,patient,amend,generate,query='',generation=0}:Access&{
  patient?:string;amend?:(e:Entry)=>void;generate?:(id:string)=>void;query?:string;generation?:number}){
  const [page,setPage]=useState(0);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [preview,setPreview]=useState<{url:string;number:number}>();
  const active=useRef<AbortController|null>(null);
  useEffect(()=>()=>active.current?.abort(),[context]);
  useEffect(()=>()=>{if(preview)URL.revokeObjectURL(preview.url);},[preview]);
  const rows=useQuery<Entry[]>({queryKey:['reports',context,patient,query,page,generation],gcTime:0,retry:false,
    refetchInterval:state=>state.state.data?.some(r=>r.state==='PENDING'&&r.requester&&!r.awaitingMfa&&!r.recovery?.endsWith('REQUIRED'))?5000:false,
    queryFn:({signal})=>getJson('reports?'+new URLSearchParams({page:String(page),q:reportSearch(query).replace(/^SYN-(\d+)$/i,'$1'),...(patient?{patient}:{})}),
      context,signal) as Promise<Entry[]>});
  function open(entry:Entry,action:'preview'|'print'|'download'){
    if(active.current)return;
    setError('');setNotice('');
    const controller=new AbortController();
    active.current=controller;
    void reportFile(context,entry,action==='print',AbortSignal.any([controller.signal,AbortSignal.timeout(20000)])).then(url=>{
      if(action==='preview'){
        setPreview({url,number:entry.number});
        return;
      }
      deliverFile(url,entry,action==='print');
      setNotice(action==='print'?'Opening the print dialog for SYN-'+entry.number+'.':'Downloaded SYN-'+entry.number+'.');
    }).catch(()=>{
      if(!controller.signal.aborted)setError('File unavailable. Check your branch and reporting permissions.');
    }).finally(()=>{if(active.current===controller)active.current=null;});
  }
  if(rows.isError)return <p role="alert">Report history unavailable.</p>;
  return <div className="space-y-2">
    {error&&<p role="alert">{error}</p>}
    {notice&&<p role="status">{notice}</p>}
    {rows.isFetching&&<p>Loading reports…</p>}
    {rows.data?.length===0&&<p>No reports found.</p>}
    {!!rows.data?.length&&<DataTable ariaLabel="Report archive" className="[&_td]:p-2 [&_th]:bg-muted [&_th]:p-2">
      <thead><tr>{['Patient','Report','Date','Status','Actions'].map(label=><th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{rows.data.filter(e=>!patient||e.state==='RELEASED').map(e=>
      <tr key={e.id} className="border-t border-border">
        <td><strong>{e.name}</strong><br/><span className="lb-mono">{e.patientNumber}</span></td>
        <td><strong className="lb-mono">SYN-{e.number}</strong><br/>{e.items.map(i=>i.test).join(', ')}
          {e.previous&&<small className="block">Amendment{rows.data?.find(row=>row.id===e.previous)?
            ' of SYN-'+rows.data.find(row=>row.id===e.previous)?.number:''}</small>}</td>
        <td className="whitespace-nowrap">{new Date(e.releasedAt??e.createdAt).toLocaleString()}</td>
        <td><Badge tone={e.superseded?'neutral':e.state==='RELEASED'?'mint':e.state==='FAILED'?'danger':'warning'}>
          {e.superseded?'Superseded':({RELEASED:'Released',PENDING:'Pending generation',FAILED:'Generation failed'} as Record<string,string>)[e.state]??e.state}
        </Badge>
          {e.recovery==='RETRY'&&<small className="block">Storage interrupted. Generation will retry automatically.</small>}
          {e.recovery==='ACCESS_REQUIRED'&&<small className="block">Check your branch access before resuming.</small>}
          {e.state==='FAILED'&&<small className="block">Review current results and settings before requesting a replacement.</small>}
        </td><td><div className="flex flex-wrap gap-2">
        {e.state==='RELEASED'?<>
          {permissions.includes('report.download')&&<Button variant="secondary" size="sm" onClick={()=>open(e,'preview')}>Preview PDF</Button>}
          {permissions.includes('report.print')&&<Button variant="secondary" size="sm" onClick={()=>open(e,'print')}>Print</Button>}
          {permissions.includes('report.download')&&<Button variant="secondary" size="sm" onClick={()=>open(e,'download')}>Download</Button>}
          {!e.superseded&&amend&&<button className={button} onClick={()=>amend(e)}>Amend</button>}
        </>:e.state==='PENDING'&&(!e.requester?<span>Waiting for the original requester</span>:
          generate&&(!e.previous||permissions.includes('report.amend'))&&
          <button type="button" className={button} onClick={()=>generate(e.id)}>
            {e.awaitingMfa?'Verify MFA to resume':'Resume generation'}
          </button>)}
      </div></td></tr>)}</tbody>
    </DataTable>}
    <button type="button" className={button} disabled={!page} onClick={()=>setPage(page-1)}>Previous</button>
    <button type="button" className={button} disabled={rows.data?.length!==25} onClick={()=>setPage(page+1)}>Next</button>
    {preview&&permissions.includes('report.download')&&<section aria-label="Archived report preview" className="space-y-2 print:hidden">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">Report SYN-{preview.number}</h3>
        <Button variant="secondary" size="sm" onClick={()=>setPreview(undefined)}>Close preview</Button>
      </div>
      <iframe title={'Report SYN-'+preview.number} src={preview.url} className="h-[65vh] w-full rounded-lg border border-border bg-white" data-lb-surface="fixed-light"/>
    </section>}
  </div>;
}

export function Reports({context,permissions,close,onSessionUpdate,startInHistory,initialSearch,onInitialSearchConsumed}:Access&{
  close:()=>void;onSessionUpdate:(s:Session,history:boolean)=>void;startInHistory:boolean;
  initialSearch?:string;onInitialSearchConsumed?:()=>void}){
  const can=(code:string)=>permissions.includes('report.'+code);
  const [tab,setTab]=useState(startInHistory&&can('read')?'history':can('release')?'ready':can('read')?'history':'settings');
  const [q,setQ]=useState(initialSearch??'');
  const [search,setSearch]=useState(initialSearch??'');
  useEffect(()=>{if(onInitialSearchConsumed)onInitialSearchConsumed();},[onInitialSearchConsumed]);
  const [page,setPage]=useState(0);
  const [selected,setSelected]=useState<Row[]>([]);
  const [proof,setProof]=useState<Proof>();
  const [previous,setPrevious]=useState<Entry>();
  const [reason,setReason]=useState('');
  const [layout,setLayout]=useState(initial);
  const [organization,setOrganization]=useState(false);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [generation,setGeneration]=useState(0);
  const [fresh,setFresh]=useState(false);
  const [confirmRelease,setConfirmRelease]=useState(false);
  const activeRequest=useRef(false);
  const attempt=useRef<{fingerprint:string;key:string}|undefined>(undefined);
  useEffect(()=>{
    const timer=setTimeout(()=>{setQ(search.trim());setPage(0);},250);
    return ()=>clearTimeout(timer);
  },[search]);
  const settings=useQuery({queryKey:['report-settings',context,generation],enabled:tab==='settings',gcTime:0,retry:false,
    queryFn:({signal})=>getJson('reports/settings',context,signal) as Promise<Template[]>});
  const active=settings.data?.find(t=>t.organization===organization);
  useEffect(()=>{setLayout(active?.layout??initial);setProof(undefined);},[active,organization]);
  const rows=useQuery({queryKey:['release-queue',context,q,page],gcTime:0,enabled:tab==='ready',retry:false,
    queryFn:({signal})=>getJson('reports/ready?q='+encodeURIComponent(reportSearch(q))+'&page='+page,context,signal) as Promise<Row[]>});
  const byOrder=Map.groupBy(rows.data??[],row=>row.order);
  function change(next:string){
    setTab(next);setQ('');setSearch('');setPage(0);setSelected([]);setPrevious(undefined);setReason('');setProof(undefined);setMessage('');
  }
  function edit(patch:Partial<typeof initial>){setLayout({...layout,...patch});setProof(undefined);}
  async function run(work:()=>Promise<void>){
    if(activeRequest.current)return;
    activeRequest.current=true;setBusy(true);setMessage('');
    try{await work();}
    catch(e){
      if(e instanceof CommercialApiError&&e.status===401){location.reload();return;}
      if(e instanceof CommercialApiError&&e.status===403){
        setSelected([]);setProof(undefined);
        const mfa=e.code==='FRESH_MFA_REQUIRED';
        setFresh(mfa);
        setMessage(mfa?(tab==='history'?'Generation paused. Verify MFA, then resume this report in history.':
          'Verify MFA to continue.'):'Access denied. Check your current branch and reporting permissions.');
        return;
      }
      setMessage(e instanceof CommercialApiError&&e.code?e.code.replaceAll('_',' '):e instanceof Error&&e.message.startsWith('Choose a file')?
        e.message:'Unable to complete this action. Check access, settings and current eligibility.');
    }finally{activeRequest.current=false;setBusy(false);}
  }
  async function post(path:string,data:unknown){
    if(path!==''&&path!=='/settings')return mutateJson('POST','reports'+path,context,data);
    const fingerprint=JSON.stringify([context,path,data]);
    if(attempt.current?.fingerprint!==fingerprint)attempt.current={fingerprint,key:crypto.randomUUID()};
    const result=await mutateJson('POST','reports'+path,context,data,attempt.current.key);
    attempt.current=undefined;
    return result;
  }
  const template={organization,layout,expected:active?.id,previewDigest:proof?.digest};
  const selection={order:selected[0]?.order,items:selected.map(({item,result})=>({item,result})),
    previous:previous?.id,reason:previous?reason:undefined,previewDigest:proof?.digest};
  async function generate(id:string){
    change('history');setMessage('Generating report…');
    const response=await post('/'+id+'/generate',{}) as {state:string};
    setGeneration(n=>n+1);setMessage(response.state==='RELEASED'?'Report released.':'Check generation status.');
  }
  async function upload(key:'logo'|'background',f:File){
    if(f.size>(key==='logo'?240000:2000000))throw new Error('Choose a file up to '+(key==='logo'?'240 KB for the logo.':'2 MB for the letterhead.'));
    const data=await new Promise<string>((resolve,reject)=>{
      const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]);r.onerror=reject;r.readAsDataURL(f);
    });
    edit({[key]:data});
  }
  return <section className="space-y-3">
    <Button variant="ghost" size="sm" onClick={close} disabled={busy}>Back to workspace</Button>
    <div className="flex items-center gap-2"><h2 className="text-xl font-semibold">Reports</h2><Badge>Demo</Badge></div>
    <fieldset disabled={busy} className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {can('release')&&<button className={tab==='ready'?primary:button} onClick={()=>change('ready')}>Authorized results</button>}
        {can('read')&&<button className={tab==='history'?primary:button} onClick={()=>change('history')}>Report history</button>}
        {can('template.manage')&&<button className={tab==='settings'?primary:button} onClick={()=>change('settings')}>Report settings</button>}
      </div>
      {tab!=='settings'&&<label className="block max-w-md">{tab==='history'?'Search patient, report or specimen':'Search patient, order or specimen'}
        <input className={input} type="search" value={previous?'':search} disabled={!!previous} maxLength={160} onChange={e=>setSearch(e.target.value)}/></label>}
      {tab==='history'&&<ReportHistory key={q} context={context} permissions={permissions} generation={generation} query={q}
        generate={can('release')?id=>void run(()=>generate(id)):undefined}
        amend={can('release')&&can('amend')?entry=>{change('ready');setPrevious(entry);setQ(entry.order);setSearch(entry.order);}:undefined}/>}
      {tab==='settings'&&<>
        <label>Apply to <select className={input} value={organization?'org':'branch'} onChange={e=>setOrganization(e.target.value==='org')}>
          <option value="branch">Current branch</option><option value="org">Organization default</option></select></label>
        <p>{active?'Version '+active.version:'No saved version here'}</p>
        <div className="flex flex-wrap gap-3">
          <label>Letterhead <select className={input} value={layout.mode} onChange={e=>edit({mode:e.target.value})}>
            <option>DIGITAL</option><option>PDF</option><option>PREPRINTED</option>{!organization&&<option>INHERIT</option>}
          </select></label>
          {layout.mode==='DIGITAL'&&(['heading','contact','footer'] as const).map(k=><label key={k}>{layoutLabels[k]} <input
            className={input} value={layout[k]} onChange={e=>edit({[k]:e.target.value})}/></label>)}
          {layout.mode==='DIGITAL'&&<label>Logo PNG <input type="file" accept="image/png" onChange={e=>{
            const file=e.target.files?.[0];if(file)void run(()=>upload('logo',file));}}/></label>}
          {layout.mode==='PDF'&&<label>Single A4 background <input type="file" accept="application/pdf" onChange={e=>{
            const file=e.target.files?.[0];if(file)void run(()=>upload('background',file));}}/></label>}
          {layout.mode!=='INHERIT'&&(['left','right','top','bottom','font'] as const).map(k=><label key={k}>
            {layoutLabels[k]} ({k==='font'?'pt':'mm'}) <input className={input+' w-20'} type="number" value={layout[k]}
            onChange={e=>edit({[k]:Number(e.target.value)})}/></label>)}
        </div>
        {layout.mode!=='INHERIT'&&<div className="flex gap-4">
          {(['partial','combined','requirePaid'] as const).map((k,i)=><label key={k}>
            <input type="checkbox" checked={layout[k]} onChange={e=>edit({[k]:e.target.checked})}/>
            {[' Allow partial',' Allow combined',' Require settled balance'][i]}</label>)}
        </div>}
        {layout.mode!=='INHERIT'&&<button className={button} onClick={()=>void run(async()=>{
          setProof(await post('/settings/preview',template) as Proof);})}>Preview sample</button>}
        <button className={primary} data-lb-surface="fixed-light" disabled={settings.isError||settings.isLoading||(!proof&&layout.mode!=='INHERIT')}
          onClick={()=>void run(async()=>{await post('/settings',template);setProof(undefined);setGeneration(n=>n+1);setMessage('Template saved.');})}>
          {layout.mode==='INHERIT'?'Restore organization settings':'Approve and save version'}</button>
      </>}
      {tab==='ready'&&<>
        {previous&&<label>Amending SYN-{previous.number} · Reason <input className={input} value={reason}
          onChange={e=>{setReason(e.target.value);setProof(undefined);}}/></label>}
        {rows.isError&&<p role="alert">Unable to load authorized results.</p>}
        {rows.data?.length===0&&<p>No matching authorized results.</p>}
        {[...byOrder].map(([order,items])=><fieldset key={order} className="rounded-lg border border-border bg-card px-3 pb-2">
          <legend className="px-1 text-sm font-semibold">{items[0].patientName} · {items[0].patientNumber}</legend>
          {items.map(r=><div key={r.item} className="flex flex-wrap items-center justify-between gap-2 border-b border-border py-2 last:border-b-0">
            <label className="flex items-center gap-2">
              <input type="checkbox" aria-label={r.patientName+' · '+r.testName} checked={selected.some(s=>s.item===r.item)}
                disabled={!r.eligibility?.eligible||!!selected.length&&selected[0].order!==r.order}
                onChange={e=>{setSelected(e.target.checked?[...selected,r]:selected.filter(s=>s.item!==r.item));setProof(undefined);}}/>
              {r.testName}
            </label>
            <div className="flex flex-wrap gap-1">
              {r.eligibility?.eligible?<Badge tone="mint">Ready for release</Badge>:
                r.eligibility?.blockers.map(code=><Badge key={code} tone="warning">{code.toLowerCase().replaceAll('_',' ')}</Badge>)}
            </div>
          </div>)}
        </fieldset>)}
        <button className={button} disabled={!page} onClick={()=>setPage(page-1)}>Previous</button>
        <button className={button} disabled={rows.data?.length!==25} onClick={()=>setPage(page+1)}>Next</button>
        {selected.length>0&&<p>{selected[0].patientName} · {selected.map(r=>r.testName).join(', ')}</p>}
        <button className={button} disabled={!selected.length||!!previous&&!reason.trim()} onClick={()=>void run(async()=>{
          setProof(await post('/preview',selection) as Proof);})}>Preview report</button>
        {proof&&<button className={primary} data-lb-surface="fixed-light" onClick={()=>setConfirmRelease(true)}>Release report</button>}
      </>}
    </fieldset>
    {message&&<p role="status">{message}</p>}
    {fresh&&<AccessReauthPrompt revision={context} onVerified={s=>{onSessionUpdate(s,tab==='history');setFresh(false);}}/>}
    {proof&&('pdf' in proof?<Pdf pdf={proof.pdf}/>:
      <section aria-label="Review before release" className="max-h-[65vh] overflow-auto rounded-lg border border-border bg-muted p-3 print:hidden">
        {proof.pages.map((page,index)=><img className="mx-auto mb-3 max-w-full border border-border bg-white" key={index}
          alt={`Unreleased preview page ${index+1} of ${proof.pages.length}`} src={'data:image/png;base64,'+page}/>)}
      </section>)}
    <ConfirmDialog open={confirmRelease} title="Release this reviewed report?"
      description={selected.length?selected[0].patientName+' · '+selected[0].patientNumber+' · '+selected.map(row=>row.testName).join(', '):undefined}
      confirmLabel="Release report" onCancel={()=>setConfirmRelease(false)} onConfirm={()=>{
        setConfirmRelease(false);
        if(proof&&selected.length)void run(async()=>{const {id}=await post('',selection) as {id:string};await generate(id);});
      }}>
      <Alert tone="warning">The released PDF is archived. Corrections require an amendment.</Alert>
    </ConfirmDialog>
  </section>;
}

