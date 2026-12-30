'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Session } from '@/lib/api/session';
import { AccessReauthPrompt } from '../organization/access-reauth';
import { CommercialApiError, getJson, mutateJson } from '../price-draft-preview/api';
import type { Revision, View } from './manual-results';

type Action = 'VERIFY'|'AUTHORIZE'|'COMBINED'|'RETURN'|'AMEND'|'COMMUNICATE'|'ACKNOWLEDGE';
type Workflow = { id:string; branch_id:string|null; version:number; model:string; reason:string;
  allow_verified_return:boolean; synthetic_eligibility:boolean; critical_recipient:string|null;
  require_acknowledgment:boolean; recorded_at:string };
type Row = { item:string; patientName:string; patientNumber:string; order:string; testName:string; testCode:string;
  department:string; samples:string[]; stage:string; urgent:boolean; critical:boolean; abnormal:boolean;
  revision:number; recordedAt:string; enteredBy:string; enteredById:string; dueAt:string|null };
type Decision = { id:string; result:string; action:Action; actor:string; recordedAt:string; reason:string|null;
  parameter:string|null; recipient:string|null; workflow:string };
type Workspace = { result:View; workflow:Workflow|null; history:Decision[]; actions:Record<Action,string|null>;
  criticalActions:Record<string,Partial<Record<Action,string|null>>>; eligibility:{ eligible:boolean; blockers:string[] }|null };
type Props = { context:string; canReview:boolean; canManageBranch:boolean; canManageDefault:boolean;
  close:()=>void; onSessionUpdate:(session:Session)=>void };

const control='rounded border border-gray-400 px-2 py-1 disabled:opacity-50';
const actions:Record<Action,string>={
  VERIFY:'Verify', AUTHORIZE:'Authorize', COMBINED:'Verify and authorize', RETURN:'Return for correction',
  AMEND:'Request amendment', COMMUNICATE:'Record synthetic communication', ACKNOWLEDGE:'Record synthetic acknowledgment',
};
const stages:Record<string,string>={
  PENDING_VERIFICATION:'Pending verification', PENDING_AUTHORIZATION:'Pending authorization',
  RETURNED:'Returned or amendment open', AUTHORIZED:'Authorized',
};
const models:Record<string,string>={COMBINED:'Combined',STANDARD:'Standard',INDEPENDENT:'Independent',INHERIT:'Inherit organization default'};
const blocker=(code:string)=>({
  CLINICAL_WORKFLOW_REQUIRED:'No applicable synthetic workflow is configured.',
  CLINICAL_PERMISSION_REQUIRED:'The required branch permission is missing.',
  CLINICAL_QUALIFICATION_REQUIRED:'No active qualification covers this test, action and workflow.',
  CLINICAL_RESULT_CHANGED:'The result revision changed. Open the current revision.',
  CLINICAL_WORKFLOW_CHANGED:'The workflow changed. Review the current policy and qualification.',
  CLINICAL_SPECIMEN_CHANGED:'Specimen readiness or the linked specimen changed.',
  CLINICAL_RESULT_CONFIGURATION_CHANGED:'The applicable configuration or patient demographics changed. Return for correction.',
  CLINICAL_RESULT_EVIDENCE_INVALID:'The saved values or calculation evidence could not be verified. Return for correction.',
  CLINICAL_RELEASE_POLICY_REQUIRED:'Synthetic report eligibility is not configured.',
  CLINICAL_INDEPENDENCE_REQUIRED:'Entry and review require independent verified people.',
  CLINICAL_INDEPENDENT_SIGNER_REQUIRED:'An independent signatory must authorize.',
  CLINICAL_CRITICAL_EVIDENCE_REQUIRED:'Record the required synthetic critical acknowledgment.',
  CLINICAL_CONFIGURATION_INVALID:'Review workflow fields and organization safeguards.',
} as Record<string,string>)[code] ?? code.replace(/^CLINICAL_/,'').replaceAll('_',' ').toLowerCase();
const time=(value:string)=>new Date(value).toLocaleString();
const accessLost=(error:unknown)=>error instanceof CommercialApiError && (
  error.status===401 || (error.status===403 && (!error.code||['FORBIDDEN','CLINICAL_PERMISSION_REQUIRED'].includes(error.code))) ||
  (error.status===409 && !error.code?.startsWith('CLINICAL_')));
const errorText=(error:unknown)=>error instanceof CommercialApiError && error.code ? blocker(error.code)
  : 'The request could not be completed. Check the current branch session and try again.';

export function ClinicalReview(props:Props) {
  const [settings,setSettings]=useState(!props.canReview);
  const [lost,setLost]=useState(false);
  if(lost) return <section>
    <p role="alert">Clinical review access changed. Refresh the session to continue.</p>
    <button type="button" onClick={()=>window.location.reload()}>Refresh session</button>
  </section>;
  return <section aria-label="Synthetic clinical review" className="space-y-3">
    <div className="flex flex-wrap gap-3">
      <button type="button" onClick={props.close}>Back to workspace</button>
      {props.canReview&&(props.canManageBranch||props.canManageDefault)&&
        <button type="button" onClick={()=>setSettings(!settings)}>
          {settings?'Review queue':'Workflow settings'}
        </button>}
    </div>
    {settings ? <ClinicalSettings {...props} onLost={()=>setLost(true)}/>
      : <ReviewQueue {...props} onLost={()=>setLost(true)}/>}
  </section>;
}

function ReviewQueue({context,onSessionUpdate,onLost}:Props & {onLost:()=>void}) {
  const [filters,setFilters]=useState('stage=PENDING_VERIFICATION');
  const [page,setPage]=useState(0);
  const [selected,setSelected]=useState<Row>();
  const [position,setPosition]=useState(0);
  const focused=useRef<HTMLButtonElement|null>(null);
  const queue=useQuery({ queryKey:['clinical-queue',context,filters,page], retry:false,gcTime:0,refetchInterval:15000,
    queryFn:async({signal})=>await getJson('clinical-review/queue?'+filters+'&page='+page,context,signal) as Row[] });
  const departments=useQuery({queryKey:['clinical-departments',context],retry:false,gcTime:0,
    queryFn:async({signal})=>await getJson('clinical-review/departments',context,signal) as {id:string;name:string}[]});
  const lost=accessLost(queue.error)||accessLost(departments.error);
  useEffect(()=>{if(lost) onLost();},[lost,onLost]);
  if(lost) return null;
  const rows=queue.data??[];
  function filter(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(0);
    setFilters(new URLSearchParams([...new FormData(event.currentTarget)]
      .filter(([,value])=>value!=='').map(([key,value])=>[key,String(value)])).toString());
  }
  return <>
    <div hidden={!!selected} className="space-y-3">
      <h2 className="font-semibold">Synthetic clinical review</h2>
      <form className="flex flex-wrap gap-3" onSubmit={filter}>
        <label>Queue <select name="stage" defaultValue="PENDING_VERIFICATION" className={control}>
          {Object.entries(stages).map(([value,label])=><option key={value} value={value}>{label}</option>)}<option value="">All</option>
        </select></label>
        <label>Patient, test, order or barcode <input name="q" maxLength={160} className={control}/></label>
        <label>Department <select name="departmentId" className={control}><option value="">All</option>
          {departments.data?.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
        <label>From (UTC) <input name="from" type="date" className={control}/></label>
        <label>Through (UTC) <input name="through" type="date" className={control}/></label>
        <label><input type="checkbox" name="urgent" value="true"/> Urgent only</label>
        <button className={control}>Find results</button>
      </form>
      {queue.isPending&&<p role="status">Loading clinical review queue.</p>}
      {queue.error&&<p role="alert">{errorText(queue.error)}</p>}
      {queue.isSuccess&&!rows.length&&<p>No matching results.</p>}
      <div className="overflow-auto"><table className="w-full text-left text-sm">
        <thead><tr>{['Patient','Order and specimens','Test and department','Result status','Entry','Action']
          .map(label=><th scope="col" key={label}>{label}</th>)}</tr></thead>
        <tbody>{rows.map((row,index)=><tr key={row.item} className="border-t">
          <td>{row.patientName} · {row.patientNumber}</td><td>{row.order}<br/>{row.samples.join(' · ')}</td>
          <td>{row.testCode} · {row.testName}<br/>{row.department}</td>
          <td>{stages[row.stage]} · Revision {row.revision}{row.urgent?' · Urgent':''}
            {row.critical?<strong> · Critical</strong>:row.abnormal?' · Abnormal':''}
            {row.dueAt&&row.stage!=='RETURNED'&&Date.parse(row.recordedAt)>Date.parse(row.dueAt)
              ?' · Result turnaround exceeded':''}</td>
          <td>{row.enteredBy}<br/>{time(row.recordedAt)}</td>
          <td><button className={control} type="button" onClick={event=>{
            focused.current=event.currentTarget;setSelected(row);setPosition(index);
          }}>Review {row.testCode}</button></td>
        </tr>)}</tbody>
      </table></div>
      <button type="button" disabled={page===0} onClick={()=>setPage(page-1)}>Previous page</button>{' '}
      <button type="button" disabled={rows.length<25} onClick={()=>setPage(page+1)}>Next page</button>
    </div>
    {selected&&<CaseReview key={selected.item} row={selected} context={context} onSessionUpdate={onSessionUpdate}
      onLost={onLost} back={()=>{setSelected(undefined);void queue.refetch();requestAnimationFrame(()=>focused.current?.focus());}}
      next={rows.findIndex((row,index)=>index>position&&row.item!==selected.item)>=0?()=>{
        const index=rows.findIndex((row,index)=>index>position&&row.item!==selected.item);
        setSelected(rows[index]);setPosition(index);
      }:undefined}/>}
  </>;
}

function CaseReview({row,context,onSessionUpdate,onLost,back,next}:Pick<Props,'context'|'onSessionUpdate'> & {
  row:Row;onLost:()=>void;back:()=>void;next?:()=>void;
}) {
  const path='order-items/'+row.item+'/';
  const [reason,setReason]=useState('');
  const [pending,setPending]=useState(false);
  const [fresh,setFresh]=useState(false);
  const [notice,setNotice]=useState('');
  const [error,setError]=useState('');
  const [revisions,setRevisions]=useState<Revision[]>([]);
  const heading=useRef<HTMLHeadingElement>(null);
  const attempt=useRef<{fingerprint:string;key:string}|null>(null);
  const detail=useQuery({queryKey:['clinical-review',context,row.item],retry:false,gcTime:0,refetchInterval:15000,
    queryFn:async({signal})=>await getJson(path+'clinical-review',context,signal) as Workspace});
  const lost=accessLost(detail.error);
  useEffect(()=>{heading.current?.focus();},[]);
  useEffect(()=>{if(lost) onLost();},[lost,onLost]);
  if(lost) return null;
  const workspace=detail.data;
  const current=workspace?.result.current;
  const previous=revisions.find(entry=>entry.state==='SUBMITTED'&&entry.revision<(current?.revision??0));
  async function decide(action:Action,parameterCode?:string) {
    if(pending||!current||!workspace?.workflow) return;
    if(['RETURN','AMEND','COMMUNICATE'].includes(action)&&!reason.trim()) {
      setError('Enter a reason before recording this decision.');return;
    }
    const input={action,resultId:current.id,workflowId:workspace.workflow.id,reason:reason.trim()||undefined,parameterCode};
    const fingerprint=JSON.stringify(input);
    if(attempt.current?.fingerprint!==fingerprint) attempt.current={fingerprint,key:crypto.randomUUID()};
    setPending(true);setError('');setNotice('');
    try {
      await mutateJson('POST',path+'clinical-decisions',context,input,attempt.current.key);
      setReason('');setNotice(actions[action]+' recorded for revision '+current.revision+'.');void detail.refetch();
    } catch(failure) {
      if(failure instanceof CommercialApiError&&failure.code==='FRESH_MFA_REQUIRED') setFresh(true);
      else if(accessLost(failure)) onLost();
      else setError(errorText(failure));
    } finally { setPending(false); }
  }
  function decisionButton(action:Action,blocked?:string|null,parameter?:string) {
    if(blocked==='CLINICAL_ACTION_UNAVAILABLE'||blocked==='CLINICAL_PERMISSION_REQUIRED') return null;
    return <div key={action} className="space-y-1">
      <button type="button" className={control} disabled={pending||!!blocked} onClick={()=>void decide(action,parameter)}>
        {actions[action]}</button>
      {blocked&&<p className="text-xs">{blocker(blocked)}</p>}
    </div>;
  }
  return <section aria-label="Review result" className="space-y-3">
    <div className="flex gap-3"><button onClick={back}>Back to queue</button>
      {next&&<button onClick={next}>Next result</button>}</div>
    <h2 ref={heading} tabIndex={-1} className="font-semibold">{row.testCode} · {row.testName}</h2>
    {detail.error&&<p role="alert">{errorText(detail.error)}</p>}
    {!workspace||!current ? <p role="status">Opening result.</p> : <>
      <div className="space-y-1">
        <p>{workspace.result.task.patientName} · {workspace.result.task.patientNumber} · Order {row.order}</p>
        {(typeof current.evidence.configuration?.birthDate==='string'||typeof current.evidence.configuration?.sex==='string')&&
          <p>{[
            typeof current.evidence.configuration?.birthDate==='string'?'Birth date '+current.evidence.configuration.birthDate:'',
            typeof current.evidence.configuration?.sex==='string'?'Recorded sex '+current.evidence.configuration.sex:'',
          ].filter(Boolean).join(' · ')}</p>}
        <p>{row.department} · {row.urgent?'Urgent':'Routine'} · {current.state} revision {current.revision}
          {' · '}{current.actor===row.enteredById ? row.enteredBy : current.actor} · {time(current.recordedAt)}</p>
        <p>{workspace.result.specimens.map(s=>[s.sampleNumber??'Missing specimen',s.state??'Unknown'].join(' · ')).join(' / ')}</p>
        <p>{workspace.workflow?models[workspace.workflow.model]+' · Workflow revision '+workspace.workflow.version:
          'No applicable synthetic workflow'}</p>
      </div>
      <div className="overflow-auto"><table className="w-full text-left text-sm">
        <thead><tr>{['Parameter','Result','Unit','Reference','Flag','Previous submitted value']
          .map(label=><th scope="col" key={label}>{label}</th>)}</tr></thead>
        <tbody>{workspace.result.parameters.map(parameter=>{
          const value=current.evidence.values[parameter.code];
          const old=previous?.evidence.values[parameter.code];
          const pinnedParameters=current.evidence.configuration?.definition?.parameters;
          const formula=value?.calculated&&Array.isArray(pinnedParameters)
            ?pinnedParameters.find(entry=>entry?.code===parameter.code)?.formula
            :undefined;
          return <tr key={parameter.code} className="border-t"><td>{parameter.label}</td>
            <td>{value?.value??'—'}{value?.calculated?' · Calculated':''}
              {typeof formula==='string'&&formula&&<details>
                <summary>Calculation evidence</summary>
                <div>Formula <code>{formula}</code></div>
                {current.evidence.formulaGrammar&&<div>Grammar {current.evidence.formulaGrammar}</div>}
              </details>}</td><td>{value?.unit??parameter.unit??'—'}</td>
            <td>{value?.reference??'—'}</td><td className={value?.flag==='CRITICAL'?'font-bold':''}>{value?.flag??'—'}</td>
            <td>{old&&old.value!==value?.value?old.value:'—'}</td></tr>;
        })}</tbody>
      </table></div>
      {current.evidence.observations&&<p className="whitespace-pre-wrap">{current.evidence.observations}</p>}
      {workspace.result.correction&&<p>Correction reason {workspace.result.correction.reason}</p>}
      <details><summary>Prior clinical decisions</summary>
        {workspace.history.length===0&&<p>No prior decisions.</p>}
        <ul>{workspace.history.map(entry=><li key={entry.id}>
          {actions[entry.action]} · {time(entry.recordedAt)} · Revision reference {entry.result}
          {entry.reason&&' · '+entry.reason}{entry.parameter&&' · '+entry.parameter}{entry.recipient&&' · '+entry.recipient}
        </li>)}</ul>
      </details>
      <button type="button" onClick={()=>void getJson(path+'results',context).then(data=>setRevisions(data as Revision[]))
        .catch(failure=>{if(accessLost(failure)) onLost();else setError(errorText(failure));})}>Load previous result revisions</button>
      {revisions.length>0&&<ul>{revisions.map(entry=><li key={entry.id}>{entry.state} revision {entry.revision} · {time(entry.recordedAt)}</li>)}</ul>}
      <p>Synthetic report eligibility {workspace.eligibility?.eligible?'satisfied':'blocked'}.</p>
      <ul>{workspace.eligibility?.blockers.map(code=><li key={code}>{blocker(code)}</li>)}</ul>
      {notice&&<p role="status">{notice}</p>}
      {error&&<p role="alert">{error}{' '}<button onClick={()=>void detail.refetch()}>Reload current revision</button></p>}
      {fresh&&<AccessReauthPrompt revision={context} onVerified={session=>{onSessionUpdate(session);setFresh(false);}}/>}
      <label>Decision reason <textarea value={reason} maxLength={500} onChange={event=>setReason(event.target.value)} className={control}/></label>
      <div className="flex flex-wrap gap-3">
        {(['VERIFY','AUTHORIZE','COMBINED','RETURN','AMEND'] as const).map(action=>decisionButton(action,workspace.actions[action]))}
      </div>
      {Object.entries(workspace.criticalActions).map(([parameter,choices])=><fieldset key={parameter}>
        <legend>Critical parameter {parameter}</legend>
        {workspace.workflow?.critical_recipient&&<p>Synthetic recipient {workspace.workflow.critical_recipient}</p>}
        {(['COMMUNICATE','ACKNOWLEDGE'] as const).map(action=>decisionButton(action,choices[action],parameter))}
      </fieldset>)}
    </>}
  </section>;
}

function ClinicalSettings({context,canManageDefault,canManageBranch,onSessionUpdate,onLost}:Props & {onLost:()=>void}) {
  const [organizationDefault,setDefault]=useState(!canManageBranch);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [fresh,setFresh]=useState(false);
  const [pending,setPending]=useState(false);
  const query=useQuery({queryKey:['clinical-settings',context],retry:false,gcTime:0,
    queryFn:async({signal})=>await getJson('clinical-review/settings',context,signal) as
      {effective:Workflow|null;history:Workflow[]}});
  const lost=accessLost(query.error);
  useEffect(()=>{if(lost) onLost();},[lost,onLost]);
  if(lost) return null;
  const current=query.data?.history.find(row=>organizationDefault?row.branch_id===null:row.branch_id!==null);
  async function save(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data=new FormData(event.currentTarget);
    setPending(true);setError('');setNotice('');
    try {
      await mutateJson('PUT','clinical-review/settings',context,{
        organizationDefault,expectedVersion:current?.version??0,model:data.get('model'),
        allowVerifiedReturn:data.has('return'),syntheticEligibility:data.has('eligibility'),
        criticalRecipient:String(data.get('recipient')),requireAcknowledgment:data.has('ack'),reason:data.get('reason'),
      });
      setNotice('Synthetic workflow revision saved.');void query.refetch();
    } catch(failure) {
      if(failure instanceof CommercialApiError&&failure.code==='FRESH_MFA_REQUIRED') setFresh(true);
      else if(accessLost(failure)) onLost();
      else setError(errorText(failure));
    } finally { setPending(false); }
  }
  return <section aria-label="Clinical workflow settings" className="space-y-3">
    <h2 className="font-semibold">Synthetic clinical workflow settings</h2>
    {query.error&&<p role="alert">{errorText(query.error)}</p>}
    {query.data&&<>
      <p>{query.data.effective ? models[query.data.effective.model]+' · '+(query.data.effective.branch_id?'Branch override':'Organization default')
        +' · Revision '+query.data.effective.version : 'No applicable workflow configured.'}</p>
      <label>Scope <select value={organizationDefault?'organization':'branch'} className={control}
        onChange={event=>setDefault(event.target.value==='organization')}>
        {canManageBranch&&<option value="branch">Active branch</option>}
        {canManageDefault&&<option value="organization">Organization default</option>}</select></label>
      <form key={(current?.version??0)+':'+organizationDefault} onSubmit={save} className="flex flex-col items-start gap-2">
        <label>Review model <select name="model" required defaultValue={current?.model??''} className={control}>
          <option value="" disabled>Select a model</option>
          {Object.entries(models).filter(([model])=>!organizationDefault||model!=='INHERIT')
            .map(([model,label])=><option key={model} value={model}>{label}</option>)}
        </select></label>
        <label><input type="checkbox" name="return" defaultChecked={current?.allow_verified_return}/> Allow verified return</label>
        <label><input type="checkbox" name="eligibility" defaultChecked={current?.synthetic_eligibility}/> Assess synthetic report eligibility</label>
        <label>Synthetic recipient <input name="recipient" maxLength={120} defaultValue={current?.critical_recipient??''} className={control}/></label>
        <label><input type="checkbox" name="ack" defaultChecked={current?.require_acknowledgment}/> Require critical acknowledgment</label>
        <label>Change reason <input name="reason" required maxLength={500} className={control}/></label>
        <button className={control} disabled={pending}>Save workflow settings</button>
      </form>
      <details><summary>Workflow revision history</summary><ul>{query.data.history.map(row=><li key={row.id}>
        {row.branch_id?'Branch':'Organization'} · {models[row.model]} · Revision {row.version} · {time(row.recorded_at)} · {row.reason}
      </li>)}</ul></details>
    </>}
    {notice&&<p role="status">{notice}</p>}
    {error&&<p role="alert">{error}</p>}
    {fresh&&<AccessReauthPrompt revision={context} onVerified={session=>{onSessionUpdate(session);setFresh(false);}}/>}
  </section>;
}
