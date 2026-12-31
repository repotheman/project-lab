'use client';
import { ReportHistory } from '../reporting/reports';

import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useFieldArray, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ContactKindBadge, formatPatientSex, PatientMatchesTable, type PatientSummaryRow } from './patients-ui';
import { PilotAlert, PilotBadge, PilotButton, PilotEmptyState } from '@/components/pilot/primitives';
import {
  AlertTriangleIcon,
  ArrowLeftIcon,
  CheckCircleIcon,
  CloseIcon,
  LockIcon,
  PlusIcon,
  SearchIcon,
  StethoscopeIcon,
  UserIcon,
} from '@/components/pilot/icons';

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
type Summary=PatientSummaryRow;
type Doctor={id:string;name:string;contact?:{phone?:string;email?:string}};
type Page<T>={items:T[];total:number};
export type PatientChoice = Pick<Profile, 'id' | 'patientNo' | 'fullName' | 'doctorId'> & {
  ageDisplay?: string;
  sex?: string;
  maskedMobile?: string;
};
type Options={revision:string;permissions:string[];close:()=>void;closeLabel?:string;onChoose?:(patient:PatientChoice)=>void;
  onChooseDoctor?:(doctor:{id:string;name:string})=>void;initialDirectory?:'doctors';onStartBooking?:(patient:PatientChoice)=>void};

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

const inputCls = 'h-10 w-full rounded-[8px] border border-[var(--lb-divider-strong)] bg-[var(--lb-input-bg)] px-3 text-sm text-foreground placeholder:text-[var(--lb-placeholder)]';
const labelCls = 'grid gap-1.5 text-xs font-medium text-muted-foreground';

export function Patients({revision,permissions,close,closeLabel='← Workspace',onChoose,onChooseDoctor,initialDirectory,onStartBooking}:Options) {
  const can=(code:string)=>permissions.includes(code);
  const read=can('patient.read');
  const [screen,setScreen]=useState(initialDirectory ?? (read?'directory':can('patient.create')?'new':'doctors'));
  const [id,setId]=useState('');
  const [notice,setNotice]=useState('');
  const [criteria,setCriteria]=useState<Record<string,string>>({});
  const [searchDraft,setSearchDraft]=useState('');
  const [page,setPage]=useState(0);
  const [doctorPage,setDoctorPage]=useState(0);
  const [doctorName,setDoctorName]=useState('');
  const [visitPage,setVisitPage]=useState(0);
  const [showVisits,setShowVisits]=useState(false);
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
  const visits=useQuery({queryKey:['synthetic-patient-visits',revision,id,visitPage],gcTime:0,retry:false,
    enabled:!!id && !onChoose && screen==='profile' && read && can('visit.read') && showVisits,
    queryFn:()=>api<{id:string;visit:string;createdAt:string;urgent:boolean;cancelled:boolean}[]>(
      revision,'reception/synthetic/patients/'+id+'/visits?page='+visitPage)});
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
  const searchInputRef=useRef<HTMLInputElement>(null);
  const doctorSearchRef=useRef<HTMLInputElement>(null);
  const pending=save.isPending||doctor.isPending;
  const dirty=isDirty||doctorDirty;
  useEffect(()=>{
    const shortcut=(e:KeyboardEvent)=>{
      if(e.key!=='/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const target=e.target as HTMLElement|null;
      const tag=target?.tagName;
      if(tag==='INPUT' || tag==='TEXTAREA' || tag==='SELECT' || target?.isContentEditable) return;
      const el=screen==='directory' ? searchInputRef.current : screen==='doctors' ? doctorSearchRef.current : null;
      if(el){e.preventDefault();el.focus();}
    };
    window.addEventListener('keydown',shortcut);
    return ()=>window.removeEventListener('keydown',shortcut);
  },[screen]);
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
  const pages=(doctorPage>0 || nextDoctor) ? (
    <div className="flex items-center gap-2 pt-2">
      {doctorPage>0 && <PilotButton variant="secondary" size="sm" onClick={()=>setDoctorPage(x=>x-1)}>Previous doctors</PilotButton>}
      {nextDoctor && <PilotButton variant="secondary" size="sm" onClick={()=>setDoctorPage(x=>x+1)}>More doctors</PilotButton>}
    </div>
  ) : null;
  const hasLeadingArrow = closeLabel.trimStart().startsWith('←');
  const activeCriteriaCount = Object.keys(criteria).length;

  return (
    <section className="lb-patients overflow-hidden rounded-[12px] border border-[#e6e6e6] bg-white">
      {/* Top Navigation Bar */}
      <nav aria-label="Patients navigation" className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e6e6e6] bg-white px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-3">
          <PilotButton variant="ghost" size="sm" onClick={() => go('exit')}>
            {!hasLeadingArrow && <ArrowLeftIcon size={14} />}
            {closeLabel}
          </PilotButton>
          <span aria-hidden="true" className="hidden h-5 w-px bg-[#e6e6e6] sm:inline-block" />
          <div className="inline-flex items-center gap-1 rounded-full border border-[#e6e6e6] bg-[#f5f5f5] p-1">
            {read && (
              <button
                type="button"
                onClick={() => go('directory')}
                className={
                  screen === 'directory' || screen === 'profile' || screen === 'edit'
                    ? 'inline-flex min-h-8 cursor-pointer items-center rounded-full bg-black px-3.5 text-xs font-medium text-white'
                    : 'inline-flex min-h-8 cursor-pointer items-center rounded-full px-3.5 text-xs font-medium text-[#1a1a1a] hover:bg-white'
                }
              >
                Patient directory
              </button>
            )}
            {(read || can('doctor.manage')) && (
              <button
                type="button"
                onClick={() => go('doctors')}
                className={
                  screen === 'doctors'
                    ? 'inline-flex min-h-8 cursor-pointer items-center rounded-full bg-black px-3.5 text-xs font-medium text-white'
                    : 'inline-flex min-h-8 cursor-pointer items-center rounded-full px-3.5 text-xs font-medium text-[#1a1a1a] hover:bg-white'
                }
              >
                Referring doctors
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {onChoose && <PilotBadge tone="mint">Selection mode</PilotBadge>}
          {can('patient.create') && (
            <PilotButton variant="primary" size="md" onClick={() => go('new')}>
              <PlusIcon size={15} />
              Register patient
            </PilotButton>
          )}
        </div>
      </nav>

      <div className="space-y-5 p-5 sm:p-6">
        {notice && (
          <PilotAlert tone="success" role="status" icon={<CheckCircleIcon size={15} />}>
            {notice}
          </PilotAlert>
        )}

        {/* PATIENT DIRECTORY */}
        {screen === 'directory' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="space-y-0.5">
                <h2 className="text-[26px] font-semibold leading-tight tracking-[-0.025em] text-black">
                  Patients
                </h2>
                <p className="text-[13px] text-[#59606a]">
                  Search the organization-wide directory by name, mobile or patient number.
                </p>
              </div>
              {search.data && (
                <PilotBadge tone={search.data.total > 0 ? 'neutral' : 'stone'}>
                  <span className="lb-tabular">{search.data.total} results</span>
                </PilotBadge>
              )}
            </div>

            <form
              className="grid items-end gap-3 rounded-[10px] border border-[#e6e6e6] bg-[#fafafa] p-3.5 sm:grid-cols-[175px_minmax(0,1fr)_auto]"
              onSubmit={e => {
                e.preventDefault();
                const data = new FormData(e.currentTarget);
                setPage(0);
                setCriteria({ [String(data.get('by'))]: String(data.get('term')).trim() });
              }}
            >
              <label className={labelCls}>
                Search by
                <select name="by" className={inputCls}>
                  <option value="name">Name</option>
                  <option value="mobile">Mobile</option>
                  <option value="patientNo">Patient number</option>
                </select>
              </label>

              <label className={labelCls}>
                Find a patient
                <span className="relative block">
                  <SearchIcon size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#59606a]" />
                  <input
                    ref={searchInputRef}
                    name="term"
                    value={searchDraft}
                    onChange={e => setSearchDraft(e.target.value)}
                    required
                    pattern=".*\S.*"
                    autoFocus
                    placeholder="Enter name, mobile or patient ID"
                    className={`${inputCls} pl-9 pr-14`}
                  />
                  {!searchDraft && activeCriteriaCount === 0 && (
                    <kbd aria-hidden="true" className="lb-mono pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-[#d0d0d0] bg-[#f5f5f5] px-1.5 py-0.5 text-[10px] font-medium text-[#59606a]">/</kbd>
                  )}
                  {(searchDraft || activeCriteriaCount > 0) && (
                    <button
                      type="button"
                      aria-label="Clear search"
                      onClick={() => { setSearchDraft(''); setCriteria({}); setPage(0); }}
                      className="absolute inset-y-0 right-0 flex w-9 cursor-pointer items-center justify-center rounded-r-[8px] text-[#59606a] hover:text-black focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-black"
                    >
                      <CloseIcon size={13} />
                    </button>
                  )}
                </span>
              </label>

              <PilotButton type="submit" variant="primary" size="md" className="h-10 w-full px-5 sm:w-auto">
                Search
              </PilotButton>
            </form>

            {search.isFetching && (
              <div className="flex items-center gap-2 text-xs font-medium text-[#59606a]" role="status">
                <span className="size-2 animate-pulse rounded-full bg-[#36c95d]" aria-hidden="true" />
                Searching…
              </div>
            )}

            {search.error && (
              <PilotAlert tone="danger" role="alert" icon={<AlertTriangleIcon size={15} />}>
                {failure(search.error)}
              </PilotAlert>
            )}

            {!search.data && !search.isFetching && !search.error && (
              <PilotEmptyState
                icon={<UserIcon size={17} />}
                title="Search for a patient record"
                description="Choose Name, Mobile or Patient number above and press Search to locate returning patients."
              />
            )}

            {search.data && (
              <div className="space-y-3">
                {search.data.items.length === 0 ? (
                  <PilotEmptyState
                    icon={<SearchIcon size={17} />}
                    title="No matching patients found"
                    description="Try a different spelling, switch the search field, or register a new patient if permitted."
                    action={
                      can('patient.create') ? (
                        <PilotButton variant="secondary" size="sm" onClick={() => go('new')}>
                          <PlusIcon size={13} />
                          Register patient
                        </PilotButton>
                      ) : undefined
                    }
                  />
                ) : (
                  <PatientMatchesTable rows={search.data.items} open={x => go('profile', undefined, x)} />
                )}

                {(page > 0 || (page + 1) * 15 < search.data.total) && (
                  <div className="flex items-center justify-between pt-1">
                    {page > 0 ? (
                      <PilotButton variant="secondary" size="sm" onClick={() => setPage(page - 1)}>Previous</PilotButton>
                    ) : <span />}
                    <span className="lb-mono text-[11px] text-[#59606a]">Page {page + 1}</span>
                    {(page + 1) * 15 < search.data.total ? (
                      <PilotButton variant="secondary" size="sm" onClick={() => setPage(page + 1)}>Next</PilotButton>
                    ) : <span />}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {doctors.error && screen !== 'directory' && (
          <PilotAlert tone="danger" role="alert" icon={<AlertTriangleIcon size={15} />}>
            Doctor directory unavailable.
          </PilotAlert>
        )}

        {/* REFERRING DOCTORS */}
        {screen === 'doctors' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div className="space-y-0.5">
                <h2 className="text-[26px] font-semibold leading-tight tracking-[-0.025em] text-black">
                  Referring doctors
                </h2>
                <p className="text-[13px] text-[#59606a]">
                  Manage or select referring doctors for bookings and patient profiles.
                </p>
              </div>
              {doctors.data && (
                <PilotBadge tone="neutral">
                  <span className="lb-tabular">{doctors.data.total} doctors</span>
                </PilotBadge>
              )}
            </div>

            {can('doctor.manage') && (
              <form
                className="grid items-end gap-3 rounded-[10px] border border-[#e6e6e6] bg-[#fafafa] p-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_180px_minmax(0,1.2fr)_auto]"
                onChange={() => setDoctorDirty(true)}
                onSubmit={e => {
                  e.preventDefault();
                  const el = e.currentTarget;
                  doctor.mutate(new FormData(el), {
                    onSuccess: () => { el.reset(); setDoctorDirty(false); },
                  });
                }}
              >
                <label className={labelCls}>
                  Doctor name
                  <input name="name" required maxLength={160} placeholder="Full name" className={inputCls} />
                </label>
                <label className={labelCls}>
                  Phone
                  <input name="phone" type="tel" placeholder="Optional phone" className={inputCls} />
                </label>
                <label className={labelCls}>
                  Email
                  <input type="email" name="email" placeholder="Optional email" className={inputCls} />
                </label>
                <PilotButton type="submit" variant="primary" size="md" disabled={pending} className="h-10 w-full lg:w-auto">
                  Add doctor
                </PilotButton>
              </form>
            )}

            {doctor.error && (
              <PilotAlert tone="danger" role="alert" icon={<AlertTriangleIcon size={15} />}>
                {failure(doctor.error)}
              </PilotAlert>
            )}

            {read && (
              <div className="space-y-3">
                <label className={`${labelCls} max-w-md`}>
                  Find doctor
                  <span className="relative block">
                    <SearchIcon size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#59606a]" />
                    <input
                      ref={doctorSearchRef}
                      value={doctorName}
                      onChange={e => { setDoctorName(e.target.value); setDoctorPage(0); }}
                      placeholder="Filter by doctor name"
                      className={`${inputCls} pl-9 pr-12`}
                    />
                    {!doctorName && (
                      <kbd aria-hidden="true" className="lb-mono pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-[#d0d0d0] bg-[#f5f5f5] px-1.5 py-0.5 text-[10px] font-medium text-[#59606a]">/</kbd>
                    )}
                    {doctorName && (
                      <button
                        type="button"
                        aria-label="Clear doctor filter"
                        onClick={() => { setDoctorName(''); setDoctorPage(0); }}
                        className="absolute inset-y-0 right-0 flex w-9 cursor-pointer items-center justify-center rounded-r-[8px] text-[#59606a] hover:text-black"
                      >
                        <CloseIcon size={13} />
                      </button>
                    )}
                  </span>
                </label>

                {doctors.isFetching && <p role="status" className="text-xs text-[#59606a]">Loading doctors…</p>}
                {doctors.data?.total === 0 && (
                  <PilotEmptyState
                    icon={<StethoscopeIcon size={17} />}
                    title="No referring doctors found."
                    description="Adjust the name filter or add a new referring doctor above."
                  />
                )}
                {doctors.data && doctors.data.items.length > 0 && (
                  <div className="overflow-hidden rounded-[10px] border border-[#e6e6e6] bg-white">
                    <ul className="divide-y divide-[#e6e6e6]">
                      {doctors.data.items.map(d => (
                        <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-[#fafafa]">
                          <div className="flex min-w-0 items-center gap-3">
                            <span className="flex size-8 shrink-0 items-center justify-center rounded-full border border-[#e6e6e6] bg-[#f5f5f5] text-[#59606a]">
                              <StethoscopeIcon size={14} />
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium text-[#1a1a1a]">{d.name}</p>
                              <p className="lb-mono text-xs text-[#59606a]">
                                {[d.contact?.phone, d.contact?.email].filter(Boolean).join(' · ') || 'No contact details'}
                              </p>
                            </div>
                          </div>
                          {onChooseDoctor && (
                            <PilotButton
                              variant="mint"
                              size="sm"
                              onClick={() => {
                                if (!pending && (!dirty || confirm('Discard unsaved changes?'))) onChooseDoctor(d);
                              }}
                            >
                              Select {d.name}
                            </PilotButton>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {pages}
              </div>
            )}
          </div>
        )}

        {/* PATIENT PROFILE */}
        {screen === 'profile' && (
          profile.error ? (
            <PilotAlert tone="danger" role="alert" icon={<AlertTriangleIcon size={15} />}>
              {failure(profile.error)}
            </PilotAlert>
          ) : !p ? (
            <p role="status" className="py-6 text-sm text-[#59606a]">Loading profile…</p>
          ) : (
            <div className="space-y-5">
              {/* Profile Identity Banner */}
              <div className="flex flex-wrap items-start justify-between gap-4 rounded-[12px] border border-[#e6e6e6] bg-[#fafafa] p-5">
                <div className="min-w-0 space-y-2">
                  {read && (
                    <button
                      type="button"
                      onClick={() => go('directory')}
                      className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-[#59606a] hover:text-black"
                    >
                      <ArrowLeftIcon size={13} />
                      Back to directory
                    </button>
                  )}
                  <h2 className="text-2xl font-semibold tracking-[-0.02em] text-black">
                    {p.fullName} · <span className="lb-mono text-xl font-semibold text-[#1a1a1a]">{p.patientNo}</span>
                  </h2>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#59606a]">
                    <span className="rounded-full border border-[#e6e6e6] bg-white px-2.5 py-0.5 font-medium text-[#1a1a1a]">
                      {p.birthDate ? 'Born ' + p.birthDate : p.age?.value + ' ' + p.age?.unit + ' observed ' + p.age?.observedOn}
                    </span>
                    {p.sex && (
                      <span className="rounded-full border border-[#e6e6e6] bg-white px-2.5 py-0.5 font-medium text-[#1a1a1a]">
                        {formatPatientSex(p.sex)}
                      </span>
                    )}
                    {p.doctorId && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-[#bdd4cf] bg-[#eaf2f0] px-2.5 py-0.5 font-medium text-[#1c3b36]">
                        <StethoscopeIcon size={12} />
                        Referring doctor · {doctors.data?.items.find(d => d.id === p.doctorId)?.name ?? 'Assigned'}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {onChoose && (
                    <PilotButton
                      variant="mint"
                      size="lg"
                      onClick={() => {
                        const primaryMobile = p.contacts.find(c => c.kind === 'MOBILE')?.value;
                        const masked = primaryMobile && primaryMobile.length > 4
                          ? `••••• ${primaryMobile.slice(-5)}`
                          : primaryMobile;
                        const ageStr = p.age
                          ? `${p.age.value} ${p.age.unit.toLowerCase()}`
                          : p.birthDate
                            ? `Born ${p.birthDate}`
                            : undefined;
                        onChoose({
                          id: p.id,
                          patientNo: p.patientNo,
                          fullName: p.fullName,
                          doctorId: p.doctorId,
                          ageDisplay: ageStr,
                          sex: p.sex,
                          maskedMobile: masked,
                        });
                      }}
                    >
                      <CheckCircleIcon size={15} />
                      Confirm patient for booking
                    </PilotButton>
                  )}
                  {!onChoose && onStartBooking && (
                    <PilotButton
                      variant="mint"
                      size="md"
                      onClick={() => {
                        const primaryMobile = p.contacts.find(c => c.kind === 'MOBILE')?.value;
                        const masked = primaryMobile && primaryMobile.length > 4
                          ? `••••• ${primaryMobile.slice(-5)}`
                          : primaryMobile;
                        const ageStr = p.age
                          ? `${p.age.value} ${p.age.unit.toLowerCase()}`
                          : p.birthDate
                            ? `Born ${p.birthDate}`
                            : undefined;
                        onStartBooking({
                          id: p.id,
                          patientNo: p.patientNo,
                          fullName: p.fullName,
                          doctorId: p.doctorId,
                          ageDisplay: ageStr,
                          sex: p.sex,
                          maskedMobile: masked,
                        });
                      }}
                    >
                      <PlusIcon size={14} />
                      Start booking
                    </PilotButton>
                  )}
                  {!onChoose && can('patient.update') && (
                    <PilotButton variant="secondary" size="md" onClick={() => go('edit', p)}>
                      Edit profile
                    </PilotButton>
                  )}
                </div>
              </div>

              {!onChoose && (
                <div className="grid gap-5 lg:grid-cols-2">
                  <div className="space-y-3 rounded-[10px] border border-[#e6e6e6] bg-white p-4">
                    <div className="flex items-center justify-between border-b border-[#f0f0f0] pb-2.5">
                      <h3 className="text-sm font-semibold text-black">Contact details</h3>
                      <span className="lb-mono text-[11px] text-[#59606a]">{p.contacts.length}</span>
                    </div>
                    {p.contacts.length === 0 ? (
                      <p className="text-xs text-[#59606a]">No contacts recorded.</p>
                    ) : (
                      <ul className="divide-y divide-[#f0f0f0] text-sm">
                        {p.contacts.map((c, i) => (
                          <li key={i} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                            <ContactKindBadge kind={c.kind} />
                            <span className="lb-mono text-xs font-medium text-[#1a1a1a]">{c.value}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {can('patient.notes') && (
                      <div className="mt-2 rounded-[8px] border border-[#dfd5cb] bg-[#f6f2ee] px-3 py-2.5">
                        <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.04em] text-[#59606a]">
                          <LockIcon size={12} />
                          Restricted notes
                        </p>
                        <p className="mt-1 text-xs leading-5 text-[#1a1a1a]">{p.restrictedNotes || 'None'}</p>
                      </div>
                    )}
                  </div>

                  <div className="space-y-3 rounded-[10px] border border-[#e6e6e6] bg-white p-4">
                    <div className="border-b border-[#f0f0f0] pb-2.5">
                      <h3 className="text-sm font-semibold text-black">Branch history</h3>
                    </div>
                    {can('visit.read') && (
                      <details
                        className="rounded-[8px] border border-[#e6e6e6] bg-[#fafafa] p-3"
                        onToggle={event => { setShowVisits(event.currentTarget.open); setVisitPage(0); }}
                      >
                        <summary className="cursor-pointer text-sm font-medium text-[#1a1a1a]">Visits</summary>
                        <div className="mt-3 space-y-2">
                          {visits.isFetching && <p role="status" className="text-xs text-[#59606a]">Loading visits…</p>}
                          {visits.isError && (
                            <PilotAlert tone="danger" role="alert">Visit history is unavailable in this branch.</PilotAlert>
                          )}
                          {visits.data?.length === 0 && <p className="text-xs text-[#59606a]">No recorded visits in this branch.</p>}
                          {visits.data && visits.data.length > 0 && (
                            <ul className="divide-y divide-[#e6e6e6] text-xs">
                              {visits.data.map(visit => (
                                <li key={visit.visit} className="space-y-1 py-2 text-foreground">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="lb-tabular font-medium">
                                      {new Date(visit.createdAt).toLocaleString()}
                                    </span>
                                    <span className="flex items-center gap-1.5">
                                      {visit.urgent && <PilotBadge tone="warning">Urgent</PilotBadge>}
                                      {visit.cancelled ? (
                                        <PilotBadge tone="danger">Cancelled</PilotBadge>
                                      ) : (
                                        <PilotBadge tone="forest">Recorded</PilotBadge>
                                      )}
                                    </span>
                                  </div>
                                  <details className="text-[11px] text-muted-foreground">
                                    <summary className="cursor-pointer select-none hover:text-foreground">
                                      Technical references
                                    </summary>
                                    <p className="lb-mono mt-0.5">
                                      Visit {visit.visit} · Order {visit.id}
                                    </p>
                                  </details>
                                </li>
                              ))}
                            </ul>
                          )}
                          <div className="flex items-center gap-2 pt-1">
                            <PilotButton variant="secondary" size="sm" disabled={!visitPage} onClick={() => setVisitPage(value => value - 1)}>
                              Previous visits
                            </PilotButton>
                            <PilotButton variant="secondary" size="sm" disabled={visits.data?.length !== 25} onClick={() => setVisitPage(value => value + 1)}>
                              Next visits
                            </PilotButton>
                          </div>
                        </div>
                      </details>
                    )}
                    {can('report.read') && (
                      <details className="rounded-[8px] border border-[#e6e6e6] bg-[#fafafa] p-3">
                        <summary className="cursor-pointer text-sm font-medium text-[#1a1a1a]">Released reports</summary>
                        {id&&<ReportHistory key={id} context={revision} permissions={permissions} patient={id}/>}
                      </details>
                    )}
                    {!can('visit.read') && !can('report.read') && (
                      <p className="text-xs text-[#59606a]">No history access in this branch.</p>
                    )}
                  </div>
                </div>
              )}
            </div>
          )
        )}

        {/* REGISTER / EDIT PATIENT FORM */}
        {(screen === 'new' || screen === 'edit') && (
          <form className="space-y-6" onSubmit={handleSubmit(v => save.mutate(v))}>
            <div className="flex flex-wrap items-end justify-between gap-2 border-b border-[#e6e6e6] pb-3.5">
              <div className="space-y-0.5">
                <h2 className="text-[26px] font-semibold leading-tight tracking-[-0.025em] text-black">
                  {screen === 'new' ? 'New patient' : 'Edit ' + p?.patientNo}
                </h2>
                <p className="text-[13px] text-[#59606a]">
                  Enter either a birth date or an observed age. Duplicate matches prompt review before creation.
                </p>
              </div>
              {screen === 'edit' && p && (
                <span className="lb-mono rounded-full border border-[#e6e6e6] bg-[#f5f5f5] px-2.5 py-0.5 text-[11px] font-medium text-[#59606a]">
                  Rev {version}
                </span>
              )}
            </div>

            <fieldset disabled={pending} className="space-y-6">
              {/* Section 1: Identity & Demographics */}
              <div className="space-y-4">
                <h3 className="text-xs font-semibold uppercase tracking-[0.05em] text-[#59606a]">
                  Identity &amp; Demographics
                </h3>
                <div className="grid gap-4 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
                  <label className={labelCls}>
                    Full name
                    <input
                      {...register('fullName')}
                      required
                      autoFocus
                      placeholder="Patient full legal name"
                      aria-invalid={Boolean(errors.fullName)}
                      className={inputCls}
                    />
                    {errors.fullName && (
                      <span className="text-[11px] font-normal text-[#b8220d]">Enter the patient&apos;s full name.</span>
                    )}
                  </label>

                  <label className={labelCls}>
                    Sex
                    <input
                      {...register('sex')}
                      list="lb-patient-sex-options"
                      placeholder="e.g. Female, Male, Other"
                      className={inputCls}
                    />
                    <datalist id="lb-patient-sex-options">
                      <option value="FEMALE" />
                      <option value="MALE" />
                      <option value="OTHER" />
                    </datalist>
                  </label>
                </div>

                {/* Clear Birth Date OR Observed Age Group */}
                <div className="grid gap-4 rounded-[10px] border border-[#e6e6e6] bg-[#fafafa] p-4 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1.45fr)] md:items-end">
                  <label className={labelCls}>
                    Birth date
                    <input
                      type="date"
                      {...register('birthDate')}
                      aria-invalid={Boolean(errors.birthDate)}
                      className={inputCls}
                    />
                  </label>

                  <div className="flex items-center justify-center py-1 md:pb-2.5">
                    <span className="lb-mono rounded-full border border-[#d0d0d0] bg-white px-2.5 py-0.5 text-[10px] font-semibold tracking-[0.06em] text-[#59606a]">
                      OR
                    </span>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-[96px_115px_minmax(0,1fr)]">
                    <label className={labelCls}>
                      Or age
                      <input
                        type="number"
                        min="0"
                        placeholder="0"
                        aria-invalid={Boolean(errors.birthDate)}
                        className={inputCls}
                        {...register('value')}
                      />
                    </label>
                    <label className={labelCls}>
                      Unit
                      <select {...register('unit')} className={inputCls}>
                        <option>YEARS</option>
                        <option>MONTHS</option>
                        <option>DAYS</option>
                      </select>
                    </label>
                    <label className={labelCls}>
                      Observed on
                      <input
                        type="date"
                        aria-invalid={Boolean(errors.birthDate)}
                        className={inputCls}
                        {...register('observedOn')}
                      />
                    </label>
                  </div>
                </div>
                {errors.birthDate && (
                  <p className="text-xs font-medium text-[#b8220d]">{errors.birthDate.message}</p>
                )}
              </div>

              {/* Section 2: Contacts */}
              <div className="space-y-3 border-t border-[#f0f0f0] pt-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-[0.05em] text-[#59606a]">
                      Contacts
                    </h3>
                    <p className="text-xs text-[#59606a]">Add mobile number, email or postal address entries.</p>
                  </div>
                  <PilotButton
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={pending || fields.fields.length >= 20}
                    onClick={() => fields.append({ kind: 'MOBILE', value: '' })}
                  >
                    + Add contact
                  </PilotButton>
                </div>

                {fields.fields.length === 0 ? (
                  <p className="rounded-[8px] border border-dashed border-[#d0d0d0] bg-[#fafafa] px-4 py-3 text-xs text-[#59606a]">
                    No contacts added yet. Click &ldquo;+ Add contact&rdquo; to include a mobile number, email or address.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {fields.fields.map((f, i) => (
                      <div key={f.id} className="grid items-end gap-2.5 rounded-[10px] border border-[#e6e6e6] bg-[#fafafa] p-3 sm:grid-cols-[140px_minmax(0,1fr)_auto]">
                        <label className={labelCls}>
                          Type
                          <select {...register(`contacts.${i}.kind`)} className={inputCls}>
                            <option>MOBILE</option>
                            <option>EMAIL</option>
                            <option>ADDRESS</option>
                          </select>
                        </label>
                        <label className={labelCls}>
                          Contact value
                          <input
                            required
                            placeholder="Phone number, email or address"
                            {...register(`contacts.${i}.value`)}
                            className={inputCls}
                          />
                        </label>
                        <PilotButton type="button" variant="danger" size="md" className="h-10" onClick={() => fields.remove(i)}>
                          Remove
                        </PilotButton>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Section 3: Referral & Restricted Notes */}
              {(read || (read && can('patient.notes'))) && (
                <div className="space-y-4 border-t border-[#f0f0f0] pt-5">
                  <h3 className="text-xs font-semibold uppercase tracking-[0.05em] text-[#59606a]">
                    Referral &amp; Notes
                  </h3>
                  <div className="grid gap-4 md:grid-cols-2">
                    {read && (
                      <div>
                        <label className={labelCls}>
                          Referring doctor
                          <select {...register('doctorId')} className={inputCls}>
                            <option value="">None</option>
                            {getValues('doctorId') && !doctors.data?.items.some(d => d.id === getValues('doctorId')) && (
                              <option value={getValues('doctorId')}>Selected doctor</option>
                            )}
                            {doctors.data?.items.map(d => (
                              <option key={d.id} value={d.id}>{d.name}</option>
                            ))}
                          </select>
                        </label>
                        {pages}
                      </div>
                    )}

                    {read && can('patient.notes') && (
                      <label className={labelCls}>
                        Restricted notes
                        <textarea
                          rows={2}
                          placeholder="Visible only to authorized staff"
                          className="w-full rounded-[8px] border border-[#d0d0d0] bg-white px-3 py-2 text-sm text-[#1a1a1a] placeholder:text-[#7a828c]"
                          {...register('restrictedNotes')}
                        />
                      </label>
                    )}
                  </div>
                </div>
              )}
            </fieldset>

            {Object.keys(errors).length > 0 && (
              <PilotAlert tone="danger" role="alert" icon={<AlertTriangleIcon size={15} />}>
                {errors.birthDate?.message ?? 'Check the name and contact fields.'}
              </PilotAlert>
            )}

            {save.error && (
              <PilotAlert
                tone="warning"
                role="alert"
                id="patient-warning"
                tabIndex={-1}
                icon={<AlertTriangleIcon size={15} />}
              >
                <div className="space-y-2">
                  <p>{failure(save.error)}</p>
                  {screen === 'edit' && p && p.version !== version && (
                    <div className="space-y-1.5 border-t border-[#e5c65c] pt-2 text-xs">
                      <p>Latest · {p.fullName} · {p.birthDate ?? p.age?.observedOn} · {p.contacts.map(c => c.value).join(', ')}</p>
                      <PilotButton type="button" variant="secondary" size="sm" onClick={() => go('edit', p)}>
                        Reload latest profile
                      </PilotButton>
                    </div>
                  )}
                </div>
              </PilotAlert>
            )}

            {review && (
              <div className="space-y-3 rounded-[10px] border border-[#e5c65c] bg-[var(--lb-amber-bg)] p-4">
                {candidates.isPending && <p role="status" className="text-xs text-[#6e5000]">Checking matches…</p>}
                {candidates.error && (
                  <PilotAlert tone="danger" role="alert">{failure(candidates.error)}</PilotAlert>
                )}
                {candidates.data && candidates.data.length > 0 && (
                  <PatientMatchesTable rows={candidates.data} open={x => go('profile', undefined, x)} caption="Possible duplicate patients" />
                )}
                <label className="grid gap-1.5 text-xs font-medium text-[#1a1a1a]">
                  Reason for distinct record
                  <input
                    required
                    {...register('duplicateReason')}
                    placeholder="Explain why this is a distinct patient"
                    className={inputCls}
                  />
                </label>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 border-t border-[#e6e6e6] pt-4">
              <PilotButton
                type="submit"
                variant="primary"
                size="lg"
                disabled={pending || (!!review && !candidates.isSuccess)}
              >
                {pending ? 'Saving…' : review ? 'Confirm distinct record' : 'Save patient'}
              </PilotButton>
              <PilotButton
                type="button"
                variant="secondary"
                size="lg"
                disabled={pending}
                onClick={() => go(screen === 'edit' && p ? 'profile' : read ? 'directory' : 'doctors', screen === 'edit' && p ? p : undefined)}
              >
                Cancel
              </PilotButton>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}
