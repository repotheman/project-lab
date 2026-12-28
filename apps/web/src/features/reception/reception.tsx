'use client';

import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { AccessError } from '@/lib/api/session';
import { CommercialApiError, getJson } from '../price-draft-preview/api';
import { Patients, type PatientChoice } from '../patient/patients';
import { SyntheticBooking, type BookingInput } from './synthetic-booking';
import { item, option, overlappingCodes, reopenSelections, type Option, type SelectedItem } from './reception-selection';
import { BookingModeIndicator, EstimateStateBadge, ServiceKindBadge } from './reception-ui';
import { PilotAlert, PilotBadge, PilotButton, PilotEmptyState } from '@/components/pilot/primitives';
import {
  AlertTriangleIcon,
  ArrowLeftIcon,
  CheckCircleIcon,
  ClockIcon,
  CloseIcon,
  FileTextIcon,
  InfoIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  StethoscopeIcon,
  UserIcon,
} from '@/components/pilot/icons';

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

function SuccessorReview({changes,catalog,pending,save}:{
  changes:z.infer<typeof estimateChanges>['selections']; catalog:Option[]; pending:boolean;
  save:(selections:string[])=>void;
}) {
  const [alternates,setAlternates]=useState<Record<string,string>>({});
  const [reviewed,setReviewed]=useState<string>();
  const selections=changes.map(change=>alternates[change.original] ?? change.current?.configurationRevision ?? '');
  const signature=JSON.stringify(selections);
  const complete=selections.every(Boolean) && new Set(selections).size===selections.length;
  return <section aria-label="Replacement estimate" className="space-y-2">
    <p>Keep the issued estimate and start a linked replacement draft. Review and issue the replacement in Billing before booking.</p>
    {changes.map(change=>change.current ? <p key={change.original}>
      {change.configuration==='UNCHANGED' ? 'Keep' : 'Replace with'} {change.current.code} · {change.current.name}
    </p> : <label key={change.original} className="block">
      Choose an alternative for unavailable selection {change.original}
      <select value={alternates[change.original] ?? ''} onChange={event=>{
        setAlternates(previous=>({...previous,[change.original]:event.target.value}));
        setReviewed(undefined);
      }}>
        <option value="">Choose from the current catalog</option>
        {catalog.filter(candidate=>candidate.price).map(candidate=>
          <option key={candidate.configurationRevision} value={candidate.configurationRevision}>
            {candidate.code} · {candidate.name}
          </option>)}
      </select>
    </label>)}
    <label className="block"><input type="checkbox" checked={reviewed===signature}
      onChange={event=>setReviewed(event.target.checked ? signature : undefined)}/>
      {' '}I reviewed the replacement selections</label>
    <PilotButton size="sm" disabled={!complete || reviewed!==signature || pending}
      onClick={()=>save(selections)}>Create linked replacement draft</PilotButton>
  </section>;
}

export function Reception({ revision, permissions, close, openSettings }: {
  revision: string; permissions: string[]; close: () => void; openSettings?:()=>void;
}) {
  const can = (permission: string) => permissions.includes(permission);
  const [patients, setPatients] = useState<'patient'|'doctor'>();
  const [booking, setBooking] = useState(false);
  const [estimateSource,setEstimateSource]=useState<BookingInput['estimate']>();
  const [committing,setCommitting]=useState(false);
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
  const serviceSearchRef = useRef<HTMLInputElement>(null);
  useEffect(()=>{
    const shortcut=(e:KeyboardEvent)=>{
      if(e.key!=='/' || e.ctrlKey || e.metaKey || e.altKey || patients) return;
      const target=e.target as HTMLElement|null;
      const tag=target?.tagName;
      if(tag==='INPUT' || tag==='TEXTAREA' || tag==='SELECT' || target?.isContentEditable) return;
      if(serviceSearchRef.current){e.preventDefault();serviceSearchRef.current.focus();}
    };
    window.addEventListener('keydown',shortcut);
    return ()=>window.removeEventListener('keydown',shortcut);
  },[patients]);
  const cache = useQueryClient();
  const scope = ['reception',revision] as const;
  const editable = can('estimate.create') && opened?.state !== 'CANCELLED';
  const canBook = can('order.create') && can('patient.read') && can('catalog.read');
  const durable=useQuery({queryKey:[...scope,'booking-availability'],retry:false,gcTime:0,
    enabled:canBook && can('invoice.create') && can('invoice.read'),
    queryFn:async({signal})=>z.object({available:z.boolean()}).parse(
      await request('synthetic/bookings/availability',revision,undefined,undefined,signal)).available});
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
  const issuance=useQuery({queryKey:[...scope,'issuance',opened?.estimateId],retry:false,
    enabled:!!opened && compare && !patients && !booking && can('estimate.read'),
    queryFn:async({signal})=>{
      try {
        return z.object({state:z.string()}).parse(
          await getJson('billing/synthetic/estimates/'+opened!.estimateId,revision,signal));
      } catch (error) {
        if (error instanceof CommercialApiError && error.status===404) return null;
        throw error;
      }
    }});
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
    setEstimateSource(undefined);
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
    return !submitting.current && !committing && (!dirty || confirm('Discard unsaved estimate changes?'));
  }
  const pending=save.isPending || preview.isPending || committing;
  const bookingInput:BookingInput|undefined=patient && selected.length && !overlappingCodes(selected).length
    ? {patient:patient.id,doctor:doctor?.id,urgent,selection:{selections:selected.map(value=>value.configurationRevision)},
      estimate:estimateSource}
    : undefined;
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
  if (lost) {
    return (
      <section className="lb-reception space-y-4 rounded-[12px] border border-[#e6e6e6] bg-white p-6">
        <PilotAlert tone="danger" role="alert" icon={<AlertTriangleIcon size={15} />}>
          Reception is unavailable. Refresh your session or return to the workspace.
        </PilotAlert>
        <PilotButton variant="secondary" onClick={close}>
          <ArrowLeftIcon size={15} />
          Back to workspace
        </PilotButton>
      </section>
    );
  }

  return (
    <section className="lb-reception space-y-5">
      {/* Compact Reception Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-[12px] border border-[#e6e6e6] bg-white px-5 py-4">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <PilotButton
            variant="ghost"
            size="sm"
            disabled={pending}
            onClick={() => { if (canLeave()) close(); }}
          >
            <ArrowLeftIcon size={15} />
            Back to workspace
          </PilotButton>
          <span aria-hidden="true" className="hidden h-5 w-px bg-[#e6e6e6] sm:inline-block" />
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-2xl font-semibold tracking-[-0.025em] text-black">Reception</h2>
            <PilotBadge tone="stone">
              <InfoIcon size={11} />
              Synthetic draft
            </PilotBadge>
            {dirty && (
              <PilotBadge tone="warning">
                <ClockIcon size={11} />
                Unsaved changes
              </PilotBadge>
            )}
          </div>
        </div>

        <nav aria-label="Reception tasks" className="flex flex-wrap items-center gap-2">
          {openSettings && (
            <PilotButton
              variant="secondary"
              size="sm"
              onClick={() => { if (canLeave()) openSettings(); }}
              disabled={pending}
            >
              <SettingsIcon size={14} />
              Estimate settings
            </PilotButton>
          )}
          <div className="inline-flex items-center gap-1 rounded-full border border-[#e6e6e6] bg-[#f5f5f5] p-1">
            {canBook && (
              <button
                type="button"
                aria-pressed={booking}
                onClick={() => changeMode(true)}
                disabled={pending || booking}
                className={
                  booking
                    ? 'inline-flex min-h-8 cursor-default items-center rounded-full bg-black px-3.5 text-xs font-medium text-white'
                    : 'inline-flex min-h-8 cursor-pointer items-center rounded-full px-3.5 text-xs font-medium text-[#1a1a1a] hover:bg-white disabled:cursor-not-allowed disabled:opacity-50'
                }
              >
                New booking
              </button>
            )}
            {['estimate.create','estimate.read'].some(can) && (
              <button
                type="button"
                aria-pressed={!booking}
                onClick={() => changeMode(false)}
                disabled={pending || !booking}
                className={
                  !booking
                    ? 'inline-flex min-h-8 cursor-default items-center rounded-full bg-black px-3.5 text-xs font-medium text-white'
                    : 'inline-flex min-h-8 cursor-pointer items-center rounded-full px-3.5 text-xs font-medium text-[#1a1a1a] hover:bg-white disabled:cursor-not-allowed disabled:opacity-50'
                }
              >
                Enquiries and estimates
              </button>
            )}
          </div>
        </nav>
      </div>

      {patients ? (
        <Patients
          revision={revision}
          permissions={permissions.filter(code => code !== 'patient.notes')}
          close={() => setPatients(undefined)}
          closeLabel="Back to Reception"
          initialDirectory={patients === 'doctor' ? 'doctors' : undefined}
          onChoose={booking ? choice => {
            if (patient && patient.id !== choice.id) {
              if (!confirm('Change patient and clear the current booking selections?')) return;
              if (!estimateSource) setSelected([]);
              setUrgent(false);
            }
            setPatient(choice);
            setDoctor(undefined);
            setDirty(true);
            preview.reset();
            setPatients(undefined);
          } : undefined}
          onChooseDoctor={patients === 'doctor' ? choice => {
            setDoctor(choice); setDirty(true); preview.reset(); setPatients(undefined);
          } : undefined}
        />
      ) : (
        <div className="space-y-5">
          {/* Status & Safeguard Alerts */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[#e6e6e6] bg-[#fafafa] px-4 py-2.5 text-xs text-[#59606a]">
              <span className="inline-flex items-center gap-2">
                <InfoIcon size={14} className="shrink-0 text-[#1c3b36]" />
                Synthetic draft. Proposed prices are for review only.
              </span>
              <BookingModeIndicator booking={booking} hasPatient={Boolean(patient)} />
            </div>

            {notice && (
              <PilotAlert
                tone={notice.includes('could not') || notice.includes('unavailable') || notice.includes('valid') || notice.includes('after') ? 'warning' : 'success'}
                role="status"
                icon={<CheckCircleIcon size={15} />}
              >
                {notice}
              </PilotAlert>
            )}

            {conflict && (
              <PilotAlert tone="danger" role="alert" icon={<AlertTriangleIcon size={15} />}>
                The draft or session changed. Open the latest revision from Draft Estimates before editing again.
              </PilotAlert>
            )}

            {overlaps.length > 0 && (
              <PilotAlert tone="danger" role="alert" icon={<AlertTriangleIcon size={15} />}>
                Selected services include <span className="lb-mono font-semibold">{overlaps.join(', ')}</span> more than once.
                Remove a selection before proceeding.
              </PilotAlert>
            )}
          </div>

          {/* Main 2-column POS Grid */}
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_390px] xl:grid-cols-[minmax(0,1fr)_430px]">
            {/* LEFT COLUMN: Context + Search + Revisions */}
            <div className="min-w-0 space-y-5">
              {/* Active Session / Context Panel */}
              <div className="rounded-[12px] border border-[#e6e6e6] bg-white">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#e6e6e6] px-5 py-4">
                  <div className="min-w-0 space-y-1">
                    <h3 className="break-all text-lg font-semibold tracking-[-0.015em] text-black">
                      {booking ? 'Synthetic booking preparation' : opened ? `Estimate ${opened.estimateId}` : 'New enquiry estimate'}
                    </h3>
                    {opened && (
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#59606a]">
                        <EstimateStateBadge state={opened.state} />
                        <span className="lb-mono font-medium text-[#1a1a1a]">
                          {opened.state} · Revision {opened.revision}
                        </span>
                      </div>
                    )}
                    {!opened && !booking && (
                      <p className="text-xs text-[#59606a]">
                        Enquiry estimate without a patient record. Select tests or packages to save a draft.
                      </p>
                    )}
                    {booking && estimateSource && (
                      <p className="lb-mono text-xs text-[#1c3b36]">
                        Converting estimate {estimateSource.id} (rev {estimateSource.revision})
                      </p>
                    )}
                  </div>

                  {!booking && ['patient.create','patient.read'].some(can) && (
                    <PilotButton variant="secondary" size="sm" disabled={pending} onClick={() => setPatients('patient')}>
                      <UserIcon size={14} />
                      Find or register a patient
                    </PilotButton>
                  )}
                </div>

                {booking && (
                  <div className="space-y-4 px-5 py-4">
                    {/* Patient Identity Slot */}
                    <div
                      className={
                        patient
                          ? 'flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[#36c95d] bg-[#ebfff0] px-4 py-3'
                          : 'flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-dashed border-[#d0d0d0] bg-[#fafafa] px-4 py-3'
                      }
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div className={patient ? 'flex size-9 shrink-0 items-center justify-center rounded-full bg-[#6bff91] text-black' : 'flex size-9 shrink-0 items-center justify-center rounded-full bg-white border border-[#e6e6e6] text-[#59606a]'}>
                          <UserIcon size={16} />
                        </div>
                        <div className="min-w-0">
                          {patient ? (
                            <>
                              <p className="text-sm font-semibold text-[#1a1a1a]">
                                Patient {patient.fullName} · <span className="lb-mono">{patient.patientNo}</span>
                              </p>
                              <p className="text-xs text-[#14472a]">Confirmed for this booking</p>
                            </>
                          ) : (
                            <>
                              <p className="text-sm font-medium text-[#1a1a1a]">No patient selected</p>
                              <p className="text-xs text-[#59606a]">Confirm a patient identity before running booking preview.</p>
                            </>
                          )}
                        </div>
                      </div>
                      <PilotButton variant={patient ? 'secondary' : 'primary'} size="sm" disabled={pending} onClick={() => setPatients('patient')}>
                        {patient ? 'Change patient' : 'Find or register a patient'}
                      </PilotButton>
                    </div>

                    {/* Referring doctor & Urgency row */}
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <PilotButton variant="secondary" size="sm" disabled={pending} onClick={() => setPatients('doctor')}>
                          <StethoscopeIcon size={14} />
                          {doctor ? 'Change referring doctor' : 'Select referring doctor'}
                        </PilotButton>
                        {doctor && (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#e6e6e6] bg-[#f5f5f5] py-1 pl-3 pr-1.5 text-xs font-medium text-[#1a1a1a]">
                            {doctor.name}
                            <button
                              type="button"
                              disabled={pending}
                              onClick={() => { setDoctor(undefined); setDirty(true); preview.reset(); }}
                              className="inline-flex cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-[#59606a] hover:bg-white hover:text-black disabled:opacity-50"
                            >
                              <CloseIcon size={11} />
                              Clear doctor
                            </button>
                          </span>
                        )}
                      </div>

                      <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-[#e6e6e6] bg-white px-3 py-1.5 text-xs font-medium text-[#1a1a1a] hover:bg-[#f5f5f5]">
                        <input
                          type="checkbox"
                          checked={urgent}
                          disabled={pending}
                          onChange={event => {
                            setUrgent(event.target.checked); setDirty(true); preview.reset();
                          }}
                        />
                        Urgent
                      </label>
                    </div>
                  </div>
                )}
              </div>

              {/* Service Search & Available Results */}
              {(booking ? canBook && !estimateSource : editable) && (
                <div className="rounded-[12px] border border-[#e6e6e6] bg-white">
                  <div className="space-y-3 border-b border-[#e6e6e6] px-5 py-4">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-sm font-semibold text-black">Available services</h4>
                      {catalog.isFetching && (
                        <span role="status" className="text-xs font-medium text-[#59606a]">
                          Finding tests…
                        </span>
                      )}
                    </div>
                    <div className="grid gap-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
                      <label className="grid gap-1.5 text-xs font-medium text-[#59606a]">
                        Search synthetic services
                        <div className="relative">
                          <SearchIcon size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#59606a]" />
                          <input
                            ref={serviceSearchRef}
                            type="search"
                            value={search}
                            maxLength={160}
                            placeholder="Test name, code or alias"
                            onChange={event => { setSearch(event.target.value); setCatalogPage(0); }}
                            className="h-10 w-full rounded-[8px] border border-[#d0d0d0] bg-white pl-9 pr-10 text-sm text-[#1a1a1a]"
                          />
                          {!search && (
                            <kbd aria-hidden="true" className="lb-mono pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-[#d0d0d0] bg-[#f5f5f5] px-1.5 py-0.5 text-[10px] font-medium text-[#59606a]">/</kbd>
                          )}
                        </div>
                      </label>
                      <label className="grid gap-1.5 text-xs font-medium text-[#59606a]">
                        Filter tests by department
                        <input
                          type="search"
                          value={department}
                          maxLength={120}
                          placeholder="Department name"
                          onChange={event => { setDepartment(event.target.value); setCatalogPage(0); }}
                          className="h-10 w-full rounded-[8px] border border-[#d0d0d0] bg-white px-3 text-sm text-[#1a1a1a]"
                        />
                      </label>
                    </div>
                  </div>

                  {/* Dense Service Result Rows */}
                  {catalog.data?.length === 0 ? (
                    <div className="p-5">
                      <PilotEmptyState
                        icon={<SearchIcon size={16} />}
                        title="No matching tests."
                        description="Try another test name, code, alias, or clear the department filter."
                      />
                    </div>
                  ) : (
                    <ul className="divide-y divide-[#e6e6e6]">
                      {catalog.data?.map(choice => {
                        const isAdded = selected.some(value => value.configurationRevision === choice.configurationRevision);
                        return (
                          <li
                            key={choice.configurationRevision}
                            className={
                              isAdded
                                ? 'flex flex-wrap items-center justify-between gap-3 bg-[#ebfff0]/60 px-5 py-2.5'
                                : 'flex flex-wrap items-center justify-between gap-3 px-5 py-2.5 transition-colors hover:bg-[#fafafa]'
                            }
                          >
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="lb-mono text-xs font-semibold text-black">{choice.code}</span>
                                <span className="text-sm font-medium text-[#1a1a1a]">{choice.name}</span>
                                <ServiceKindBadge kind={choice.kind} />
                              </div>
                              {choice.kind !== 'TEST' && (
                                <p className="lb-mono text-[11px] text-[#59606a]">
                                  {choice.kind} · {choice.components.map(part => part.code).join(', ')}
                                </p>
                              )}
                            </div>

                            <div className="flex shrink-0 items-center gap-3">
                              {choice.price && (
                                <span className="lb-tabular text-xs font-medium text-[#1a1a1a]">
                                  {choice.price.amount} <span className="text-[#59606a]">{choice.price.currency}</span>
                                </span>
                              )}
                              <PilotButton
                                variant={isAdded ? 'mint' : 'secondary'}
                                size="sm"
                                disabled={pending || selected.length >= 50 || isAdded}
                                onClick={() => addOption(choice)}
                              >
                                {isAdded ? <CheckCircleIcon size={13} /> : <PlusIcon size={13} />}
                                Add {choice.code} · {choice.name}
                              </PilotButton>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  {/* Pagination Footer */}
                  <div className="flex items-center justify-between border-t border-[#e6e6e6] bg-[#fafafa] px-5 py-2.5 rounded-b-[12px]">
                    <PilotButton variant="secondary" size="sm" disabled={catalogPage === 0} onClick={() => setCatalogPage(catalogPage - 1)}>
                      Previous tests
                    </PilotButton>
                    <span className="lb-mono text-[11px] text-[#59606a]">Page {catalogPage + 1}</span>
                    <PilotButton variant="secondary" size="sm" disabled={catalog.data?.length !== 25} onClick={() => setCatalogPage(catalogPage + 1)}>
                      More tests
                    </PilotButton>
                  </div>
                </div>
              )}

              {/* Estimate Comparison Panel */}
              {compare && opened && (
                <section
                  aria-label="Estimate revision comparison"
                  className="space-y-3 rounded-[12px] border border-[#e6e6e6] bg-white p-5"
                >
                  <div className="flex items-center justify-between border-b border-[#e6e6e6] pb-3">
                    <h4 className="text-sm font-semibold text-black">Estimate revision comparison</h4>
                    {changes.isPending && (
                      <span role="status" className="text-xs text-[#59606a]">Checking current proposals…</span>
                    )}
                  </div>
                  {changes.isError && (
                    <PilotAlert tone="danger" role="alert" icon={<AlertTriangleIcon size={15} />}>
                      The comparison could not be loaded. Reopen the latest estimate.
                    </PilotAlert>
                  )}
                    {issuance.data && ['ISSUED','EXPIRED'].includes(issuance.data.state) &&
                      can('estimate.create') && can('price.read') && changes.data &&
                      <SuccessorReview key={opened.estimateId} changes={changes.data.selections}
                        catalog={catalog.data ?? []} pending={dirty || pending || conflict}
                        save={selections=>submit('synthetic/estimates/'+opened.estimateId+'/successors',{
                          expectedRevision:opened.revision,selections,
                        })}/>}
                  <div className="divide-y divide-[#e6e6e6]">
                    {changes.data?.selections.map(change => {
                      const current = change.current;
                      const original = selected.find(entry => entry.configurationRevision === change.original);
                      const configChanged = change.configuration !== 'UNCHANGED';
                      const priceChanged = change.pricing !== 'UNCHANGED';
                      return (
                        <div key={change.original} className="space-y-2 py-3.5 first:pt-1 last:pb-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-sm font-semibold text-black">
                              {original?.name ?? current?.name ?? 'Saved selection'} · Configuration {change.configuration.toLowerCase()}
                            </p>
                            <div className="flex items-center gap-1.5">
                              <PilotBadge tone={configChanged ? 'warning' : 'mint'}>
                                Config: {change.configuration.toLowerCase()}
                              </PilotBadge>
                              <PilotBadge tone={priceChanged ? 'warning' : 'neutral'}>
                                Proposed price {change.pricing.toLowerCase()}
                              </PilotBadge>
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-4 text-xs text-[#59606a]">
                            {change.originalPrice && (
                              <span className="lb-tabular">
                                Saved proposal <strong className="text-[#1a1a1a]">{change.originalPrice.amount} {change.originalPrice.currency}</strong>
                              </span>
                            )}
                            {current?.price && (
                              <span className="lb-tabular">
                                Current proposal <strong className="text-[#1a1a1a]">{current.price.amount} {current.price.currency}</strong>
                              </span>
                            )}
                          </div>
                          {change.components.length > 0 && (
                            <ul className="flex flex-wrap gap-1.5 pt-1">
                              {change.components.map(component => (
                                <li key={component.code} className="lb-mono rounded-full border border-[#e6e6e6] bg-[#f5f5f5] px-2.5 py-0.5 text-[11px] text-[#1a1a1a]">
                                  {component.code} · {component.change.toLowerCase()}
                                </li>
                              ))}
                            </ul>
                          )}
                          {editable && current && (change.configuration === 'CHANGED' || change.pricing === 'CHANGED') && (
                            <div className="pt-1">
                              <PilotButton
                                variant="mint"
                                size="sm"
                                disabled={dirty || pending || conflict}
                                onClick={() => {
                                  if (confirm('Adopt this configuration and its displayed proposed price in a new draft revision?')) {
                                    submit('estimates/' + opened.estimateId + '/adopt', {
                                      expectedRevision: opened.revision,
                                      originalSelection: change.original,
                                      currentSelection: current.configurationRevision,
                                      proposedPriceRevision: current.price?.revision ?? null,
                                    });
                                  }
                                }}
                              >
                                Adopt current {current.code}
                              </PilotButton>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}
            </div>

            {/* RIGHT COLUMN: Sticky Selected Services & Summary Panel */}
            <aside className="space-y-4 lg:sticky lg:top-4">
              <div className="rounded-[12px] border border-[#e6e6e6] bg-white">
                <div className="flex items-center justify-between border-b border-[#e6e6e6] px-5 py-3.5">
                  <h4 className="text-sm font-semibold text-black">Selected tests</h4>
                  <PilotBadge tone={selected.length > 0 ? 'mint' : 'neutral'}>
                    <span className="lb-tabular">{selected.length}</span>
                  </PilotBadge>
                </div>

                {selected.length === 0 ? (
                  <div className="p-5">
                    <PilotEmptyState
                      icon={<FileTextIcon size={16} />}
                      title="No services selected yet"
                      description="Add tests, packages or profiles from the search panel to assemble this selection."
                    />
                  </div>
                ) : (
                  <ol className="divide-y divide-[#e6e6e6]">
                    {selected.map((value, idx) => (
                      <li key={value.configurationRevision} className="space-y-2 px-5 py-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-sm font-medium leading-snug text-[#1a1a1a]">
                              <span className="lb-mono mr-1.5 text-xs text-[#59606a]">{idx + 1}.</span>
                              <span className="lb-mono font-semibold text-black">{value.code}</span> · {value.name}
                            </p>
                            {value.price ? (
                              <p className="lb-tabular text-xs text-[#59606a]">
                                Proposed <strong className="font-semibold text-[#1a1a1a]">{value.price.amount} {value.price.currency}</strong> · {value.price.source}{' '}
                                {value.price.rate} · Revision {value.price.revision}
                              </p>
                            ) : (
                              <p className="text-xs text-[#59606a]">Proposed price unavailable</p>
                            )}
                          </div>
                          {(booking ? !estimateSource : editable) && (
                            <PilotButton
                              variant="ghost"
                              size="sm"
                              disabled={pending}
                              onClick={() => {
                                setSelected(previous => previous.filter(entry => entry.configurationRevision !== value.configurationRevision));
                                setDirty(true);
                                preview.reset();
                              }}
                              className="shrink-0 text-[#59606a] hover:bg-[#fff1ee] hover:text-[#b8220d]"
                            >
                              <CloseIcon size={12} />
                              Remove {value.code}
                            </PilotButton>
                          )}
                        </div>
                        {(value.proposedPriceChanged || value.configurationChanged) && (
                          <div className="space-y-1">
                            {value.proposedPriceChanged && (
                              <p className="rounded-[6px] border border-[#e5c65c] bg-[#fff9e6] px-2.5 py-1 text-[11px] text-[#6e5000]">
                                Current proposal differs. This draft keeps its original pricing reference.
                              </p>
                            )}
                            {value.configurationChanged && (
                              <p className="rounded-[6px] border border-[#e5c65c] bg-[#fff9e6] px-2.5 py-1 text-[11px] text-[#6e5000]">
                                A newer test configuration is available. This draft keeps its original revision.
                              </p>
                            )}
                          </div>
                        )}
                      </li>
                    ))}
                  </ol>
                )}

                {/* Action Footer inside Summary Panel */}
                <div className="space-y-3 border-t border-[#e6e6e6] bg-[#fafafa] px-5 py-4 rounded-b-[12px]">
                  {booking ? (
                    <>
                      {durable.data && bookingInput && (
                        <SyntheticBooking
                          key={JSON.stringify(bookingInput)}
                          input={bookingInput}
                          request={(path, body, key) => request(path, revision, body, key)}
                          onConfirmed={() => setDirty(false)}
                          onPending={setCommitting}
                        />
                      )}
                      <PilotButton
                        variant="primary"
                        size="lg"
                        className="w-full font-semibold"
                        disabled={!patient || !selected.length || pending || overlaps.length > 0}
                        onClick={() => {
                          if (!patient || submitting.current) return;
                          submitting.current = true;
                          preview.mutate({
                            patientId: patient.id,
                            doctorId: doctor?.id,
                            urgent,
                            selections: selected.map(value => value.configurationRevision),
                          });
                        }}
                      >
                        {preview.isPending ? 'Running preview…' : 'Run synthetic booking preview'}
                      </PilotButton>
                      {preview.error && (
                        <PilotAlert tone="danger" role="alert" icon={<AlertTriangleIcon size={15} />}>
                          Preview failed. Review the patient and test selection.
                        </PilotAlert>
                      )}
                      {preview.data && (
                        <section
                          aria-label="Booking preview result"
                          className="space-y-2 rounded-[10px] border border-[#36c95d] bg-[#ebfff0] p-3.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <h4 className="text-xs font-semibold uppercase tracking-[0.04em] text-[#14472a]">
                              Synthetic visit and order preview
                            </h4>
                            <PilotBadge tone={preview.data.urgent ? 'danger' : 'mint'}>
                              {preview.data.urgent ? 'Urgent' : 'Routine'}
                            </PilotBadge>
                          </div>
                          <p className="text-xs text-[#14472a]">
                            Rolled back after validation. {preview.data.urgent ? 'Urgent' : 'Routine'}
                          </p>
                          <ol className="space-y-1 border-t border-[#8ee5a4] pt-2 text-xs text-[#1a1a1a]">
                            {preview.data.items.map(value => (
                              <li key={value.itemId} className="lb-mono">
                                {value.code} · {value.name} · {value.state}
                              </li>
                            ))}
                          </ol>
                        </section>
                      )}
                    </>
                  ) : editable ? (
                    <form
                      className="space-y-3"
                      onSubmit={event => {
                        event.preventDefault();
                        submit(opened ? 'estimates/' + opened.estimateId + '/revisions' : 'estimates', {
                          expectedRevision: opened?.revision ?? 0,
                          note,
                          selections: selected.map(value => value.configurationRevision),
                        });
                      }}
                    >
                      <label className="grid gap-1.5 text-xs font-medium text-[#59606a]">
                        Estimate note
                        <textarea
                          value={note}
                          maxLength={500}
                          rows={2}
                          placeholder="Optional internal note for this draft"
                          disabled={save.isPending}
                          onChange={event => { setNote(event.target.value); setDirty(true); }}
                          className="w-full rounded-[8px] border border-[#d0d0d0] bg-white px-3 py-2 text-sm text-[#1a1a1a]"
                        />
                      </label>
                      <PilotButton
                        type="submit"
                        variant="primary"
                        size="lg"
                        className="w-full font-semibold"
                        disabled={save.isPending || !selected.length || conflict || overlaps.length > 0}
                      >
                        {save.isPending ? 'Saving draft…' : 'Save draft estimate'}
                      </PilotButton>
                    </form>
                  ) : (
                    opened?.note && (
                      <div className="rounded-[8px] border border-[#e6e6e6] bg-white px-3 py-2 text-xs text-[#1a1a1a]">
                        <span className="block text-[11px] font-medium text-[#59606a]">Saved note</span>
                        <p className="mt-0.5">{opened.note}</p>
                      </div>
                    )
                  )}

                  {/* Secondary Estimate Actions */}
                  {!booking && opened && (
                    <div className="flex flex-wrap gap-2 border-t border-[#e6e6e6] pt-3">
                      {can('estimate.create') && (
                        <PilotButton
                          variant="secondary"
                          size="sm"
                          disabled={pending}
                          onClick={() => { if (canLeave()) load(); }}
                        >
                          <PlusIcon size={13} />
                          New enquiry estimate
                        </PilotButton>
                      )}
                      {opened.state === 'DRAFT' && durable.data && can('estimate.convert') && can('estimate.read') && (
                        <PilotButton
                          variant="mint"
                          size="sm"
                          disabled={dirty || pending || conflict || !selected.length}
                          onClick={() => {
                            setEstimateSource({ id: opened.estimateId, revision: opened.revision });
                            setBooking(true);
                            setCompare(false);
                          }}
                        >
                          Prepare estimate conversion
                        </PilotButton>
                      )}
                      {can('estimate.read') && can('catalog.read') && (
                        <PilotButton
                          variant="secondary"
                          size="sm"
                          onClick={() => setCompare(value => !value)}
                          aria-expanded={compare}
                        >
                          Compare saved selections
                        </PilotButton>
                      )}
                    </div>
                  )}

                  {/* Cancellation Form */}
                  {!booking && opened?.state === 'DRAFT' && can('estimate.cancel') && (
                    <form
                      className="space-y-2 border-t border-[#e6e6e6] pt-3"
                      onSubmit={event => {
                        event.preventDefault();
                        if (dirty || !confirm('Cancel this draft estimate?')) return;
                        submit('estimates/' + opened.estimateId + '/cancel', {
                          expectedRevision: opened.revision,
                          reason: cancelReason,
                        });
                      }}
                    >
                      <label className="grid gap-1 text-xs font-medium text-[#59606a]">
                        Cancellation reason
                        <input
                          value={cancelReason}
                          required
                          maxLength={500}
                          placeholder="Reason for cancelling this draft"
                          onChange={event => setCancelReason(event.target.value)}
                          className="h-9 w-full rounded-[8px] border border-[#d0d0d0] bg-white px-3 text-sm text-[#1a1a1a]"
                        />
                      </label>
                      <PilotButton
                        type="submit"
                        variant="danger"
                        size="sm"
                        className="w-full"
                        disabled={dirty || save.isPending || conflict || !cancelReason.trim()}
                      >
                        Cancel estimate
                      </PilotButton>
                    </form>
                  )}
                </div>
              </div>
            </aside>
          </div>

          {/* Draft Estimates Directory & Revision History */}
          {!booking && can('estimate.read') && (
            <div className="space-y-4">
              <div className="rounded-[12px] border border-[#e6e6e6] bg-white">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e6e6e6] px-5 py-4">
                  <div className="space-y-0.5">
                    <h3 className="text-base font-semibold text-black">Draft Estimates</h3>
                    <p className="text-xs text-[#59606a]">Search and reopen saved draft estimates in the active branch.</p>
                  </div>
                  <label className="flex items-center gap-2 text-xs font-medium text-[#59606a]">
                    Estimate status
                    <select
                      value={state}
                      onChange={event => { setState(event.target.value); setHistoryPage(0); }}
                      className="h-9 min-w-[140px] rounded-[8px] border border-[#d0d0d0] bg-white px-2.5 text-sm text-[#1a1a1a]"
                    >
                      <option value="">All estimates</option>
                      <option value="DRAFT">Draft</option>
                      <option value="CANCELLED">Cancelled</option>
                    </select>
                  </label>
                </div>

                {/* Filter Bar */}
                <form
                  className="grid gap-3 border-b border-[#e6e6e6] bg-[#fafafa] px-5 py-3.5 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.6fr)_155px_155px_auto_auto]"
                  onSubmit={event => {
                    event.preventDefault();
                    const data = new FormData(event.currentTarget);
                    const value = String(data.get('draftId') ?? '').trim();
                    const employee = String(data.get('employee') ?? '').trim();
                    const createdFrom = String(data.get('createdFrom') ?? '');
                    const createdThrough = String(data.get('createdThrough') ?? '');
                    const mine = data.has('mine');
                    if ([value, employee].some(id => !!id && !z.uuid().safeParse(id).success)) {
                      setNotice('Enter a valid draft or employee identifier.');
                      return;
                    }
                    if (createdFrom && createdThrough && createdThrough < createdFrom) {
                      setNotice('The through date must be on or after the from date.');
                      return;
                    }
                    setDraftId(value);
                    setFilters({ createdFrom, createdThrough, employee, mine });
                    setHistoryPage(0);
                    setNotice('');
                  }}
                >
                  <label className="grid gap-1 text-xs font-medium text-[#59606a]">
                    Find by draft identifier
                    <input
                      name="draftId"
                      type="search"
                      maxLength={36}
                      placeholder="UUID identifier"
                      className="lb-mono h-9 w-full rounded-[8px] border border-[#d0d0d0] bg-white px-3 text-xs text-[#1a1a1a]"
                    />
                  </label>
                  <label className="grid gap-1 text-xs font-medium text-[#59606a]">
                    Created from
                    <input
                      name="createdFrom"
                      type="date"
                      className="h-9 w-full rounded-[8px] border border-[#d0d0d0] bg-white px-2.5 text-xs text-[#1a1a1a]"
                    />
                  </label>
                  <label className="grid gap-1 text-xs font-medium text-[#59606a]">
                    Created through
                    <input
                      name="createdThrough"
                      type="date"
                      className="h-9 w-full rounded-[8px] border border-[#d0d0d0] bg-white px-2.5 text-xs text-[#1a1a1a]"
                    />
                  </label>
                  <label className="flex min-h-9 cursor-pointer items-center gap-2 self-end rounded-[8px] border border-[#e6e6e6] bg-white px-3 text-xs font-medium text-[#1a1a1a]">
                    <input name="mine" type="checkbox" />
                    Created by me
                  </label>
                  {can('employee.manage') && (
                    <label className="grid gap-1 text-xs font-medium text-[#59606a] sm:col-span-2 lg:col-span-3">
                      Original creator account ID
                      <input
                        name="employee"
                        maxLength={36}
                        placeholder="Account UUID"
                        className="lb-mono h-9 w-full rounded-[8px] border border-[#d0d0d0] bg-white px-3 text-xs text-[#1a1a1a]"
                      />
                    </label>
                  )}
                  <div className="flex items-end">
                    <PilotButton type="submit" variant="primary" size="md" className="h-9 w-full sm:w-auto">
                      Find estimate
                    </PilotButton>
                  </div>
                </form>

                {/* Results List */}
                <div className="divide-y divide-[#e6e6e6]">
                  {drafts.isFetching && (
                    <p role="status" className="px-5 py-4 text-xs text-[#59606a]">Loading estimates…</p>
                  )}
                  {drafts.isError && (
                    <div className="p-4">
                      <PilotAlert tone="danger" role="alert" icon={<AlertTriangleIcon size={15} />}>
                        Estimate history could not be loaded. Check the filters and try again.
                      </PilotAlert>
                    </div>
                  )}
                  {drafts.data?.length === 0 && (
                    <div className="p-5">
                      <PilotEmptyState
                        icon={<FileTextIcon size={16} />}
                        title="No matching estimates."
                        description="Adjust the date range, status filter or draft identifier and try again."
                      />
                    </div>
                  )}
                  {drafts.data && drafts.data.length > 0 && (
                    <div className="lb-scroll-region overflow-x-auto" tabIndex={0} role="region" aria-label="Draft estimates list">
                      <ul className="min-w-[540px] divide-y divide-[#e6e6e6]">
                        {drafts.data.map(record => (
                          <li key={record.id} className={opened?.estimateId === record.estimateId ? 'bg-[#ebfff0]/60' : 'hover:bg-[#fafafa]'}>
                            <button
                              type="button"
                              disabled={pending}
                              onClick={() => { if (canLeave()) load(record); }}
                              className="flex w-full cursor-pointer items-center justify-between gap-4 px-5 py-3 text-left disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              <div className="flex min-w-0 items-center gap-3">
                                <span className="lb-mono truncate text-xs font-medium text-black">
                                  Open {record.estimateId} · {record.state}
                                </span>
                              </div>
                              <div className="flex shrink-0 items-center gap-3">
                                <span className="lb-mono text-[11px] text-[#59606a]">
                                  Rev {record.revision} · {record.items.length} item{record.items.length === 1 ? '' : 's'}
                                </span>
                                <EstimateStateBadge state={record.state} />
                              </div>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                {/* History Pagination */}
                <div className="flex items-center justify-between border-t border-[#e6e6e6] bg-[#fafafa] px-5 py-2.5 rounded-b-[12px]">
                  <PilotButton variant="secondary" size="sm" disabled={historyPage === 0} onClick={() => setHistoryPage(historyPage - 1)}>
                    Previous estimates
                  </PilotButton>
                  <span className="lb-mono text-[11px] text-[#59606a]">Page {historyPage + 1}</span>
                  <PilotButton variant="secondary" size="sm" disabled={drafts.data?.length !== 25} onClick={() => setHistoryPage(historyPage + 1)}>
                    More estimates
                  </PilotButton>
                </div>
              </div>

              {/* Estimate Revision History */}
              {opened && (
                <div className="rounded-[12px] border border-[#e6e6e6] bg-white">
                  <div className="border-b border-[#e6e6e6] px-5 py-3.5">
                    <h4 className="text-sm font-semibold text-black">Estimate revision history</h4>
                  </div>
                  <ul className="divide-y divide-[#e6e6e6]">
                    {history.data?.map(record => (
                      <li key={record.id} className="px-5 py-3">
                        <details className="group">
                          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-medium text-[#1a1a1a] hover:text-black">
                            <span>Revision {record.revision} · {record.state}</span>
                            <EstimateStateBadge state={record.state} />
                          </summary>
                          <div className="mt-2.5 space-y-2 border-l-2 border-[#e6e6e6] pl-4 text-xs text-[#59606a]">
                            <time dateTime={record.recordedAt} className="lb-mono block">
                              {new Date(record.recordedAt).toLocaleString()}
                            </time>
                            {record.note && <p className="text-[#1a1a1a]">{record.note}</p>}
                            <ol className="space-y-1 text-[#1a1a1a]">
                              {record.items.map(value => (
                                <li key={value.configurationRevision} className="lb-mono">
                                  {value.code} · {value.name}
                                </li>
                              ))}
                            </ol>
                          </div>
                        </details>
                      </li>
                    ))}
                  </ul>
                  <div className="flex items-center justify-between border-t border-[#e6e6e6] bg-[#fafafa] px-5 py-2.5 rounded-b-[12px]">
                    <PilotButton variant="secondary" size="sm" disabled={revisionPage === 0} onClick={() => setRevisionPage(revisionPage - 1)}>
                      Previous revisions
                    </PilotButton>
                    <span className="lb-mono text-[11px] text-[#59606a]">Page {revisionPage + 1}</span>
                    <PilotButton variant="secondary" size="sm" disabled={history.data?.length !== 25} onClick={() => setRevisionPage(revisionPage + 1)}>
                      More revisions
                    </PilotButton>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
