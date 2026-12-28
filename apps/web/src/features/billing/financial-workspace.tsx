'use client';

import { useRef, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { AccessReauthPrompt } from '../organization/access-reauth';
import { CommercialApiError, getJson, mutateJson } from '../price-draft-preview/api';
import { option } from '../reception/reception-selection';
import type { Session } from '@/lib/api/session';

const root='billing/synthetic/';
const money=z.string().regex(/^-?\d+(\.\d+)?$/);
const uuid=z.uuid();
const documentSchema=z.object({id:uuid,number:z.string(),currency:z.string(),amount:money});
const invoiceSchema=z.object({document:documentSchema,version:z.number().int(),cancelled:z.boolean(),
  balance:z.object({original:money,adjustment:money,billed:money,paid:money,refunded:money,net:money,due:money,state:z.string()})});
const eventSchema=z.object({id:uuid,kind:z.string(),amount:money,method:z.string().nullish()});
const quoteSchema=z.object({currency:z.string(),total:money,digest:z.string(),
  lines:z.array(z.object({configuration:uuid,label:z.string(),total:money}))});
const draftSchema=z.object({estimateId:uuid,revision:z.number().int()});
const issuedSchema=z.object({document:documentSchema,state:z.string(),expiresAt:z.string()});
const summarySchema=z.array(z.object({currency:z.string(),originalBilled:money,discounts:money,adjustments:money,
  collected:money,refunded:money,net:money,opening:money,outstanding:money,cancellations:z.number(),
  netByMethod:z.record(z.string(),money),balanceScope:z.enum(['BRANCH','BRANCH_UNFILTERED'])}));
type Quote=z.infer<typeof quoteSchema>;
type Tender={tenderId:string; method:string; amount:string; reference:string};
const newTender=():Tender=>({tenderId:crypto.randomUUID(),method:'',amount:'',reference:''});

export function FinancialWorkspace({revision,permissions,close,onSessionUpdate}:{
  revision:string; permissions:string[]; close:()=>void; onSessionUpdate:(session:Session)=>void;
}) {
  const has=(code:string)=>permissions.includes(code);
  const cache=useQueryClient();
  const [invoice,setInvoice]=useState('');
  const [number,setNumber]=useState('');
  const [page,setPage]=useState(0);
  const [eventsPage,setEventsPage]=useState(0);
  const [estimate,setEstimate]=useState('');
  const [order,setOrder]=useState('');
  const [selections,setSelections]=useState<string[]>([]);
  const [review,setReview]=useState<{target:string; estimate:boolean; revision?:number; quotation:Quote}>();
  const [tenders,setTenders]=useState<Tender[]>([]);
  const [mode,setMode]=useState<'refund'|'adjustments'|'cancel'>('refund');
  const [refundPayment,setRefundPayment]=useState('');
  const [fresh,setFresh]=useState(false);
  const [report,setReport]=useState('');
  const [pending,setPending]=useState(false);
  const [notice,setNotice]=useState('');
  const [error,setError]=useState('');
  const inFlight=useRef(false);
  const retry=useRef<{fingerprint:string; key:string} | undefined>(undefined);
  const base=['synthetic-finance',revision];
  const list=useQuery({queryKey:[...base,'invoices',number,page],enabled:has('invoice.read'),retry:false,
    queryFn:async({signal})=>z.array(documentSchema).parse(await getJson(root+'invoices?'+new URLSearchParams({number,page:String(page)}),revision,signal))});
  const detail=useQuery({queryKey:[...base,'invoice',invoice],enabled:!!invoice&&has('invoice.read'),retry:false,
    queryFn:async({signal})=>invoiceSchema.parse(await getJson(root+'invoices/'+invoice,revision,signal))});
  const history=useQuery({queryKey:[...base,'events',invoice,eventsPage],enabled:!!invoice&&has('invoice.read'),retry:false,
    queryFn:async({signal})=>z.array(eventSchema).parse(await getJson(root+'invoices/'+invoice+'/events?page='+eventsPage,revision,signal))});
  const drafts=useQuery({queryKey:[...base,'drafts'],enabled:has('estimate.read'),retry:false,
    queryFn:async({signal})=>z.array(draftSchema).parse(await getJson('reception/estimates',revision,signal))});
  const orders=useQuery({queryKey:[...base,'orders'],enabled:has('invoice.create'),retry:false,
    queryFn:async({signal})=>z.array(z.object({id:uuid,label:z.string()})).parse(await getJson(root+'orders',revision,signal))});
  const options=useQuery({queryKey:[...base,'catalog'],enabled:has('invoice.create'),retry:false,
    queryFn:async({signal})=>z.array(option).parse(await getJson('reception/catalog',revision,signal))});
  const methods=useQuery({queryKey:[...base,'methods'],enabled:has('payment.collect'),retry:false,
    queryFn:async({signal})=>z.array(z.string()).parse(await getJson(root+'methods',revision,signal))});
  const collections=useQuery({queryKey:[...base,'collections',report],enabled:!!report&&has('collections.read'),retry:false,
    queryFn:async({signal})=>summarySchema.parse(await getJson(root+'collections?'+report,revision,signal))});

  async function run(action:()=>Promise<void>) {
    if(inFlight.current) return;
    inFlight.current=true; setPending(true); setError(''); setNotice('');
    try { await action(); }
    catch (failure) {
      if(failure instanceof CommercialApiError)
        setError(failure.code==='FINANCE_QUOTE_CHANGED' ? 'The quote changed. Review a new quote before confirming.'
          : failure.code==='FRESH_MFA_REQUIRED' ? 'Verify MFA before retrying this correction.'
          : `The request failed (${failure.status} ${failure.code}). Review your input or retry the same request.`);
      else setError('The request could not be completed. Retry the same request if the outcome is uncertain.');
    } finally { inFlight.current=false; setPending(false); }
  }

  async function post(path:string,body:object) {
    const fingerprint=path+' '+JSON.stringify(body);
    if(retry.current?.fingerprint!==fingerprint) retry.current={fingerprint,key:crypto.randomUUID()};
    const result=await mutateJson('POST',root+path,revision,body,retry.current.key);
    retry.current=undefined;
    return result;
  }

  async function download(id:string,isEstimate=false) {
    await run(async()=>{
      const response=await fetch('/api/v1/'+root+'files/'+id+(isEstimate?'?estimate=true':''),
        {cache:'no-store',redirect:'error',headers:{'X-Context-Revision':revision}});
      if(!response.ok) throw new CommercialApiError(response.status,'DOCUMENT_UNAVAILABLE');
      const url=URL.createObjectURL(await response.blob());
      const link=document.createElement('a');
      link.href=url; link.download=response.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1] ?? 'financial-document.pdf';
      link.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);
    });
  }

  async function reviewQuote(isEstimate:boolean) {
    await run(async()=>{
      setReview(undefined);
      const target=isEstimate ? uuid.parse(estimate) : uuid.parse(order);
      const draft=isEstimate ? z.array(draftSchema).parse(
        await getJson('reception/estimates?id='+target,revision)).find(candidate=>candidate.estimateId===target)
        : undefined;
      if (isEstimate && !draft) {
        setError('This estimate draft is unavailable. Reopen it in Reception and review the latest revision.');
        return;
      }
      const body=isEstimate ? {} : {selections};
      const path=isEstimate ? 'estimates/'+target+'/quote' : 'quote';
      const quotation=quoteSchema.parse(await mutateJson('POST',root+path,revision,body));
      setReview({target,estimate:isEstimate,revision:draft?.revision,quotation});
    });
  }

  async function issue() {
    if(!review) return;
    await run(async()=>{
      if(review.estimate) {
        const issued=issuedSchema.parse(await post('estimates/'+review.target+'/issue',{
          expectedRevision:review.revision,digest:review.quotation.digest,
        }));
        setNotice('Issued '+issued.document.number);
      } else {
        const issued=invoiceSchema.parse(await post('invoices',{syntheticOrder:review.target,digest:review.quotation.digest,
          selection:{selections:review.quotation.lines.map(line=>line.configuration)}}));
        setInvoice(issued.document.id);
        setRefundPayment('');
        setNotice('Issued '+issued.document.number);
      }
      setReview(undefined);
      await cache.invalidateQueries({queryKey:base});
    });
  }

  async function settle(event:FormEvent) {
    event.preventDefault();
    if(!detail.data || !tenders.length) return;
    await run(async()=>{
      await post('invoices/'+invoice+'/payments',{expectedVersion:detail.data!.version,tenders:tenders.map(tender=>({
        ...tender,amount:money.parse(tender.amount),reference:tender.reference.trim() || null,
      }))});
      setTenders([]); setNotice('Payment recorded');
      await cache.invalidateQueries({queryKey:base});
    });
  }

  async function correct(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(!detail.data) return;
    const data=new FormData(event.currentTarget);
    if(!window.confirm('Confirm this financial correction?')) return;
    await run(async()=>{
      const body={expectedVersion:detail.data!.version,reason:String(data.get('reason')).trim(),approval:uuid.parse(data.get('approval'))};
      const path='invoices/'+invoice+'/';
      if(mode==='refund') await post(path+'payments/'+uuid.parse(data.get('payment'))+'/refunds',{...body,amount:money.parse(data.get('amount'))});
      else if(mode==='adjustments') await post(path+mode,{...body,amount:money.parse(data.get('amount')),
        line:z.coerce.number().int().min(1).max(50).parse(data.get('line'))});
      else await post(path+mode,body);
      setNotice('Correction recorded');
      await cache.invalidateQueries({queryKey:base});
    });
  }

  const details=detail.data;
  const correctionModes=[
    {value:'refund',label:'Refund',code:'refund.approve'},
    {value:'adjustments',label:'Adjustment',code:'invoice.correct'},
    {value:'cancel',label:'Cancellation',code:'invoice.cancel'},
  ] as const;
  return <section className="space-y-4">
    <button onClick={close}>Back to workspace</button>
    <h2>Synthetic Billing</h2>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <fieldset disabled={pending} className="space-y-4">
      {has('estimate.read') && <section>
        <h3>Estimates</h3>
        <label>Saved estimate <select value={estimate} onChange={event=>{setEstimate(event.target.value);setReview(undefined);}}>
          <option value="">Choose estimate</option>
          {drafts.data?.map(draft=><option key={draft.estimateId} value={draft.estimateId}>{draft.estimateId}</option>)}
        </select></label>
        {has('estimate.create') && <button disabled={!estimate} onClick={()=>void reviewQuote(true)}>Review estimate quote</button>}
        <button disabled={!estimate} onClick={()=>void run(async()=>{
          const issued=issuedSchema.parse(await getJson(root+'estimates/'+estimate,revision));
          setNotice(issued.state+' '+issued.document.number);
          const response=await fetch('/api/v1/'+root+'files/'+issued.document.id+'?estimate=true',{
            headers:{'X-Context-Revision':revision},cache:'no-store'});
          if(!response.ok) throw new CommercialApiError(response.status,'DOCUMENT_UNAVAILABLE');
          const url=URL.createObjectURL(await response.blob());
          const link=document.createElement('a');
          link.href=url; link.download=issued.document.number+'.pdf'; link.click();
          setTimeout(()=>URL.revokeObjectURL(url),1000);
        })}>Download estimate PDF</button>
      </section>}
      {has('invoice.create') && <section>
        <h3>Issue a synthetic invoice</h3>
        <label>Synthetic order <select value={order} onChange={event=>{setOrder(event.target.value);setReview(undefined);}}>
          <option value="">Choose order</option>
          {orders.data?.map(item=><option key={item.id} value={item.id}>{item.label}</option>)}
        </select></label>
        <div>{options.data?.map(item=><label key={item.configurationRevision}><input type="checkbox"
          checked={selections.includes(item.configurationRevision)} onChange={event=>{
            setSelections(previous=>event.target.checked?[...previous,item.configurationRevision]:previous.filter(id=>id!==item.configurationRevision));
            setReview(undefined);
          }}/>{item.name}</label>)}</div>
        <button disabled={!order || !selections.length} onClick={()=>void reviewQuote(false)}>Review invoice quote</button>
      </section>}
      {review && <section aria-label="Quotation review">
        <ul>{review.quotation.lines.map(line=><li key={line.configuration}>{line.label} {line.total}</li>)}</ul>
        <p>Total {review.quotation.currency} {review.quotation.total}</p>
        <button onClick={()=>void issue()}>Confirm {review.estimate?'estimate':'invoice'} issuance</button>
      </section>}
      {has('invoice.read') && <section>
        <h3>Invoices</h3>
        <form onSubmit={event=>{event.preventDefault();setPage(0);setNumber(String(new FormData(event.currentTarget).get('number')).trim());}}>
          <label>Invoice number <input name="number" /></label><button>Search invoices</button>
        </form>
        {list.isPending ? <p>Loading invoices…</p> : list.isError ? <p role="alert">Unable to load invoices.</p> :
          <ul>{list.data?.map(item=><li key={item.id}><button onClick={()=>{setInvoice(item.id);setEventsPage(0);setTenders([]);setRefundPayment('');}}>
            Open {item.number}</button> {item.currency} {item.amount}</li>)}</ul>}
        <button disabled={page===0} onClick={()=>setPage(value=>value-1)}>Previous invoices</button>
        <button disabled={(list.data?.length ?? 0)<25} onClick={()=>setPage(value=>value+1)}>Next invoices</button>
      </section>}
      {details && <section>
        <h3>Invoice {details.document.number}</h3>
        <p>{details.cancelled?'Cancelled':details.balance.state}. Outstanding {details.document.currency} {details.balance.due}</p>
        <p>Original {details.balance.original} · Adjustments {details.balance.adjustment} · Paid {details.balance.paid} · Refunded {details.balance.refunded}</p>
        <button onClick={()=>void download(details.document.id)}>Download invoice PDF</button>
        <ul>{history.data?.map(entry=><li key={entry.id}>{entry.kind} {entry.amount} {entry.method}
          <button onClick={()=>void download(entry.id)}>Download {entry.kind.toLowerCase()} PDF</button></li>)}</ul>
        <button disabled={!eventsPage} onClick={()=>setEventsPage(value=>value-1)}>Previous transactions</button>
        <button disabled={(history.data?.length ?? 0)<50} onClick={()=>setEventsPage(value=>value+1)}>Next transactions</button>
        {!details.cancelled && has('payment.collect') && <form onSubmit={event=>void settle(event)}>
          <h4>Record payment</h4>
          {tenders.map((tender,index)=><div key={tender.tenderId}>
            <label>Method {index+1} <select required value={tender.method} onChange={event=>{
              const method=event.target.value;setTenders(previous=>previous.map(item=>item.tenderId===tender.tenderId?{...item,method}:item));
            }}><option value="">Choose method</option>{methods.data?.map(method=><option key={method}>{method}</option>)}</select></label>
            <label>Amount {index+1} <input required inputMode="decimal" value={tender.amount} onChange={event=>{
              const amount=event.target.value;setTenders(previous=>previous.map(item=>item.tenderId===tender.tenderId?{...item,amount}:item));
            }}/></label>
            <label>Reference {index+1} <input value={tender.reference} onChange={event=>{
              const reference=event.target.value;setTenders(previous=>previous.map(item=>item.tenderId===tender.tenderId?{...item,reference}:item));
            }}/></label>
            <button type="button" onClick={()=>setTenders(previous=>previous.filter(item=>item.tenderId!==tender.tenderId))}>Remove tender {index+1}</button>
          </div>)}
          <button type="button" disabled={tenders.length>=20} onClick={()=>setTenders(previous=>[...previous,newTender()])}>Add tender</button>
          <button disabled={!tenders.length}>Record payment</button>
        </form>}
        {!details.cancelled && correctionModes.some(item=>has(item.code)) && <section>
          <h4>Financial corrections</h4>
          <button onClick={()=>setFresh(value=>!value)}>Re-verify MFA</button>
          {fresh && <AccessReauthPrompt revision={revision} onVerified={session=>{onSessionUpdate(session);setFresh(false);}}/>}
          <form onSubmit={event=>void correct(event)}>
            <label>Correction type <select value={mode} onChange={event=>setMode(event.target.value as typeof mode)}>
              {correctionModes.filter(item=>has(item.code)).map(item=><option value={item.value} key={item.value}>{item.label}</option>)}
            </select></label>
            {mode==='refund' && <label>Original payment <select required name="payment"
              value={refundPayment} onChange={event=>setRefundPayment(event.target.value)}>
              <option value="">Choose payment</option>
              {history.data?.filter(entry=>entry.kind==='RECEIPT').map(entry=><option value={entry.id} key={entry.id}>
                {entry.method} {entry.amount}</option>)}
            </select></label>}
            {mode==='adjustments' && <label>Invoice line <input required name="line" type="number" min="1" max="50"/></label>}
            {mode!=='cancel' && <label>Correction amount <input required name="amount" inputMode="decimal"/></label>}
            <label>Reason <input required name="reason" maxLength={500}/></label>
            <label>Approval reference <input required name="approval"/></label>
            <button>Record correction</button>
          </form>
        </section>}
      </section>}
      {has('collections.read') && <section>
        <h3>Daily collections</h3>
        <form onSubmit={event=>{event.preventDefault();const data=new FormData(event.currentTarget);
          const params=new URLSearchParams();for(const [key,value] of data) if(value) params.set(key,String(value));setReport(params.toString());}}>
          <label>Business date from <input required name="from" type="date"/></label>
          <label>Business date through <input required name="through" type="date"/></label>
          <label>Employee ID <input name="employee"/></label><label>Tender method <input name="method"/></label>
          <label>Currency <input name="currency" maxLength={3}/></label><button>Run collections report</button>
        </form>
        {collections.isFetching && <p>Loading collections…</p>}
        {collections.isError && <p role="alert">Unable to load collections.</p>}
        {collections.data?.map(row=><div key={row.currency}>
          <p>{row.currency} · Billed {row.originalBilled} · Discounts {row.discounts} · Adjustments {row.adjustments}</p>
          <p>Collected {row.collected} · Refunded {row.refunded} · Net {row.net} · Outstanding {row.outstanding}</p>
          <p>Opening {row.opening} · Cancellations {row.cancellations}</p>
          {row.balanceScope==='BRANCH_UNFILTERED' && <p>Opening and outstanding cover the entire branch.</p>}
          <ul>{Object.entries(row.netByMethod).map(([method,value])=><li key={method}>{method} {value}</li>)}</ul>
        </div>)}
      </section>}
    </fieldset>
  </section>;
}
