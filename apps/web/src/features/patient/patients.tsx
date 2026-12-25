'use client';

import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useFieldArray, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button } from '@/components/ui/button';

const contact=z.object({kind:z.enum(['MOBILE','EMAIL','ADDRESS']),value:z.string().trim().min(1).max(320)});
const form=z.object({
  fullName:z.string().trim().min(1).max(160), sex:z.string().max(40),
  birthDate:z.string(), value:z.string(), unit:z.enum(['YEARS','MONTHS','DAYS']), observedOn:z.string(),
  contacts:z.array(contact).max(20), doctorId:z.string(), restrictedNotes:z.string().max(4000),
  duplicateReason:z.string().max(400),
}).refine(v=>v.birthDate ? !v.value && !v.observedOn : /^\d+$/.test(v.value) && !!v.observedOn,
  {message:'Enter a birth date or an age with observation date.',path:['birthDate']});
type Input=z.infer<typeof form>;
type Profile={id:string;patientNo:string;version:number;fullName:string;sex?:string;birthDate?:string;
  age?:{value:number;unit:Input['unit'];observedOn:string};contacts:Input['contacts'];doctorId?:string;restrictedNotes?:string};
type Summary=Pick<Profile,'id'|'patientNo'|'fullName'> & {maskedMobile?:string;ageDisplay:string;possibleDuplicate:boolean};
type Doctor={id:string;name:string;contact?:{phone?:string;email?:string}};
type Page<T>={items:T[];total:number};
export type PatientChoice=Pick<Profile,'id'|'patientNo'|'fullName'|'doctorId'>;
type Options={revision:string;permissions:string[];close:()=>void;closeLabel?:string;onChoose?:(patient:PatientChoice)=>void;
  onChooseDoctor?:(doctor:{id:string;name:string})=>void;initialDirectory?:'doctors'};

class Failure extends Error {
  constructor(readonly status:number,readonly code?:string,readonly review?:string){super();}
}

async function api<T>(revision:string,path:string,body?:unknown,key?:string,method=body?'POST':'GET'):Promise<T> {
  const headers=new Headers({'X-Context-Revision':revision});
  const options:RequestInit={cache:'no-store',redirect:'error',signal:AbortSignal.timeout(20000)};
  if(body) {
    const csrf=await fetch('/api/v1/auth/csrf',options);
    if(!csrf.ok) throw new Failure(csrf.status);
    headers.set('X-CSRF-TOKEN',(await csrf.json()).token);
    headers.set('Content-Type','application/json');
    if(key) headers.set('Idempotency-Key',key);
  }
  const response=await fetch('/api/v1/'+path,{...options,method,headers,body:JSON.stringify(body)});
  const data=await response.json();
  if(!response.ok) throw new Failure(response.status,data.code,data.review);
  return data;
}

function failure(e:Error) {
  if(!(e instanceof Failure)) return 'Connection interrupted. Retry unchanged to check the outcome.';
  if(e.code==='POSSIBLE_DUPLICATE') return e.review?
    'Possible duplicate. Review the matching patients below. Reuse the existing record or explain why this patient is distinct.':
    'Possible duplicate. Ask a staff member with patient read access to review.';
  if(e.status===409) return 'Record or session changed. Compare the latest profile before saving again.';
  if(e.status===422) return 'Check dates, required mobile, contact formats and duplicate contacts.';
  if(e.status===403 || e.status===401) return 'Access denied. Check your session and branch permissions.';
  return 'Request failed. Check your details and try again.';
}

function Matches({rows,open}:{rows:Summary[];open:(id:string)=>void}) {
  return <ul className="divide-y divide-border">{rows.map(p=><li key={p.id}>
    <button type="button" className="grid w-full grid-cols-2 gap-2 py-3 text-left hover:bg-background md:grid-cols-4" onClick={()=>open(p.id)}>
      <strong className="text-primary">{p.patientNo}</strong><span>{p.fullName}</span>
      <span>{p.ageDisplay}</span><span>{p.maskedMobile} {p.possibleDuplicate && ' · Review match'}</span>
    </button></li>)}</ul>;
}

export function Patients({revision,permissions,close,closeLabel='← Workspace',onChoose,onChooseDoctor,initialDirectory}:Options) {
  const can=(code:string)=>permissions.includes(code);
  const read=can('patient.read');
  const [screen,setScreen]=useState(initialDirectory ?? (read?'directory':can('patient.create')?'new':'doctors'));
  const [id,setId]=useState('');
  const [notice,setNotice]=useState('');
  const [criteria,setCriteria]=useState<Record<string,string>>({});
  const [page,setPage]=useState(0);
  const [doctorPage,setDoctorPage]=useState(0);
  const [doctorName,setDoctorName]=useState('');
  const [review,setReview]=useState('');
  const retry=useRef({digest:'',key:''});
  function requestKey(body:unknown) {
    const digest=JSON.stringify(body);
    if(retry.current.digest!==digest) retry.current={digest,key:crypto.randomUUID()};
    return retry.current.key;
  }
  const search=useQuery({queryKey:['patients',revision,criteria,page],gcTime:0,retry:false,
    enabled:screen==='directory' && !!Object.keys(criteria).length,
    queryFn:()=>api<Page<Summary>>(revision,'patients/search',{...criteria,page,size:15})});
  const profile=useQuery({queryKey:['patient',revision,id,!!onChoose],gcTime:0,retry:false,
    enabled:!!id && read && (screen==='profile'||screen==='edit'),
    queryFn:()=>api<Profile>(revision,'patients/'+id+(onChoose?'?receptionSelection=true':''))});
  const doctors=useQuery({queryKey:['doctors',revision,doctorPage,doctorName],gcTime:0,retry:false,
    enabled:read && ['doctors','new','edit','profile'].includes(screen),
    queryFn:()=>api<Page<Doctor>>(revision,'doctors?size=100&page='+doctorPage+'&name='+encodeURIComponent(doctorName))});
  const blank:Input={fullName:'',sex:'',birthDate:'',value:'',observedOn:'',unit:'YEARS',
    contacts:[],doctorId:'',restrictedNotes:'',duplicateReason:''};
  const {register,handleSubmit,control,reset,getValues,formState:{isDirty,errors}}=useForm<Input>({
    resolver:zodResolver(form),defaultValues:blank});
  const fields=useFieldArray({control,name:'contacts'});
  const [version,setVersion]=useState(0);
  const save=useMutation({gcTime:0,retry:false,mutationFn:(v:Input)=>{
    const body={fullName:v.fullName,sex:v.sex||null,contacts:v.contacts,doctorId:v.doctorId||null,
      ...(v.birthDate?{birthDate:v.birthDate}:{age:{value:Number(v.value),unit:v.unit,observedOn:v.observedOn}}),
      ...(read && can('patient.notes')?{restrictedNotes:v.restrictedNotes||null}:{}),
      ...(review?{review,duplicateReason:v.duplicateReason}:{}),...(screen==='edit'?{expectedVersion:version}:{})};
    return api<Profile>(revision,screen==='edit'?'patients/'+id:'patients',body,requestKey([id,body]),screen==='edit'?'PATCH':'POST');
  },onError:e=>{
    setReview(e instanceof Failure?e.review??'':'');
    if(e instanceof Failure && e.status===409 && id) void profile.refetch();
    setTimeout(()=>document.getElementById('patient-warning')?.focus(),0);
  },onSuccess:p=>{
    retry.current.digest='';
    reset(blank);setReview('');setNotice('Saved '+p.patientNo);
    if(read){setId(p.id);setScreen('profile');if(id===p.id) void profile.refetch();}
  }});
  const candidates=useQuery({queryKey:['review',revision,review],enabled:!!review && read,gcTime:0,retry:false,
    queryFn:async()=>{
      const v=getValues();
      const queries=[{name:v.fullName},...v.contacts.filter(c=>c.kind==='MOBILE').map(c=>({mobile:c.value}))];
      const rows=new Map<string,Summary>();
      for(const q of queries){
        const data=await api<Page<Summary>>(revision,'patients/search',{...q,size:100});
        for(const p of data.items) if(p.id!==id) rows.set(p.id,p);
      }
      return [...rows.values()];
    }});
  const doctor=useMutation({gcTime:0,retry:false,mutationFn:(v:FormData)=>{
    const body={name:v.get('name'),contact:{phone:v.get('phone')||null,email:v.get('email')||null}};
    return api<Doctor>(revision,'doctors',body,requestKey(body));
  },onSuccess:()=>{retry.current.digest='';setNotice('Doctor registered');if(read) void doctors.refetch();}});
  const [doctorDirty,setDoctorDirty]=useState(false);
  const pending=save.isPending||doctor.isPending;
  const dirty=isDirty||doctorDirty;
  useEffect(()=>{
    const guard=(e:Event)=>{if(pending || (dirty && !confirm('Discard unsaved changes?'))) e.preventDefault();};
    const unload=(e:BeforeUnloadEvent)=>{if(dirty||pending){e.preventDefault();e.returnValue=true;}};
    window.addEventListener('staff-exit',guard);
    window.addEventListener('beforeunload',unload);
    return ()=>{window.removeEventListener('staff-exit',guard);window.removeEventListener('beforeunload',unload);};
  },[dirty,pending]);
  function go(next:string,p?:Profile,selected=''){
    if(pending || (dirty && !confirm('Discard unsaved changes?'))) return;
    setReview('');setNotice('');setDoctorDirty(false);save.reset();doctor.reset();retry.current.digest='';
    setId(p?.id??selected);setVersion(p?.version??0);
    reset(p?{...blank,fullName:p.fullName,sex:p.sex??'',birthDate:p.birthDate??'',value:p.age?.value.toString()??'',
      unit:p.age?.unit??'YEARS',observedOn:p.age?.observedOn??'',contacts:p.contacts,doctorId:p.doctorId??'',
      restrictedNotes:p.restrictedNotes??''}:blank);
    if(next==='exit') close();else setScreen(next);
  }
  const p=profile.data;
  const nextDoctor=(doctorPage+1)*100<(doctors.data?.total??0);
  const pages=<div className="flex gap-4">
    {doctorPage>0 && <button type="button" onClick={()=>setDoctorPage(x=>x-1)}>Previous doctors</button>}
    {nextDoctor && <button type="button" onClick={()=>setDoctorPage(x=>x+1)}>More doctors</button>}</div>;
  return <section className="space-y-5 rounded-xl border border-border bg-card p-5 [&_input]:rounded [&_input]:border [&_input]:p-2 [&_select]:rounded [&_select]:border [&_select]:p-2 [&_label]:grid [&_label]:gap-1 [&_button]:cursor-pointer [&_button:disabled]:opacity-50">
    <nav className="flex flex-wrap items-center gap-5 border-b border-border pb-4 font-semibold text-primary">
      <button onClick={()=>go('exit')}>{closeLabel}</button>
      {read && <button onClick={()=>go('directory')}>Patient directory</button>}
      {(read||can('doctor.manage')) && <button onClick={()=>go('doctors')}>Referring doctors</button>}
      {can('patient.create') && <Button onClick={()=>go('new')}>Register patient</Button>}
    </nav>
    {notice && <p role="status" className="text-success">{notice}</p>}
    {screen==='directory' && <>
      <form className="flex flex-wrap items-end gap-3" onSubmit={e=>{
        e.preventDefault();const data=new FormData(e.currentTarget);setPage(0);
        setCriteria({[String(data.get('by'))]:String(data.get('term')).trim()});}}>
        <label>Search by<select name="by"><option value="name">Name</option><option value="mobile">Mobile</option><option value="patientNo">Patient number</option></select></label>
        <label>Find a patient<input name="term" required pattern=".*\S.*" autoFocus/></label><Button type="submit">Search</Button>
      </form>
      {search.isFetching && <p>Searching…</p>}
      {search.error && <p role="alert">{failure(search.error)}</p>}
      {search.data && <><p>{search.data.total} results</p>
        <Matches rows={search.data.items} open={x=>go('profile',undefined,x)}/>
        {page>0 && <button onClick={()=>setPage(page-1)}>Previous</button>}
        {(page+1)*15<search.data.total && <button onClick={()=>setPage(page+1)}>Next</button>}</>}
    </>}
    {doctors.error && screen!=='directory' && <p role="alert">Doctor directory unavailable.</p>}
    {screen==='doctors' && <>
      {can('doctor.manage') && <form className="flex flex-wrap items-end gap-3" onChange={()=>setDoctorDirty(true)}
        onSubmit={e=>{e.preventDefault();const el=e.currentTarget;doctor.mutate(new FormData(el),{onSuccess:()=>{el.reset();setDoctorDirty(false);}});}}>
        <label>Doctor name<input name="name" required maxLength={160}/></label>
        <label>Phone<input name="phone" type="tel"/></label><label>Email<input type="email" name="email"/></label>
        <Button type="submit" disabled={pending}>Add doctor</Button></form>}
      {doctor.error && <p role="alert">{failure(doctor.error)}</p>}
      {read && <><label>Find doctor<input value={doctorName} onChange={e=>{setDoctorName(e.target.value);setDoctorPage(0);}}/></label>
        {doctors.isFetching && <p>Loading doctors…</p>}
        {doctors.data?.total===0 && <p>No referring doctors found.</p>}
        {doctors.data?.items.map(d=><p key={d.id}>{onChooseDoctor
          ? <button onClick={()=>{if(!pending && (!dirty || confirm('Discard unsaved changes?')))onChooseDoctor(d);}}>
            Select {d.name}</button>
          : <>{d.name} · {d.contact?.phone} {d.contact?.email}</>}</p>)}{pages}</>}
    </>}
    {screen==='profile' && (profile.error?<p role="alert">{failure(profile.error)}</p>:!p?<p>Loading profile…</p>:<>
      <h2 className="text-xl font-semibold">{p.fullName} · {p.patientNo}</h2>
      <p>{p.birthDate?'Born '+p.birthDate:p.age?.value+' '+p.age?.unit+' observed '+p.age?.observedOn} · {p.sex}</p>
      {!onChoose && p.contacts.map((c,i)=><p key={i}>{c.kind} · {c.value}</p>)}
      {p.doctorId && <p>Referring doctor · {doctors.data?.items.find(d=>d.id===p.doctorId)?.name??'Assigned'}</p>}
      {!onChoose && can('patient.notes') && <p>Restricted notes · {p.restrictedNotes||'None'}</p>}
      {onChoose && <Button onClick={()=>onChoose({
        id:p.id,patientNo:p.patientNo,fullName:p.fullName,doctorId:p.doctorId,
      })}>Confirm patient for booking</Button>}
      {!onChoose && <>
        {can('patient.update') && <Button onClick={()=>go('edit',p)}>Edit profile</Button>}
        <h3 className="border-t border-border pt-4 font-semibold">Branch history</h3>
        {can('visit.read') && <details><summary>Visits</summary>Visit history is not connected yet.</details>}
        {can('report.read') && <details><summary>Released reports</summary>Released history is not connected yet.</details>}
        {!can('visit.read') && !can('report.read') && <p>No history access in this branch.</p>}
      </>}
    </>)}
    {(screen==='new'||screen==='edit') && <form className="space-y-5" onSubmit={handleSubmit(v=>save.mutate(v))}>
      <h2 className="text-xl font-semibold">{screen==='new'?'New patient':'Edit '+p?.patientNo}</h2>
      <fieldset disabled={pending} className="grid gap-4 md:grid-cols-2">
        <label>Full name<input {...register('fullName')} required autoFocus/></label>
        <label>Sex<input {...register('sex')}/></label>
        <label>Birth date<input type="date" {...register('birthDate')}/></label>
        <div className="flex flex-wrap gap-2"><label>Or age<input type="number" min="0" className="w-24" {...register('value')}/></label>
          <label>Unit<select {...register('unit')}><option>YEARS</option><option>MONTHS</option><option>DAYS</option></select></label>
          <label>Observed on<input type="date" {...register('observedOn')}/></label></div>
        {read && <div><label>Referring doctor<select {...register('doctorId')}>
          <option value="">None</option>
          {getValues('doctorId') && !doctors.data?.items.some(d=>d.id===getValues('doctorId')) &&
            <option value={getValues('doctorId')}>Selected doctor</option>}
          {doctors.data?.items.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>{pages}</div>}
        {read && can('patient.notes') && <label>Restricted notes<textarea className="rounded border p-2" {...register('restrictedNotes')}/></label>}
        {fields.fields.map((f,i)=><div key={f.id} className="flex flex-wrap items-end gap-2">
          <label>Type<select {...register(`contacts.${i}.kind`)}><option>MOBILE</option><option>EMAIL</option><option>ADDRESS</option></select></label>
          <label>Contact value<input required {...register(`contacts.${i}.value`)}/></label>
          <button type="button" onClick={()=>fields.remove(i)}>Remove</button></div>)}
      </fieldset>
      <button type="button" disabled={pending||fields.fields.length>=20} onClick={()=>fields.append({kind:'MOBILE',value:''})}>+ Add contact</button>
      {Object.keys(errors).length>0 && <p role="alert">{errors.birthDate?.message??'Check the name and contact fields.'}</p>}
      {save.error && <div role="alert" tabIndex={-1} id="patient-warning" className="rounded bg-amber-50 p-4">{failure(save.error)}
        {screen==='edit' && p && p.version!==version && <><p>Latest · {p.fullName} · {p.birthDate??p.age?.observedOn} · {p.contacts.map(c=>c.value).join(', ')}</p>
          <button type="button" onClick={()=>go('edit',p)}>Reload latest profile</button></>}
      </div>}
      {review && <><Matches rows={candidates.data??[]} open={x=>go('profile',undefined,x)}/>
        {candidates.isPending && <p>Checking matches…</p>}
        {candidates.error && <p role="alert">{failure(candidates.error)}</p>}
        <label>Reason for distinct record<input required {...register('duplicateReason')}/></label></>}
      <div><Button type="submit" disabled={pending||!!review && !candidates.isSuccess}>
        {pending?'Saving…':review?'Confirm distinct record':'Save patient'}</Button></div>
    </form>}
  </section>;
}
