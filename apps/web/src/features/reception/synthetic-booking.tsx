'use client';

import { useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { z } from 'zod';
import { AccessError } from '@/lib/api/session';

const financialTerms=z.object({
  currency:z.string(),total:z.string(),policy:z.uuid(),settingsRevision:z.uuid().nullish(),
  discount:z.object({kind:z.string(),amount:z.string()}).nullish(),
  lines:z.array(z.object({label:z.string(),total:z.string(),configuration:z.uuid(),priceRevision:z.uuid(),
    components:z.array(z.uuid()),discount:z.string(),tax:z.string()})),
});
const terms=z.object({
  digest:z.string(),
  financial:financialTerms,
  requirements:z.array(z.object({id:z.uuid(),test:z.uuid(),specimen:z.uuid(),container:z.uuid(),group:z.uuid().nullish(),
    quantity:z.string(),unit:z.string()})),
  estimate:z.object({number:z.string(),state:z.string(),changed:z.boolean(),original:financialTerms,
    rootNumber:z.string().nullish(),rootTerms:financialTerms.nullish()}).nullish(),
});
const receipt=z.object({visit:z.uuid(),order:z.uuid(),invoice:z.uuid()});
export type BookingInput={patient:string;doctor?:string;urgent:boolean;selection:{selections:string[]};
  estimate?:{id:string;revision:number}};

function Quotation({label, quote}:{label:string; quote:z.infer<typeof financialTerms>}) {
  return <section aria-label={label}>
    <h5>{label}</h5>
    <p>Total {quote.currency} {quote.total}</p>
    {quote.discount && <p>{quote.discount.kind} discount {quote.discount.amount}</p>}
    <ul>{quote.lines.map(line => <li key={line.configuration}>
      {line.label} · {quote.currency} {line.total} · Discount {line.discount} · Tax {line.tax}
      <details><summary>Configuration and pricing references</summary>
        <p>Selection {line.configuration}</p><p>Price {line.priceRevision}</p>
        <p>Component revisions {line.components.join(', ')}</p>
      </details>
    </li>)}</ul>
    <details><summary>Financial policy references</summary>
      <p>Policy {quote.policy}</p>
      {quote.settingsRevision && <p>Billing settings {quote.settingsRevision}</p>}
    </details>
  </section>;
}

export function SyntheticBooking({input,request,onConfirmed,onPending}:{
  input:BookingInput;
  request:(path:string,body:object,key:string)=>Promise<unknown>;
  onConfirmed:()=>void;
  onPending:(pending:boolean)=>void;
}) {
  const [review,setReview]=useState<z.infer<typeof terms>>();
  const [expiry,setExpiry]=useState(false);
  const [changes,setChanges]=useState(false);
  const [agreement,setAgreement]=useState(false);
  const retry=useRef<string>(undefined);
  const working=useRef(false);
  const booking=useMutation({
    mutationFn:async (confirm:boolean)=>{
      if (confirm && review) {
        return {receipt:receipt.parse(await request('synthetic/bookings',{
          booking:input,digest:review.digest,agreement,acceptedExpiry:expiry,acceptedChangedTerms:changes,
        },retry.current ??=crypto.randomUUID()))};
      }
      return {review:terms.parse(await request('synthetic/bookings/quote',input,crypto.randomUUID()))};
    },
    onSuccess:result=>{
      if (result.review) {
        setReview(result.review);
        setExpiry(false);
        setChanges(false);
        setAgreement(false);
        retry.current=undefined;
      } else if (result.receipt) onConfirmed();
    },
    onError:error=>{
      if (error instanceof AccessError && [401,403,409,423].includes(error.status)) {
        setReview(undefined);
        retry.current=undefined;
      }
    },
    onSettled:()=>{
      working.current=false;
      onPending(false);
    },
  });
  function submit(confirm:boolean) {
    if (working.current) return;
    working.current=true;
    onPending(true);
    booking.mutate(confirm);
  }
  if (booking.data?.receipt) return <section aria-label="Confirmed booking">
    <h4>Synthetic booking confirmed</h4>
    <p>Visit {booking.data.receipt.visit}</p>
    <p>Order {booking.data.receipt.order}</p>
    <p>Invoice {booking.data.receipt.invoice}</p>
  </section>;
  return <section aria-label="Confirm synthetic booking">
    <button disabled={booking.isPending} onClick={()=>submit(false)}>Review booking quotation</button>
    {booking.isError && <p role="alert">{booking.error instanceof AccessError && booking.error.status===409
      ? 'Booking changed. Review the quotation again.'
      : 'Booking request failed. Review the selection or retry the same request.'}</p>}
    {review && <>
      {review.estimate?.rootTerms && <Quotation
        label={`Original issued estimate ${review.estimate.rootNumber}`} quote={review.estimate.rootTerms}/>}
      {review.estimate && <Quotation label={review.estimate.rootTerms ? 'Issued replacement estimate' : 'Original issued estimate'}
        quote={review.estimate.original}/>}
      <Quotation label="Proposed booking" quote={review.financial}/>
      <details><summary>{review.requirements.length} specimen requirements</summary>
        <ul>{review.requirements.map(requirement => <li key={requirement.id}>
          {requirement.quantity} {requirement.unit} · Test {requirement.test} · Specimen {requirement.specimen}
          {' '}· Container {requirement.container}{requirement.group && ` · Shared group ${requirement.group}`}
        </li>)}</ul>
      </details>
      {review.estimate && <>
        <p>Estimate {review.estimate.number} · Original {review.estimate.original.currency} {review.estimate.original.total}</p>
        {review.estimate.changed && <label><input type="checkbox" checked={changes}
          onChange={event=>setChanges(event.target.checked)}/> Accept changed terms</label>}
        {review.estimate.state==='EXPIRED' && <label><input type="checkbox" checked={expiry}
          onChange={event=>setExpiry(event.target.checked)}/> Acknowledge estimate expiry</label>}
        <label><input type="checkbox" checked={agreement}
          onChange={event=>setAgreement(event.target.checked)}/> Record patient agreement</label>
      </>}
      <button disabled={booking.isPending || Boolean(review.estimate &&
        (!agreement || review.estimate.changed && !changes || review.estimate.state==='EXPIRED' && !expiry))}
        onClick={()=>submit(true)}>Confirm synthetic booking</button>
    </>}
  </section>;
}
