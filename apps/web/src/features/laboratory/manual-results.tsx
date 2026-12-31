'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Alert, Badge, Button, ConfirmDialog, DataTable } from '@/components/ui';
import { CommercialApiError, getJson, mutateJson } from '../price-draft-preview/api';

export type Task = {
  item: string; order: string; patientNumber: string; patientName: string; testCode: string; testName: string;
  department: string; departmentName: string; urgent: boolean; bookedAt: string; dueAt: string | null; state: string;
  samples: string[]; entryAllowed: boolean; submitAllowed: boolean; cancelled: boolean;
  clinicalState?: string;
  requirements: { id: string | null; material: string | null; sampleNumber: string | null;
    state: string; entryAllowed: boolean; submitAllowed: boolean }[];
};
type Value = { value: string; flag: string; unit?: string; reference?: string; calculated: boolean };
type Evaluation = { values: Record<string, Value>; errors: Record<string, string> };
export type Revision = {
  id:string; actor:string; revision: number; state: string; recordedAt: string;
  evidence: { manual: Record<string, string>; observations?: string; values: Record<string, Value>;
    specimens: { specimen: string }[];
    configuration?: {birthDate?:string|null;sex?:string|null;definition?:{parameters?:{code:string;formula?:string}[]}};
    formulaGrammar?:string };
};
export type View = {
  task: Task; current: Revision | null;
  correction?: { id:string; action:string; reason:string };
  specimens: { requirement: string; specimen: string | null; state: string | null; sampleNumber: string | null }[];
  parameters: { code: string; label: string; kind: string; unit: string | null;
    options: string[]; required: boolean; references: string[] }[];
};

const control = 'min-w-32 tabular-nums';
const filtersPanel = 'flex flex-wrap items-end gap-3 rounded-lg border border-border bg-card p-3';
const accessFailure = (error: unknown) => error instanceof CommercialApiError &&
  ([401,403].includes(error.status) || (error.status===409 && !error.code?.startsWith('RESULT_')));

function specimenProgress(requirement: Task['requirements'][number]) {
  switch (requirement.state) {
    case 'PENDING_COLLECTION': return 'Awaiting collection';
    case 'REPLACEMENT_PENDING': return 'Awaiting replacement specimen collection';
    case 'COLLECTED': return 'Awaiting laboratory receipt';
    case 'PROCESSING': return 'Processing · finish before submission';
    case 'REJECTED': return 'Rejected specimen · arrange recollection';
    default:
      if (!requirement.entryAllowed) return 'Review specimen evidence';
      return requirement.submitAllowed ? 'Ready' : 'Processing required before submission';
  }
}
const message = (error:unknown) => error instanceof CommercialApiError
  ? error.status===409 ? 'The draft or specimen changed. Review the latest evidence before saving again.'
    : error.status===422 ? 'Review the supplied values and configuration before continuing.'
    : 'Laboratory access is unavailable. Check your session and branch permissions.'
  : 'The request could not be completed.';
const fieldMessage = (code:string) => ({
  RESULT_VALUE_REQUIRED:'Enter a value.',
  RESULT_INVALID_VALUE:'Check the configured value format, precision or options.',
  RESULT_PARAMETER_CONFIGURATION_INVALID:'Review the pinned parameter type, options, formula or precision.',
  RESULT_REFERENCE_UNRESOLVED:'Applicable reference information needs review.',
  RESULT_CALCULATION_PRECISION:'The calculation exceeds the configured precision.',
} as Record<string,string>)[code] ?? code.replace(/^RESULT_/, '').replaceAll('_',' ').toLowerCase();

type WorklistProps = {
  context:string;canRead:boolean;canEnter:boolean;close:()=>void;
  initialSample?:string;onInitialSampleConsumed?:()=>void;
};

export function ManualResults(props: WorklistProps) {
  const [accessLost,setAccessLost]=useState(false);
  const onAccessLost=useCallback(()=>setAccessLost(true),[]);
  if(accessLost) return <section>
    <p role="alert">Laboratory access changed. Refresh your session to check your current permissions.</p>
    <button type="button" onClick={()=>window.location.reload()}>Refresh session</button>
  </section>;
  return <Worklist {...props} onAccessLost={onAccessLost}/>;
}

function Worklist({context,canRead,canEnter,close,onAccessLost,initialSample,onInitialSampleConsumed}:WorklistProps & {onAccessLost:()=>void}) {
  const [openingSample]=useState(initialSample);
  const [filters,setFilters]=useState(()=>initialSample?new URLSearchParams({q:initialSample}).toString():'');
  useEffect(()=>{if(onInitialSampleConsumed)onInitialSampleConsumed();},[onInitialSampleConsumed]);
  const [page,setPage]=useState(0);
  const [item,setItem]=useState<string>();
  const [autoRefresh,setAutoRefresh]=useState(true);
  const lastItem=useRef<HTMLButtonElement|null>(null);
  const result=useQuery({queryKey:['laboratory-worklist',context,filters,page],gcTime:0,retry:false,
    refetchInterval:autoRefresh&&!item?15000:false,
    queryFn:async({signal})=>await getJson('worklist?'+new URLSearchParams(filters)+
      (filters?'&':'')+'page='+page,context,signal) as Task[]});
  const departments=useQuery({queryKey:['laboratory-departments',context],gcTime:0,retry:false,
    queryFn:async({signal})=>await getJson('worklist/departments',context,signal) as {id:string;name:string}[]});
  const scrollPosition=useRef({x:0,y:0});
  const denied=accessFailure(result.error) || accessFailure(departments.error);
  useEffect(()=>{ if(denied) onAccessLost(); },[denied,onAccessLost]);
  if(denied) return null;
  return <section aria-label="Laboratory worklist" className="space-y-3">
    <div hidden={!!item} className="space-y-3">
      <Button variant="ghost" size="sm" onClick={close}>Back to workspace</Button>
      <h2 className="text-xl font-semibold tracking-tight">Laboratory worklist</h2>
      <form className={filtersPanel} onSubmit={event=>{
        event.preventDefault();
        const values=new FormData(event.currentTarget);
        setFilters(new URLSearchParams([...values].filter(([,value])=>value!=='')
          .map(([key,value])=>[key,String(value)])).toString());
        setPage(0);
      }}>
        <label>Patient, test, order or barcode <input name="q" className={control} maxLength={160} defaultValue={openingSample} /></label>
        <label>Department <select name="departmentId" className={control}><option value="">All</option>
          {(departments.data??[]).map(({id,name})=><option key={id} value={id}>{name}</option>)}</select></label>
        <label>Booked from (UTC) <input type="date" name="from" className={control} /></label>
        <label>Booked through (UTC) <input type="date" name="through" className={control} /></label>
        <label>Priority <select name="urgent" className={control}><option value="">All</option>
          <option value="true">Urgent</option><option value="false">Routine</option></select></label>
        <Button type="submit">Find tests</Button>
      </form>
      {result.isPending && <p role="status">Loading laboratory worklist.</p>}
      {result.error && <p role="alert">{message(result.error)}</p>}
      {departments.error && <p role="alert">Department filters are unavailable. {message(departments.error)}</p>}
      {result.data?.length===0 && <p>No matching tests.</p>}
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <Button size="sm" variant="secondary" onClick={()=>void result.refetch()}>Refresh worklist</Button>
        <label><input type="checkbox" checked={autoRefresh} onChange={event=>setAutoRefresh(event.target.checked)}/> Auto-refresh</label>
        {result.dataUpdatedAt>0&&<span>Last refreshed {new Date(result.dataUpdatedAt).toLocaleTimeString()}</span>}
      </div>
      <DataTable ariaLabel="Laboratory tests" className="[&_td]:p-2 [&_th]:bg-[var(--lb-surface-subtle)]">
        <thead><tr>{['Priority','Patient','Specimen requirements','Test','Department','Result status','Booked','Turnaround','Action'].map(label=>
          <th key={label} scope="col" className="p-2">{label}</th>)}</tr></thead>
        <tbody>{(result.data??[]).map(row=><tr key={row.item} className="border-t">
          <td className="p-2"><Badge tone={row.urgent?'warning':'neutral'}>{row.urgent?'Urgent':'Routine'}</Badge></td>
          <td><strong>{row.patientName}</strong><br/><span className="lb-mono text-muted-foreground">{row.patientNumber}</span></td>
          <td>{row.cancelled ? 'Cancelled' : <ul>{row.requirements.map(requirement=>
            <li key={requirement.id??'unresolved'}>
              {[requirement.material,requirement.sampleNumber,specimenProgress(requirement)].filter(Boolean).join(' · ')}
            </li>)}</ul>}</td><td>{row.testCode} · {row.testName}</td><td>{row.departmentName}</td>
          <td>{row.cancelled?'Cancelled':({RETURNED:'Returned for correction',AMENDMENT_REQUESTED:'Amendment requested',
            CORRECTIVE_DRAFT:'Corrective draft',VERIFIED:'Verified',AUTHORIZED:'Authorized'} as Record<string,string>)[row.clinicalState??''] ??
            (row.state==='SUBMITTED'?'Submitted for verification':row.state==='DRAFT'?
            (row.entryAllowed?'Draft saved':'Draft saved · entry blocked'):(row.entryAllowed?'Ready for result entry':'Entry blocked'))}</td>
          <td>{new Date(row.bookedAt).toLocaleString()}</td>
          <td>{row.dueAt ? <><time dateTime={row.dueAt}>{new Date(row.dueAt).toLocaleString()}</time>
            {row.state==='PENDING'&&!row.cancelled&&Date.parse(row.dueAt)<Date.now()&&<Badge tone="warning">Overdue</Badge>}</> : 'Unconfigured'}</td>
          <td>{canRead&&<Button data-worklist-row variant={row.entryAllowed?'mint':'secondary'} size="sm" onKeyDown={event=>{
            if(event.key!=='ArrowUp'&&event.key!=='ArrowDown') return;
            event.preventDefault();
            const buttons=Array.from(event.currentTarget.closest('table')?.querySelectorAll<HTMLButtonElement>('[data-worklist-row]')??[]);
            buttons[buttons.indexOf(event.currentTarget)+(event.key==='ArrowUp'?-1:1)]?.focus();
          }} onClick={event=>{
            lastItem.current=event.currentTarget;
            scrollPosition.current={x:window.scrollX,y:window.scrollY};
            setItem(row.item);
          }}>Open {row.testCode}</Button>}</td>
        </tr>)}</tbody>
      </DataTable>
      <div className="flex items-center gap-2">
        <Button variant="secondary" size="sm" disabled={page===0} onClick={()=>setPage(page-1)}>Previous page</Button>
        <Button variant="secondary" size="sm" disabled={(result.data?.length??0)<25} onClick={()=>setPage(page+1)}>Next page</Button>
        <span className="text-xs text-muted-foreground">Page {page+1}</span>
      </div>
    </div>
    {item&&<ResultEditor key={item} context={context} item={item} canEnter={canEnter} onAccessLost={onAccessLost} back={()=>{
      setItem(undefined); void result.refetch(); requestAnimationFrame(()=>{
        window.scrollTo(scrollPosition.current.x,scrollPosition.current.y);
        lastItem.current?.focus({preventScroll:true});
      });
    }}/>}
  </section>;
}

function ResultEditor({context,item,canEnter,back,onAccessLost}:{
  context:string;item:string;canEnter:boolean;back:()=>void;onAccessLost:()=>void;
}) {
  const path='order-items/'+item+'/';
  const [editorVersion,setEditorVersion]=useState(0);
  const query=useQuery({queryKey:['manual-result',context,item],gcTime:0,retry:false,refetchInterval:15000,
    queryFn:async({signal})=>await getJson(path+'result-draft',context,signal) as View});
  useEffect(()=>{ if(accessFailure(query.error)) onAccessLost(); },[query.error,onAccessLost]);
  if(accessFailure(query.error)) return null;
  async function reload() {
    const latest=await query.refetch({throwOnError:true});
    if(latest.data) setEditorVersion(version=>version+1);
  }
  return query.data ? <DraftForm key={editorVersion} view={query.data} path={path}
    context={context} canEnter={canEnter} back={back} onAccessLost={onAccessLost} reload={reload}/>
    : <><button onClick={back}>Return to worklist</button>
      {query.error?<p role="alert">{message(query.error)}</p>:<p role="status">Opening result.</p>}</>;
}

function DraftForm({view,path,context,canEnter,back,reload,onAccessLost}:{
  view:View;path:string;context:string;canEnter:boolean;back:()=>void;reload:()=>Promise<void>;onAccessLost:()=>void;
}) {
  const [values,setValues]=useState(view.current?.evidence.manual??{});
  const [observations,setObservations]=useState(view.current?.evidence.observations??'');
  const [dirty,setDirty]=useState(false);
  const [reviewed,setReviewed]=useState(false);
  const [history,setHistory]=useState<Revision[]>([]);
  const [error,setError]=useState('');
  const [pending,setPending]=useState(false);
  const [evaluation,setEvaluation]=useState<Evaluation>();
  const [openedRevision]=useState(view.current?.revision??0);
  const [confirmation,setConfirmation]=useState<'submit'|'discard'|'reload'>();
  const fields=useRef<HTMLFormElement>(null);
  const attempt=useRef<{fingerprint:string;key:string}>(null);
  const active=useRef(false);
  const stale=openedRevision!==(view.current?.revision??0);
  const editable=canEnter && view.task.entryAllowed && (view.current?.state!=='SUBMITTED'||!!view.correction);
  const specimens=[...new Set(view.specimens.flatMap(s=>s.specimen?[s.specimen]:[]))];
  const previous=new Set(view.current?.evidence.specimens.map(s=>s.specimen)??[]);
  const needsReview=!!view.current&&(specimens.length!==previous.size||specimens.some(id=>!previous.has(id)));
  const payload={expectedRevision:openedRevision,values,observations,specimens};
  const preview=JSON.stringify(payload);
  useEffect(()=>{
    fields.current?.querySelector<HTMLElement>('[data-result-input]:enabled')?.focus();
  },[]);
  useEffect(()=>{
    if (!editable||!dirty||stale) return;
    let current=true;
    const timer=setTimeout(()=>{
      void mutateJson('POST',path+'result-preview',context,JSON.parse(preview)).then(response=>{
        if(current) setEvaluation(response as Evaluation);
      }).catch(error=>{if(current) {
        if(accessFailure(error)) onAccessLost();
        else setError(message(error));
      }});
    },350);
    return ()=>{current=false; clearTimeout(timer);};
  },[context,dirty,editable,onAccessLost,path,preview,stale]);
  useEffect(()=>{
    if(!dirty&&!pending) return;
    const guard=(event:BeforeUnloadEvent)=>event.preventDefault();
    const exit=(event:Event)=>{
      if(pending||!window.confirm('Discard unsaved result changes?')) event.preventDefault();
    };
    window.addEventListener('beforeunload',guard);
    window.addEventListener('staff-exit',exit);
    return ()=>{
      window.removeEventListener('beforeunload',guard);
      window.removeEventListener('staff-exit',exit);
    };
  },[dirty,pending]);

  function change(code:string,value:string) {
    const next={...values};
    if(value) next[code]=value; else delete next[code];
    setValues(next);setDirty(true);setError('');setEvaluation(undefined);
  }

  async function refresh() {
    try { await reload(); }
    catch(failure) {
      if(accessFailure(failure)) onAccessLost();
      else setError('Could not reload the result. Try again.');
    }
  }

  async function write(submit:boolean,confirmed=false) {
    if(active.current||stale||!editable||(needsReview&&!reviewed)) return;
    if(submit && (dirty||view.current?.state!=='DRAFT'||!view.task.submitAllowed)) return;
    const operation=submit?'submit':'result-draft';
    const body=submit?{expectedRevision:payload.expectedRevision,specimens}:payload;
    const fingerprint=operation+JSON.stringify(body);
    if(attempt.current?.fingerprint!==fingerprint) attempt.current={fingerprint,key:crypto.randomUUID()};
    active.current=true;setPending(true);setError('');
    try {
      if(submit&&!confirmed) {
        const checked=await mutateJson('POST',path+'result-preview?submission=true',context,payload) as Evaluation;
        setEvaluation(checked);
        if(Object.keys(checked.errors).length) {
          requestAnimationFrame(()=>fields.current?.querySelector<HTMLElement>('[aria-invalid=true], [data-missing=true]')?.focus());
          return;
        }
        setConfirmation('submit');
        return;
      }
      await mutateJson(submit?'POST':'PUT',path+operation,context,body,attempt.current.key);
      setDirty(false);await refresh();
    } catch(error) {
      if(accessFailure(error)) { onAccessLost(); return; }
      setError(message(error));
      if(error instanceof CommercialApiError && error.status===422) {
        try {
          setEvaluation(await mutateJson('POST',path+'result-preview'+(submit?'?submission=true':''),context,payload) as Evaluation);
        } catch(previewError) {
          if(accessFailure(previewError)) onAccessLost();
        }
      }
      fields.current?.querySelector<HTMLElement>('[aria-invalid=true], [data-missing=true]')?.focus();
    } finally { active.current=false;setPending(false); }
  }

  function keys(event:React.KeyboardEvent<HTMLElement>) {
    if(event.key!=='Enter'||event.target instanceof HTMLTextAreaElement) return;
    if(!(event.target instanceof HTMLElement)||!event.target.matches('[data-result-input]')) return;
    event.preventDefault();
    const inputs=Array.from(fields.current?.querySelectorAll<HTMLElement>('[data-result-input]:enabled')??[]);
    inputs[inputs.indexOf(event.target)+1]?.focus();
  }
  return <section aria-label="Result entry" className="space-y-3">
    <Button variant="ghost" size="sm" disabled={pending} onClick={()=>dirty?setConfirmation('discard'):back()}>Return to worklist</Button>
    <header className="space-y-1 rounded-lg border border-border bg-card p-3 shadow-sm md:sticky md:top-16 md:z-10">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold">{view.task.testCode} · {view.task.testName}</h2>
        {view.task.urgent&&<Badge tone="warning">Urgent</Badge>}
      </div>
      <p className="text-sm"><strong>{view.task.patientName}</strong> · <span className="lb-mono">{view.task.patientNumber}</span></p>
      <p className="text-sm text-muted-foreground">{view.task.requirements.map(r=>
        [r.material,r.sampleNumber??'Missing specimen',specimenProgress(r)].filter(Boolean).join(' · ')).join(' / ')}</p>
      <p className="text-xs font-medium" role="status">{dirty?'Unsaved changes':view.current?
        (view.current.state==='DRAFT'?'Draft':'Submitted')+' revision '+openedRevision:'No saved draft'}</p>
    </header>
    {view.correction&&<p role="status">
      {view.correction.action==='AMEND'?'Amendment reason':'Correction reason'} {view.correction.reason}
    </p>}
    {!view.task.entryAllowed&&<p>Result entry is blocked by current specimen evidence.</p>}
    {needsReview&&<label><input type="checkbox" checked={reviewed} onChange={event=>setReviewed(event.target.checked)}/>
      {' '}I reviewed the changed specimen evidence and the values for this draft.</label>}
    {(error||stale)&&<Alert tone="warning" role="alert">
      {stale?'A newer revision is available. Review it before saving or submitting.':error}{' '}
      <Button size="sm" variant="secondary" disabled={pending} onClick={()=>dirty?setConfirmation('reload'):void refresh()}>Reload latest</Button>
    </Alert>}
    <form ref={fields} onKeyDown={keys} onSubmit={(event:FormEvent)=>event.preventDefault()}>
      <DataTable ariaLabel="Result parameters" className="[&_td]:p-2 [&_th]:bg-muted [&_th]:p-2"><thead><tr>
        {['Parameter','Result','Unit','Reference','Flag'].map(label=><th scope="col" key={label}>{label}</th>)}
      </tr></thead><tbody>{view.parameters.map(parameter=>{
        const value=evaluation?.values[parameter.code]??(!dirty?view.current?.evidence.values[parameter.code]:undefined);
        const problem=evaluation?.errors[parameter.code];
        const props={'data-result-input':true,'data-missing':parameter.required&&!values[parameter.code],
          'aria-label':parameter.label,'aria-invalid':!!problem,disabled:!editable||pending,
          value:values[parameter.code]??'', className:control};
        return <tr key={parameter.code} className="border-t">
          <td className="p-2">{parameter.label}{parameter.required?' *':''}</td>
          <td>{parameter.kind==='CALCULATED'?<output>{value?.value??'Pending'} (calculated)</output>:
            parameter.kind==='QUALITATIVE'?<select {...props} onChange={e=>change(parameter.code,e.target.value)}>
              <option value="">Select an option</option>{parameter.options.map(option=><option key={option}>{option}</option>)}
            </select>:<input {...props} inputMode={parameter.kind==='NUMERIC'?'decimal':'text'}
              onChange={e=>change(parameter.code,e.target.value)} />}
            {problem&&<p role="alert">{fieldMessage(problem)}</p>}</td>
          <td>{parameter.unit??'—'}</td><td>{value?.reference??(parameter.references.join(' / ')||'—')}</td>
          <td>{value?.flag?<Badge tone={value.flag==='CRITICAL'?'danger':value.flag==='ABNORMAL'?'warning':'neutral'}>{value.flag}</Badge>:'—'}</td>
        </tr>;
      })}</tbody></DataTable>
      <label>Clinical observations <textarea className={control} disabled={!editable||pending} maxLength={4000}
        value={observations} onChange={e=>{setObservations(e.target.value);setDirty(true);}}/></label>
      {Object.entries(evaluation?.errors??{}).filter(([code])=>code.startsWith('_')).map(([code,detail])=>
        <p role="alert" key={code}>{fieldMessage(detail)}</p>)}
      {editable&&<div className="flex gap-3">
        <Button variant="secondary" disabled={pending||stale||(needsReview&&!reviewed)}
          onClick={()=>void write(false)}>Save draft</Button>
        <Button variant="mint" disabled={pending||stale||dirty||view.current?.state!=='DRAFT'||!view.task.submitAllowed||needsReview}
          onClick={()=>void write(true)}>Submit for verification</Button>
      </div>}
    </form>
    <button onClick={()=>void getJson(path+'results',context).then(value=>setHistory(value as Revision[]))
      .catch(error=>{if(accessFailure(error)) onAccessLost(); else setError(message(error));})}>Show revision history</button>
    {history.map(entry=><details key={entry.revision}><summary>{entry.state} revision {entry.revision}</summary>
      <p>{new Date(entry.recordedAt).toLocaleString()}</p><dl>{Object.entries(entry.evidence.values).map(([code,value])=>
        <div key={code}><dt>{view.parameters.find(parameter=>parameter.code===code)?.label??code}</dt><dd>{value.value} · {value.flag}</dd></div>)}</dl>
      <p className="whitespace-pre-wrap">{entry.evidence.observations}</p></details>)}
    <ConfirmDialog open={!!confirmation}
      title={confirmation==='submit'?'Submit saved result?':'Discard unsaved changes?'}
      description={confirmation==='submit'?view.task.patientName+' · '+view.task.patientNumber+' · '+view.task.testName+' · Revision '+openedRevision:
        'Your saved result will remain available.'}
      confirmLabel={confirmation==='submit'?'Submit for verification':confirmation==='reload'?'Discard and reload':'Discard changes'}
      onCancel={()=>setConfirmation(undefined)} onConfirm={()=>{
        const action=confirmation;
        setConfirmation(undefined);
        if(action==='submit') void write(true,true);
        if(action==='discard') back();
        if(action==='reload') void refresh();
      }}/>
  </section>;
}
