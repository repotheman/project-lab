'use client';

import { useState, type ComponentProps } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { SyntheticOrderCancellation } from './synthetic-order-cancellation';

const order=z.object({id:z.uuid(),visit:z.uuid(),patient:z.uuid(),urgent:z.boolean(),createdAt:z.string(),
  cancelled:z.boolean(),cancelledItem:z.uuid().nullish()});
const details=z.object({order,items:z.array(z.object({id:z.uuid(),name:z.string(),group:z.uuid().nullish()})),invoice:z.uuid().nullish()});
const readiness=z.object({ready:z.boolean(),specimens:z.array(z.object({requirement:z.uuid().nullish(),
  specimen:z.uuid().nullish(),state:z.string().nullish(),blocked:z.boolean()}))});

async function read(revision:string,path:string,signal:AbortSignal) {
  const response=await fetch('/api/v1/reception/synthetic/'+path,{
    signal,cache:'no-store',headers:{'X-Context-Revision':revision},
  });
  if (!response.ok) throw new Error('This information is unavailable in the selected branch.');
  return response.json() as Promise<unknown>;
}

export function SyntheticOrders({revision,permissions,close,onSessionUpdate}:{
  revision:string;permissions:string[];close:()=>void;
  onSessionUpdate:ComponentProps<typeof SyntheticOrderCancellation>['onSessionUpdate'];
}) {
  const [selected,setSelected]=useState<string>();
  const [item,setItem]=useState<string>();
  const [urgent,setUrgent]=useState(false);
  const [page,setPage]=useState(0);
  const [patient,setPatient]=useState('');
  const [visitPatient,setVisitPatient]=useState('');
  const canLeave=()=>window.dispatchEvent(new Event('staff-exit',{cancelable:true}));
  const list=useQuery({queryKey:['synthetic-orders',revision,page,urgent,visitPatient],retry:false,
    queryFn:async({signal})=>z.array(order).parse(await read(revision,visitPatient
      ? 'patients/'+visitPatient+'/visits?page='+page : 'orders?page='+page+(urgent?'&urgent=true':''),signal))});
  const current=useQuery({queryKey:['synthetic-order',revision,selected],enabled:!!selected,retry:false,
    placeholderData:keepPreviousData,
    queryFn:async({signal})=>details.parse(await read(revision,'orders/'+selected,signal))});
  const assessment=useQuery({queryKey:['synthetic-readiness',revision,selected,item],enabled:!!item && !!selected,
    retry:false,queryFn:async({signal})=>readiness.parse(await read(revision,'orders/'+selected+'/items/'+item+'/readiness',signal))});
  return <section className="space-y-4">
    <button onClick={()=>{if (canLeave()) close();}}>Back to workspace</button>
    <h2>Synthetic orders</h2>
    {permissions.includes('visit.read') && permissions.includes('patient.read') &&
      <form onSubmit={event=>{
        event.preventDefault();
        if (!canLeave()) return;
        setVisitPatient(patient.trim());setPage(0);setSelected(undefined);setItem(undefined);
      }}>
        <label>Patient identifier <input value={patient}
          pattern="[A-Fa-f0-9-]{36}" onChange={event=>setPatient(event.target.value)}/></label>
        <button>Find patient visits</button>
      </form>}
    <label><input type="checkbox" disabled={!!visitPatient} checked={urgent} onChange={event=>{
      setUrgent(event.target.checked);setPage(0);
    }}/> Urgent only</label>
    {list.isPending && <p role="status">Loading orders…</p>}
    {list.isError && <p role="alert">{list.error.message}</p>}
    {list.data?.length===0 && <p>No synthetic orders found.</p>}
    <ul>{list.data?.map(entry=><li key={entry.id}>
      <button onClick={()=>{if (entry.id!==selected && canLeave()) {setSelected(entry.id);setItem(undefined);}}}>
        Open order {entry.id}
      </button>
      {entry.urgent?' Urgent':''}{entry.cancelled?' Cancelled':''}
    </li>)}</ul>
    <button disabled={page===0} onClick={()=>setPage(value=>value-1)}>Previous orders</button>
    <button disabled={list.data?.length!==25} onClick={()=>setPage(value=>value+1)}>Next orders</button>
    {current.isError && <p role="alert">{current.error.message}</p>}
    {current.data && current.data.order.id===selected && <section aria-label="Order details">
      <h3>Order {current.data.order.id}</h3>
      <p>Visit {current.data.order.visit}</p><p>Patient {current.data.order.patient}</p>
      {current.data.invoice && <p>Invoice {current.data.invoice}</p>}
      <ul>{current.data.items.map(entry=><li key={entry.id}>{entry.name}{current.data.order.cancelledItem===entry.id?' · Cancelled':''}{' '}
        {permissions.includes('sample.read') && <button onClick={()=>setItem(entry.id)}>Check specimen readiness</button>}
      </li>)}</ul>
      {current.data.invoice && permissions.includes('invoice.read') &&
        <SyntheticOrderCancellation key={current.data.order.id} revision={revision} order={current.data.order.id}
          invoice={current.data.invoice} items={current.data.items}
          recorded={current.data.order.cancelled || !!current.data.order.cancelledItem}
          permissions={permissions} onSessionUpdate={onSessionUpdate}/>}
      {assessment.isPending && item && <p role="status">Checking specimen evidence…</p>}
      {assessment.isError && <p role="alert">{assessment.error.message}</p>}
      {assessment.data && <section aria-label="Specimen readiness">
        <p>{assessment.data.ready?'Synthetic specimen requirements met':'Synthetic specimen requirements pending'}</p>
        <ul>{assessment.data.specimens.map((entry,index)=><li key={entry.requirement ?? index}>
          {entry.specimen ?? 'Missing specimen'} · {entry.state ?? 'Missing evidence'}</li>)}</ul>
      </section>}
    </section>}
  </section>;
}
