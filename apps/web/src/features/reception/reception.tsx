'use client';

import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { AccessError } from '@/lib/api/session';
import { Patients, type PatientChoice } from '../patient/patients';
import { item, option, overlappingCodes, reopenSelections, type Option, type SelectedItem } from './reception-selection';
const draft = z.object({
  estimateId: z.uuid(), id: z.uuid(), revision: z.number(), state: z.enum(['DRAFT','CANCELLED']),
  note: z.string(), recordedAt: z.string(), items: z.array(item),
});
type Draft = z.infer<typeof draft>;
const bookingPreview = z.object({
  visitId:z.uuid(), orderId:z.uuid(), urgent:z.boolean(),
  items:z.array(item.extend({itemId:z.uuid(),state:z.literal('BOOKED')})),
});
const estimateChanges=z.object({
  revision:z.number(),selections:z.array(z.object({
    original:z.uuid(),current:option.nullable(),configuration:z.enum(['UNCHANGED','CHANGED','UNAVAILABLE']),
    pricing:z.enum(['UNCHANGED','CHANGED','UNAVAILABLE','RESTRICTED']),originalPrice:option.shape.price,
    components:z.array(z.object({code:z.string(),before:z.uuid().nullish(),after:z.uuid().nullish(),
      change:z.enum(['ADDED','REMOVED','REVISED'])})),
  })),
});

async function request(path: string, revision: string, body?: object, key?: string, cancel?:AbortSignal) {
  const timeout=AbortSignal.timeout(15000);
  const signal=cancel ? AbortSignal.any([timeout,cancel]) : timeout;
  const options = { signal, cache: 'no-store', redirect: 'error' } as const;
  const headers = new Headers({ 'X-Context-Revision': revision });
  if (body) {
    const csrf = await fetch('/api/v1/auth/csrf', options);
    if (!csrf.ok) throw new AccessError(csrf.status);
    headers.set('X-CSRF-TOKEN', z.object({token:z.string()}).parse(await csrf.json()).token);
    headers.set('Idempotency-Key', key!);
    headers.set('Content-Type', 'application/json');
  }
  const response = await fetch('/api/v1/reception/' + path, {
    ...options, headers, method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
  });
  if (!response.ok) throw new AccessError(response.status);
  return await response.json() as unknown;
}

export function Reception({ revision, permissions, close, openSettings }: {
  revision: string; permissions: string[]; close: () => void; openSettings?:()=>void;
}) {
  const can = (permission: string) => permissions.includes(permission);
  const [patients, setPatients] = useState<'patient'|'doctor'>();
  const [booking, setBooking] = useState(false);
  const [patient, setPatient] = useState<PatientChoice>();
  const [doctor, setDoctor] = useState<{id:string;name:string}>();
  const [urgent, setUrgent] = useState(false);
  const [search, setSearch] = useState('');
  const [department,setDepartment]=useState('');
  const [catalogPage, setCatalogPage] = useState(0);
  const [historyPage, setHistoryPage] = useState(0);
  const [revisionPage, setRevisionPage] = useState(0);
  const [state, setState] = useState('');
  const [draftId, setDraftId] = useState('');
  const [filters,setFilters]=useState({createdFrom:'',createdThrough:'',employee:'',mine:false});
  const [compare,setCompare]=useState(false);
  const [selected, setSelected] = useState<SelectedItem[]>([]);
  const [opened, setOpened] = useState<Draft>();
  const [note, setNote] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [dirty, setDirty] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [notice, setNotice] = useState('');
  const retry = useRef<{ signature: string; key: string } | undefined>(undefined);
  const submitting = useRef(false);
  const cache = useQueryClient();
  const scope = ['reception',revision] as const;
  const editable = can('estimate.create') && opened?.state !== 'CANCELLED';
  const canBook = can('order.create') && can('patient.read') && can('catalog.read');
  const catalog = useQuery({ queryKey:[...scope,'catalog',search,department,catalogPage], gcTime:0, retry:false,
    enabled:(booking ? canBook : editable && can('catalog.read')) && !patients,
    queryFn:async({signal})=>z.array(option).parse(await request(
      'catalog?' + new URLSearchParams({q:search,department,page:String(catalogPage)}),revision,undefined,undefined,signal)) });
  const drafts = useQuery({ queryKey:[...scope,'drafts',state,draftId,filters,historyPage], gcTime:0, retry:false,
    enabled:can('estimate.read') && !patients && !booking,
    queryFn:async({signal})=>z.array(draft).parse(await request(
      'estimates?' + new URLSearchParams({state,page:String(historyPage),...(draftId ? {id:draftId} : {}),
        ...(filters.createdFrom ? {createdFrom:filters.createdFrom} : {}),
        ...(filters.createdThrough ? {createdThrough:filters.createdThrough} : {}),
        ...(filters.mine ? {mine:'true'} : filters.employee ? {employee:filters.employee} : {})}),
      revision,undefined,undefined,signal)) });
  const history = useQuery({ queryKey:[...scope,'history',opened?.estimateId,revisionPage], gcTime:0, retry:false,
    enabled:!!opened && can('estimate.read') && !patients && !booking,
    queryFn:async({signal})=>z.array(draft).parse(await request(
      'estimates/'+opened!.estimateId+'/revisions?page='+revisionPage,revision,undefined,undefined,signal)) });
  const changes=useQuery({queryKey:[...scope,'changes',opened?.estimateId,opened?.revision],gcTime:0,retry:false,
    enabled:compare && !!opened && !patients && !booking && can('estimate.read') && can('catalog.read'),
    queryFn:async({signal})=>estimateChanges.parse(await request(
      'estimates/'+opened!.estimateId+'/changes?expectedRevision='+opened!.revision,revision,undefined,undefined,signal))});
  function load(record?: Draft) {
    setOpened(record);
    setSelected(reopenSelections(record?.items ?? []));
    setNote(record?.note ?? '');
    setCancelReason('');
    setDirty(false);
    setConflict(false);
    setCompare(false);
    setRevisionPage(0);
    retry.current=undefined;
  }
  const save = useMutation({
    gcTime:0, retry:false,
    mutationFn: async ({ path, body, key }: { path:string; body:object; key:string }) =>
      draft.parse(await request(path,revision,body,key)),
    onSuccess:async record=>{
      load(record);
      setNotice(record.state==='CANCELLED' ? 'Estimate cancelled.' : `Saved draft revision ${record.revision}.`);
      await cache.invalidateQueries({queryKey:scope});
    },
    onError:async error=>{
      if (error instanceof AccessError && error.status===409) {
        setConflict(true);
        await cache.invalidateQueries({queryKey:[...scope,'drafts']});
      }
      setNotice(error instanceof AccessError && error.status===422
        ? 'One or more selected tests are unavailable. Review the selection.'
        : 'The request could not be saved. Retry with the same details to check the outcome.');
    },
    onSettled:()=>{submitting.current=false;},
  });
  const preview = useMutation({
    retry:false, gcTime:0,
    mutationFn:async (body:object)=>bookingPreview.parse(await request(
      'booking-preview',revision,body,crypto.randomUUID())),
    onSettled:()=>{submitting.current=false;},
  });
  function changeMode(next:boolean) {
    if (!canLeave()) return;
    load();
    preview.reset();
    setPatient(undefined);
    setDoctor(undefined);
    setUrgent(false);
    setNotice('');
    setBooking(next);
  }
  function submit(path:string, body:object) {
    if (submitting.current || conflict) return;
    submitting.current=true;
    const signature=JSON.stringify([path,body]);
    if (retry.current?.signature!==signature) retry.current={signature,key:crypto.randomUUID()};
    setNotice('');
    save.mutate({path,body,key:retry.current.key});
  }
  function canLeave() {
    return !submitting.current && (!dirty || confirm('Discard unsaved estimate changes?'));
  }
  const pending=save.isPending || preview.isPending;
  useEffect(()=>{
    const guard=(event:Event)=>{
      if (pending || (dirty && !confirm('Discard unsaved reception changes?'))) event.preventDefault();
    };
    const unload=(event:BeforeUnloadEvent)=>{if (dirty || pending) event.preventDefault();};
    window.addEventListener('staff-exit',guard);
    window.addEventListener('beforeunload',unload);
    return ()=>{
      window.removeEventListener('staff-exit',guard);
      window.removeEventListener('beforeunload',unload);
    };
  },[dirty,pending]);

  const errors=[catalog.error,drafts.error,history.error,changes.error,save.error,preview.error];
  const overlaps=overlappingCodes(selected);
  function addOption(choice:Option) {
    setSelected(previous=>[...previous,{...choice,componentCodes:choice.components.map(part=>part.code),
      name:choice.kind==='TEST' ? choice.name :
      choice.name+' ('+choice.components.map(part=>part.code).join(', ')+')'}]);
    setDirty(true);
    preview.reset();
  }
  const lost=errors.some(error=>error instanceof AccessError && [401,403,423].includes(error.status)) ||
    [catalog.error,drafts.error].some(error=>error instanceof AccessError && error.status===404);
  useEffect(()=>{
    if (!lost) return;
    setOpened(undefined);
    setSelected([]);
    setNote('');
    setCancelReason('');
    setDirty(false);
    setNotice('');
    setPatient(undefined);
    setDoctor(undefined);
    setUrgent(false);
    retry.current=undefined;
  },[lost]);
  if (lost) return <section><p role="alert">Reception is unavailable. Refresh your session or return to the workspace.</p>
    <button onClick={close}>Back to workspace</button></section>;

  return <section className="space-y-4">
    <button disabled={pending} onClick={()=>{if(canLeave())close();}}>Back to workspace</button>
    <h2>Reception</h2>
    {patients ? <Patients revision={revision} permissions={permissions.filter(code=>code!=='patient.notes')}
      close={()=>setPatients(undefined)} closeLabel="Back to Reception"
      initialDirectory={patients==='doctor' ? 'doctors' : undefined}
      onChoose={booking ? choice=>{
        if (patient && patient.id!==choice.id) {
          if (!confirm('Change patient and clear the current booking selections?')) return;
          setSelected([]);
          setUrgent(false);
        }
        setPatient(choice);
        setDoctor(undefined);
        setDirty(true);
        preview.reset();
        setPatients(undefined);
      } : undefined}
      onChooseDoctor={patients==='doctor' ? choice=>{
        setDoctor(choice);setDirty(true);preview.reset();setPatients(undefined);
      } : undefined}/> : <>
      <nav aria-label="Reception tasks">
        {openSettings && <button onClick={()=>{if(canLeave())openSettings();}} disabled={pending}>Estimate settings</button>}{' '}
        {canBook && <button aria-pressed={booking} onClick={()=>changeMode(true)} disabled={pending || booking}>New booking</button>}{' '}
        {['estimate.create','estimate.read'].some(can) &&
          <button aria-pressed={!booking} onClick={()=>changeMode(false)} disabled={pending || !booking}>Enquiries and estimates</button>}
      </nav>
      {!booking && ['patient.create','patient.read'].some(can) &&
        <button disabled={pending} onClick={()=>setPatients('patient')}>Find or register a patient</button>}
      <h3>{booking ? 'Synthetic booking preparation' : opened ? `Estimate ${opened.estimateId}` : 'New enquiry estimate'}</h3>
      {booking && <>
        {patient && <p>Patient {patient.fullName} · {patient.patientNo}</p>}
        <button disabled={pending} onClick={()=>setPatients('patient')}>{patient ? 'Change patient' : 'Find or register a patient'}</button>{' '}
        <button disabled={pending} onClick={()=>setPatients('doctor')}>{doctor ? 'Change referring doctor' : 'Select referring doctor'}</button>
        {doctor && <p>{doctor.name} <button disabled={pending} onClick={()=>{
          setDoctor(undefined);setDirty(true);preview.reset();
        }}>Clear doctor</button></p>}
        <label><input type="checkbox" checked={urgent} disabled={pending} onChange={event=>{
          setUrgent(event.target.checked);setDirty(true);preview.reset();
        }}/> Urgent</label>
      </>}
      <p>Synthetic draft. Proposed prices are for review only.</p>
      {overlaps.length>0 && <p role="alert">Selected services include {overlaps.join(', ')} more than once.
        Remove a selection before proceeding.</p>}
      {opened && <p>{opened.state} · Revision {opened.revision}</p>}
      {notice && <p role="status">{notice}</p>}
      {conflict && <p role="alert">The draft or session changed. Open the latest revision from Draft Estimates before editing again.</p>}
      {(booking ? canBook : editable) && <>
        <label>Search synthetic services <input type="search" value={search} maxLength={160}
          onChange={event=>{setSearch(event.target.value);setCatalogPage(0);}}/></label>
        <label>Filter tests by department <input type="search" value={department} maxLength={120}
          onChange={event=>{setDepartment(event.target.value);setCatalogPage(0);}}/></label>
        {catalog.isFetching && <p role="status">Finding tests…</p>}
        {catalog.data?.length===0 && <p>No matching tests.</p>}
        <ul>{catalog.data?.map(option=><li key={option.configurationRevision}>
          <button disabled={pending || selected.length>=50 ||
            selected.some(value=>value.configurationRevision===option.configurationRevision)}
            onClick={()=>addOption(option)}>Add {option.code} · {option.name}</button>
          {option.kind!=='TEST' && <span> {option.kind} · {option.components.map(part=>part.code).join(', ')}</span>}
        </li>)}</ul>
        <button disabled={catalogPage===0} onClick={()=>setCatalogPage(catalogPage-1)}>Previous tests</button>{' '}
        <button disabled={catalog.data?.length!==25} onClick={()=>setCatalogPage(catalogPage+1)}>More tests</button>
      </>}
      <h4>Selected tests</h4>
      <ol>{selected.map(value=><li key={value.configurationRevision}>{value.code} · {value.name}{' '}
        {value.price ? <span>Proposed {value.price.amount} {value.price.currency} · {value.price.source}{' '}
          {value.price.rate} · Revision {value.price.revision}</span> : <span>Proposed price unavailable</span>}{' '}
        {value.proposedPriceChanged && <span>Current proposal differs. This draft keeps its original pricing reference.</span>}{' '}
        {value.configurationChanged && <span>A newer test configuration is available. This draft keeps its original revision.</span>}{' '}
        {(booking || editable) && <button disabled={pending} onClick={()=>{
          setSelected(previous=>previous.filter(entry=>entry.configurationRevision!==value.configurationRevision));
          setDirty(true);
          preview.reset();
        }}>Remove {value.code}</button>}</li>)}</ol>
      {booking ? <>
        <button disabled={!patient || !selected.length || pending || overlaps.length>0} onClick={()=>{
          if (!patient || submitting.current) return;
          submitting.current=true;
          preview.mutate({patientId:patient.id,doctorId:doctor?.id,urgent,
            selections:selected.map(value=>value.configurationRevision)});
        }}>Run synthetic booking preview</button>
        {preview.error && <p role="alert">Preview failed. Review the patient and test selection.</p>}
        {preview.data && <section aria-label="Booking preview result">
          <h4>Synthetic visit and order preview</h4>
          <p>Rolled back after validation. {preview.data.urgent ? 'Urgent' : 'Routine'}</p>
          <ol>{preview.data.items.map(value=><li key={value.itemId}>{value.code} · {value.name} · {value.state}</li>)}</ol>
        </section>}
      </> : editable ? <form onSubmit={event=>{
        event.preventDefault();
        submit(opened ? 'estimates/'+opened.estimateId+'/revisions' : 'estimates',{
          expectedRevision:opened?.revision ?? 0, note,
          selections:selected.map(value=>value.configurationRevision),
        });
      }}>
        <label>Estimate note <textarea value={note} maxLength={500} disabled={save.isPending}
          onChange={event=>{setNote(event.target.value);setDirty(true);}}/></label>
        <button disabled={save.isPending || !selected.length || conflict || overlaps.length>0}>Save draft estimate</button>
      </form> : opened?.note && <p>{opened.note}</p>}
      {opened?.state==='DRAFT' && can('estimate.cancel') && <form onSubmit={event=>{
        event.preventDefault();
        if (dirty || !confirm('Cancel this draft estimate?')) return;
        submit('estimates/'+opened.estimateId+'/cancel',{expectedRevision:opened.revision,reason:cancelReason});
      }}>
        <label>Cancellation reason <input value={cancelReason} required maxLength={500}
          onChange={event=>setCancelReason(event.target.value)} /></label>
        <button disabled={dirty || save.isPending || conflict || !cancelReason.trim()}>Cancel estimate</button>
      </form>}
      {opened && can('estimate.create') && <button disabled={pending}
        onClick={()=>{if(canLeave())load();}}>New enquiry estimate</button>}
      {opened && !booking && can('estimate.read') && can('catalog.read') &&
        <button onClick={()=>setCompare(value=>!value)} aria-expanded={compare}>Compare saved selections</button>}
      {compare && opened && <section aria-label="Estimate revision comparison">
        {changes.isPending && <p role="status">Checking current proposals…</p>}
        {changes.isError && <p role="alert">The comparison could not be loaded. Reopen the latest estimate.</p>}
        {changes.data?.selections.map(change=>{
          const current=change.current;
          const original=selected.find(entry=>entry.configurationRevision===change.original);
          return <div key={change.original}>
            <p>{original?.name ?? current?.name ?? 'Saved selection'} · Configuration {change.configuration.toLowerCase()}</p>
            <p>Proposed price {change.pricing.toLowerCase()}</p>
            {change.originalPrice && <p>Saved proposal {change.originalPrice.amount} {change.originalPrice.currency}</p>}
            {current?.price && <p>Current proposal {current.price.amount} {current.price.currency}</p>}
            <ul>{change.components.map(component=><li key={component.code}>{component.code} · {component.change.toLowerCase()}</li>)}</ul>
            {editable && current && (change.configuration==='CHANGED' || change.pricing==='CHANGED') &&
              <button disabled={dirty || pending || conflict} onClick={()=>{
                if (confirm('Adopt this configuration and its displayed proposed price in a new draft revision?')) {
                  submit('estimates/'+opened.estimateId+'/adopt',{expectedRevision:opened.revision,
                    originalSelection:change.original,currentSelection:current.configurationRevision,
                    proposedPriceRevision:current.price?.revision ?? null});
                }
              }}>Adopt current {current.code}</button>}
          </div>;
        })}
      </section>}
      {!booking && can('estimate.read') && <>
        <h3>Draft Estimates</h3>
        <form onSubmit={event=>{
          event.preventDefault();
          const data=new FormData(event.currentTarget);
          const value=String(data.get('draftId') ?? '').trim();
          const employee=String(data.get('employee') ?? '').trim();
          const createdFrom=String(data.get('createdFrom') ?? '');
          const createdThrough=String(data.get('createdThrough') ?? '');
          const mine=data.has('mine');
          if ([value,employee].some(id=>!!id && !z.uuid().safeParse(id).success)) {
            setNotice('Enter a valid draft or employee identifier.');
            return;
          }
          if (createdFrom && createdThrough && createdThrough<createdFrom) {
            setNotice('The through date must be on or after the from date.');
            return;
          }
          setDraftId(value);
          setFilters({createdFrom,createdThrough,employee,mine});
          setHistoryPage(0);
          setNotice('');
        }}>
          <label>Find by draft identifier <input name="draftId" type="search" maxLength={36}/></label>
          <label>Created from <input name="createdFrom" type="date"/></label>
          <label>Created through <input name="createdThrough" type="date"/></label>
          <label><input name="mine" type="checkbox"/> Created by me</label>
          {can('employee.manage') && <label>Original creator account ID <input name="employee" maxLength={36}/></label>}
          <button>Find estimate</button>
        </form>
        <label>Estimate status <select value={state} onChange={event=>{setState(event.target.value);setHistoryPage(0);}}>
          <option value="">All estimates</option><option value="DRAFT">Draft</option><option value="CANCELLED">Cancelled</option>
        </select></label>
        {drafts.isFetching && <p role="status">Loading estimates…</p>}
        {drafts.isError && <p role="alert">Estimate history could not be loaded. Check the filters and try again.</p>}
        {drafts.data?.length===0 && <p>No matching estimates.</p>}
        <ul>{drafts.data?.map(record=><li key={record.id}>
          <button disabled={pending} onClick={()=>{if(canLeave())load(record);}}>Open {record.estimateId} · {record.state}</button>
        </li>)}</ul>
        <button disabled={historyPage===0} onClick={()=>setHistoryPage(historyPage-1)}>Previous estimates</button>{' '}
        <button disabled={drafts.data?.length!==25} onClick={()=>setHistoryPage(historyPage+1)}>More estimates</button>
        {opened && <>
          <h4>Estimate revision history</h4>
          <ul>{history.data?.map(record=><li key={record.id}>
            <details><summary>Revision {record.revision} · {record.state}</summary>
              <time dateTime={record.recordedAt}>{new Date(record.recordedAt).toLocaleString()}</time>
              <p>{record.note}</p>
              <ol>{record.items.map(value=><li key={value.configurationRevision}>{value.code} · {value.name}</li>)}</ol>
            </details>
          </li>)}</ul>
          <button disabled={revisionPage===0} onClick={()=>setRevisionPage(revisionPage-1)}>Previous revisions</button>{' '}
          <button disabled={history.data?.length!==25} onClick={()=>setRevisionPage(revisionPage+1)}>More revisions</button>
        </>}
      </>}
    </>}
  </section>;
}
