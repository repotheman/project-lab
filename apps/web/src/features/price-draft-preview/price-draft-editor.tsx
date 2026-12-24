'use client';

import { useFieldArray, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import type { PriceDraftListDto, PriceDraftRevisionDto } from './types';

const instant = z.iso.datetime().regex(/T\d\d:\d\d:\d\d(?:\.\d{1,6})?Z$/, 'Use UTC with seconds and up to six fractional digits.');

function orderKey(utc: string) {
  const [whole, fraction = ''] = utc.slice(0, -1).split('.');
  return whole + fraction.padEnd(6, '0');
}

const amount = z.string().regex(/^(0|[1-9]\d*)(\.\d+)?$/, 'Enter a nonnegative plain decimal.');
export const priceForm = z.object({
  currency: z.string().trim().min(1, 'Enter the proposed currency.'),
  effectiveFrom: instant,
  effectiveUntil: z.union([instant, z.literal('')]),
  reason: z.string().trim().min(1, 'Give a revision reason.').max(500),
  entries: z.array(z.object({
    definitionRevision: z.uuid(),
    amount,
  })),
  packages: z.array(z.object({ packageRevision: z.uuid(), amount })).optional(),
}).superRefine((value, context) => {
  if (!value.entries.length && !value.packages?.length)
    context.addIssue({ code: 'custom', path: ['entries'], message: 'Include a test or package revision.' });
  const packages = new Set<string>();
  value.packages?.forEach(({ packageRevision }, index) => {
    const id = packageRevision.toLowerCase();
    if (packages.has(id)) context.addIssue({ code: 'custom', path: ['packages', index, 'packageRevision'],
      message: 'This package revision is already included.' });
    packages.add(id);
  });
  if (value.effectiveUntil && orderKey(value.effectiveUntil) <= orderKey(value.effectiveFrom)) {
    context.addIssue({ code: 'custom', path: ['effectiveUntil'], message: 'End must follow start.' });
  }
  const seen = new Set<string>();
  value.entries.forEach(({ definitionRevision }, index) => {
    const key = definitionRevision.toLowerCase();
    if (seen.has(key)) context.addIssue({ code: 'custom', path: ['entries', index, 'definitionRevision'],
      message: 'This test revision is already included.' });
    seen.add(key);
  });
});

type Props = {
  source: PriceDraftRevisionDto;
  definitions: Readonly<Record<string, string>>;
  packageRevisions?: Readonly<Record<string, string>>;
  onPreview: (draft: { expectedRevision: number; reason: string; proposal: PriceDraftListDto }) => void;
};

// Remount when changing the scoped source so unsaved values cannot cross lists.
export function PriceDraftEditor(props: Props) {
  return <RevisionForm key={props.source.id} {...props} />;
}

function RevisionForm({ source, definitions, packageRevisions, onPreview }: Props) {
  const scope = source.proposal.scope;
  const { register, control, handleSubmit, formState: { errors }, setError } = useForm<z.infer<typeof priceForm>>({
    resolver: zodResolver(priceForm),
    defaultValues: { ...source.proposal, effectiveUntil: source.proposal.effectiveUntil ?? '',
      entries: source.proposal.entries.map(entry => ({ ...entry })),
      packages: source.proposal.packages?.map(entry => ({ ...entry })) ?? [], reason: '' },
  });
  const { fields, append, remove } = useFieldArray({ control, name: 'entries' });
  const packages = useFieldArray({ control, name: 'packages' });
  const single = fields.length + packages.fields.length === 1;
  if ((packages.fields.length && (!scope || !packageRevisions)) ||
      (scope && (Boolean(source.branchId) !== Boolean(scope.parentRevision) ||
        (source.branchId && scope.eligibleBranches.length)))) {
    return <p role="alert">This proposal requires a matching category, parent and package archive.</p>;
  }
  return (
    <form className="grid gap-4 text-sm" onSubmit={handleSubmit(({ reason, effectiveUntil, ...values }) => {
      const missing = values.entries.findIndex(entry => !Object.hasOwn(definitions, entry.definitionRevision));
      if (missing !== -1) {
        setError(`entries.${missing}.definitionRevision`, { message: 'Select an available revision.' });
        return;
      }
      const invalid = values.packages?.findIndex(entry =>
        !packageRevisions || !Object.hasOwn(packageRevisions, entry.packageRevision)) ?? -1;
      if (invalid !== -1) {
        setError(`packages.${invalid}.packageRevision`, { message: 'Select an available package revision.' });
        return;
      }
      onPreview({ expectedRevision: source.revision, reason, proposal: { ...values, scope, effectiveUntil: effectiveUntil || null } });
    })}>
      <h3 className="font-semibold">Synthetic price proposal · {source.branchId ? 'Branch ' + source.branchId : 'Organization'} · Revision {source.revision}</h3>
      <p>Preview only. No price will be saved or activated. Use UTC times such as YYYY-MM-DDTHH:mm:ssZ.</p>
      <div className="grid gap-3 md:grid-cols-3">
        {([['currency', 'Currency'], ['effectiveFrom', 'Start (UTC)'], ['effectiveUntil', 'End (UTC, optional)']] as const)
          .map(([field, label]) => <label key={field} className="grid gap-1">{label}
            <input className="rounded border p-2" defaultValue={source.proposal[field] ?? ''} {...register(field)} />
            {errors[field] && <span role="alert">{errors[field]?.message}</span>}
          </label>)}
      </div>
      {fields.map((field, i) => (
        <div key={field.id} className="flex items-end gap-3">
          <label className="grid flex-1 gap-1">Test revision
            <select className="rounded border p-2" defaultValue={field.definitionRevision} {...register(`entries.${i}.definitionRevision`)}>
              <option value="">Select revision</option>
              {Object.entries(definitions).map(([id, label]) => <option key={id} value={id}>{label} · {id}</option>)}
            </select>
            {errors.entries?.[i]?.definitionRevision && <span role="alert">{errors.entries[i]?.definitionRevision?.message}</span>}
          </label>
          <label className="grid gap-1">Proposed amount
            <input className="rounded border p-2" inputMode="decimal" defaultValue={field.amount} {...register(`entries.${i}.amount`)} />
            {errors.entries?.[i]?.amount && <span role="alert">{errors.entries[i]?.amount?.message}</span>}
          </label>
          <button type="button" disabled={single} onClick={() => remove(i)}>Remove</button>
        </div>
      ))}
      <button type="button" onClick={() => append({ definitionRevision: '', amount: '' })}>Add test revision</button>
      {scope && <p>{scope.category} · {scope.categoryId} · {scope.parentRevision
        ? 'Parent ' + scope.parentRevision : 'Eligible branches ' + (scope.eligibleBranches.join(', ') || 'None')}</p>}
      {scope && packageRevisions && <>
        {packages.fields.map((field, i) => <div key={field.id} className="flex items-end gap-3">
          <label className="grid flex-1 gap-1">Package revision
            <select className="rounded border p-2" defaultValue={field.packageRevision} {...register(`packages.${i}.packageRevision`)}>
              <option value="">Select package</option>
              {Object.entries(packageRevisions).map(([id,label])=><option key={id} value={id}>{label} · {id}</option>)}
            </select>
            {errors.packages?.[i]?.packageRevision && <span role="alert">{errors.packages[i]?.packageRevision?.message}</span>}
          </label>
          <label className="grid gap-1">Package amount
            <input className="rounded border p-2" defaultValue={field.amount} inputMode="decimal" {...register(`packages.${i}.amount`)} />
            {errors.packages?.[i]?.amount && <span role="alert">{errors.packages[i]?.amount?.message}</span>}
          </label>
          <button type="button" disabled={single} onClick={()=>packages.remove(i)}>Remove package</button>
        </div>)}
        <button type="button" onClick={()=>packages.append({packageRevision:'',amount:''})}>Add package revision</button>
      </>}
      <label className="grid gap-1">Revision reason
        <input className="rounded border p-2" {...register('reason')} />
        {errors.reason && <span role="alert">{errors.reason.message}</span>}
      </label>
      <button className="rounded border p-2" type="submit">Preview changes</button>
    </form>
  );
}
