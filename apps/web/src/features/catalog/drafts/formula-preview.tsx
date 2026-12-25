'use client';

import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';

interface FormulaParameter {
  code: string;
  unit: string;
  dependencies: string[];
}
interface Preview {
  inputs: FormulaParameter[];
  outputs: FormulaParameter[];
  values: Record<string, string>;
}

async function request(path: string, revision: string, values?: Record<string, string>): Promise<Preview> {
  const headers: Record<string, string> = { 'X-Context-Revision': revision };
  if (values) {
    const csrf = await fetch('/api/v1/auth/csrf', { cache: 'no-store', signal: AbortSignal.timeout(15000) });
    if (!csrf.ok) throw new Error('Could not verify your session.');
    headers['X-CSRF-TOKEN'] = (await csrf.json()).token;
    headers['Content-Type'] = 'application/json';
  }
  const result = await fetch(path, {
    method: values ? 'POST' : 'GET', headers, body: values ? JSON.stringify({ values }) : undefined,
    cache: 'no-store', signal: AbortSignal.timeout(20000),
  });
  if (!result.ok) {
    const problem = await result.json().catch(() => ({}));
    switch (problem.code) {
      case 'FORMULA_MISSING_INPUT': throw new Error('Enter every required synthetic input.');
      case 'FORMULA_UNEXPECTED_INPUT': throw new Error('Use only the required inputs for this saved revision.');
      case 'FORMULA_ZERO_DIVISOR': throw new Error('The expression divides by zero with these inputs.');
      case 'FORMULA_INEXACT_DIVISION': throw new Error('The result cannot be represented exactly with the supported decimal rules.');
      case 'FORMULA_PRECISION': throw new Error('Enter plain decimal values within the supported precision.');
      default: throw new Error('The formula preview is unavailable. Check your access and reload the saved draft.');
    }
  }
  return result.json();
}

export function FormulaPreview({ revision, testId, draftId }: { revision: string; testId: string; draftId: string }) {
  const path = `/api/v1/catalog/tests/${testId}/drafts/${draftId}/formula-preview`;
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const dependencies = useQuery({
    queryKey: ['formula-preview', revision, testId, draftId], enabled: open, retry: false, gcTime: 0,
    queryFn: () => request(path, revision),
  });
  const preview = useMutation({ mutationFn: () => request(path, revision, values) });
  return <section className="space-y-2">
    <button type="button" onClick={() => { setOpen(!open); preview.reset(); }}>
      {open ? 'Close formula preview' : 'Inspect formulas and preview'}
    </button>
    {open && <>
      <p>Use synthetic input only. The preview does not save a result or approve this draft.</p>
      {dependencies.isPending && <p>Loading formula dependencies…</p>}
      {(dependencies.error ?? preview.error) && <p role="alert">{(dependencies.error ?? preview.error)?.message}</p>}
      {dependencies.data && <form className="space-y-2" onSubmit={event => { event.preventDefault(); if (!preview.isPending) preview.mutate(); }}>
        <ul>{dependencies.data.outputs.map(output => <li key={output.code}>
          {output.code} · {output.unit} · {output.dependencies.length ? `Inputs ${output.dependencies.join(', ')}` : 'Constant expression'}
          {preview.data?.values[output.code] !== undefined && <output> · {preview.data.values[output.code]}</output>}
        </li>)}</ul>
        {dependencies.data.inputs.map(input => <label key={input.code} className="block">
          Synthetic value for {input.code} ({input.unit}){' '}
          <input required inputMode="decimal" maxLength={66} disabled={preview.isPending}
            value={values[input.code] ?? ''} onChange={event => {
              setValues({ ...values, [input.code]: event.target.value });
              preview.reset();
            }} />
        </label>)}
        <button disabled={preview.isPending}>Run synthetic preview</button>
      </form>}
    </>}
  </section>;
}
