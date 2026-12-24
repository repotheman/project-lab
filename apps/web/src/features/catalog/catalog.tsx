'use client';

import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { ClinicalDraftEditor } from './drafts';
import { fetchDraftHistory } from './drafts/api';

const CODE_REGEX = /^[A-Z0-9_-]{1,24}$/;

const departmentCreateSchema = z.object({
  code: z.string().trim().transform(v => v.toUpperCase()).refine(v => CODE_REGEX.test(v), {
    message: 'Code must be 1-24 uppercase letters, digits, hyphens or underscores.',
  }),
  name: z.string().trim().min(1, 'Name is required.').max(120, 'Name must be 120 characters or fewer.'),
});

const departmentEditSchema = z.object({
  name: z.string().trim().min(1, 'Name is required.').max(120, 'Name must be 120 characters or fewer.'),
  active: z.boolean(),
});

const testCreateSchema = z.object({
  code: z.string().trim().transform(v => v.toUpperCase()).refine(v => CODE_REGEX.test(v), {
    message: 'Code must be 1-24 uppercase letters, digits, hyphens or underscores.',
  }),
  name: z.string().trim().min(1, 'Name is required.').max(160, 'Name must be 160 characters or fewer.'),
  departmentId: z.string().uuid('Select an active department.'),
});

const testEditSchema = z.object({
  name: z.string().trim().min(1, 'Name is required.').max(160, 'Name must be 160 characters or fewer.'),
  departmentId: z.string().uuid('Select an active department.'),
});

type Department = {
  id: string; code: string; name: string; active: boolean; version: number; createdAt: string;
};
type TestItem = {
  id: string; code: string; name: string; departmentId: string; active: boolean; version: number; createdAt: string;
};
type Page<T> = { items: T[]; page: number; size: number; total: number };

type Options = {
  initialTab?: 'departments' | 'tests';
  revision: string;
  permissions: string[];
  organizationPermissions: string[];
  close: () => void;
};

class CatalogError extends Error {
  constructor(readonly status: number, readonly code?: string) {
    super('Catalog request failed');
  }
}

async function api<T>(revision: string, path: string, body?: unknown, key?: string, method = body ? 'POST' : 'GET'): Promise<T> {
  const headers = new Headers({ 'X-Context-Revision': revision });
  const options: RequestInit = { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(20000) };
  if (body !== undefined) {
    const csrf = await fetch('/api/v1/auth/csrf', options);
    if (!csrf.ok) throw new CatalogError(csrf.status);
    const tokenData = await csrf.json() as { token: string };
    headers.set('X-CSRF-TOKEN', tokenData.token);
    headers.set('Content-Type', 'application/json');
    if (key) headers.set('Idempotency-Key', key);
  }
  const response = await fetch('/api/v1/' + path, {
    ...options, method, headers, body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => ({})) as { code?: string };
  if (!response.ok) throw new CatalogError(response.status, data.code);
  return data as T;
}

function errorMessage(error: unknown) {
  if (!(error instanceof CatalogError)) return 'Connection interrupted. Retry unchanged to check the outcome.';
  if (error.code === 'DEPARTMENT_HAS_ACTIVE_TESTS') return 'Cannot deactivate a department that still has active tests.';
  if (error.code === 'CLINICAL_APPROVAL_REQUIRED') return 'Tests cannot be activated until approved clinical publication requirements are complete.';
  if (error.status === 409) return 'Duplicate code or record changed in another session. Reload and review before saving.';
  if (error.status === 422) return 'Check code format (A-Z, 0-9, _ or -), name length and active department selection.';
  if (error.status === 403 || error.status === 401) return 'Access denied. Organization catalog management permission is required for edits.';
  return 'Request failed. Check your details and try again.';
}

export function Catalog({ revision, permissions, organizationPermissions, close, initialTab = 'departments' }: Options) {
  const client = useQueryClient();
  const canRead = permissions.includes('catalog.read') || organizationPermissions.includes('catalog.read');
  // Branch-scoped catalog.manage NEVER authorizes org-wide mutations (ADR-31).
  const canManage = organizationPermissions.includes('catalog.manage');
  // Private clinical drafts require BOTH explicit org-scoped grants; branch grants never qualify.
  const canEditDrafts =
    organizationPermissions.includes('catalog.read') &&
    organizationPermissions.includes('catalog.manage');

  const [tab, setTab] = useState<'departments' | 'tests'>(initialTab);
  const [notice, setNotice] = useState('');
  const [errorText, setErrorText] = useState('');

  const [deptQuery, setDeptQuery] = useState('');
  const [deptActive, setDeptActive] = useState<'all' | 'true' | 'false'>('all');
  const [deptSort, setDeptSort] = useState('-createdAt');
  const [deptPage, setDeptPage] = useState(0);
  const [editingDept, setEditingDept] = useState<Department | null>(null);

  const [testQuery, setTestQuery] = useState('');
  const [testDeptFilter, setTestDeptFilter] = useState('');
  const [testPage, setTestPage] = useState(0);
  const [testSort,setTestSort] = useState('-createdAt');
  const [copySource,setCopySource] = useState<TestItem | null>(null);
  const [loadLatest,setLoadLatest] = useState(false);
  const [lastCreated,setLastCreated] = useState<TestItem | null>(null);
  const sourceHistory = useQuery({
    queryKey:['catalog','copy-source',revision,copySource?.id],
    enabled:!!copySource && canEditDrafts && tab==='tests',retry:false,gcTime:0,
    refetchOnWindowFocus:false,
    queryFn:({signal})=>fetchDraftHistory(revision,copySource!.id,0,1,signal),
  });
  const [editingTest, setEditingTest] = useState<TestItem | null>(null);
  const [draftTest, setDraftTest] = useState<TestItem | null>(null);
  const [draftDirty, setDraftDirty] = useState(false);

  const leaveDraftAllowed = () =>
    !draftTest || !draftDirty || confirm('Discard unsaved clinical draft edits?');

  const retryRef = useRef({ digest: '', key: '' });
  function requestKey(scope: string, body: unknown) {
    const digest = scope + ':' + JSON.stringify(body);
    if (retryRef.current.digest !== digest) retryRef.current = { digest, key: crypto.randomUUID() };
    return retryRef.current.key;
  }

  const deptSearch = useQuery({
    queryKey: ['catalog', 'departments', revision, deptQuery, deptActive, deptSort, deptPage],
    enabled: canRead,
    gcTime: 0,
    retry: false,
    queryFn: () => {
      const params = new URLSearchParams({ page: String(deptPage), size: '25', sort: deptSort });
      if (deptQuery.trim()) params.set('q', deptQuery.trim());
      if (deptActive !== 'all') params.set('active', deptActive);
      return api<Page<Department>>(revision, 'catalog/departments?' + params.toString());
    },
  });

  const activeDepts = useQuery({
    queryKey: ['catalog', 'departments-active', revision],
    enabled: canRead,
    gcTime: 0,
    retry: false,
    queryFn: async () => {
      const first=await api<Page<Department>>(revision,'catalog/departments?active=true&size=100&sort=name');
      const items=[...first.items];
      for(let page=1;page*100<first.total;page++){
        const next=await api<Page<Department>>(revision,`catalog/departments?active=true&size=100&sort=name&page=${page}`);
        items.push(...next.items);
      }
      return {...first,items};
    },
  });

  const testSearch = useQuery({
    queryKey: ['catalog', 'tests', revision, testQuery, testDeptFilter, testPage,testSort],
    enabled: canRead && tab === 'tests',
    gcTime: 0,
    retry: false,
    queryFn: () => {
      const params = new URLSearchParams({ page: String(testPage), size: '25', sort: testSort });
      if (testQuery.trim()) params.set('q', testQuery.trim());
      if (testDeptFilter) params.set('departmentId', testDeptFilter);
      return api<Page<TestItem>>(revision, 'catalog/tests?' + params.toString());
    },
  });

  const deptCreateForm = useForm<z.input<typeof departmentCreateSchema>, unknown, z.output<typeof departmentCreateSchema>>({
    resolver: zodResolver(departmentCreateSchema),
    defaultValues: { code: '', name: '' },
  });
  const deptEditForm = useForm<z.infer<typeof departmentEditSchema>>({
    resolver: zodResolver(departmentEditSchema),
    defaultValues: { name: '', active: true },
  });
  const testCreateForm = useForm<z.input<typeof testCreateSchema>, unknown, z.output<typeof testCreateSchema>>({
    resolver: zodResolver(testCreateSchema),
    defaultValues: { code: '', name: '', departmentId: '' },
  });
  const testEditForm = useForm<z.infer<typeof testEditSchema>>({
    resolver: zodResolver(testEditSchema),
    defaultValues: { name: '', departmentId: '' },
  });

  const invalidate = async () => {
    await client.invalidateQueries({ queryKey: ['catalog'] });
  };

  const createDept = useMutation({
    gcTime: 0, retry: false,
    mutationFn: (v: z.output<typeof departmentCreateSchema>) =>
      api<Department>(revision, 'catalog/departments', v, requestKey('create-dept', v), 'POST'),
    onSuccess: async d => {
      retryRef.current.digest = '';
      deptCreateForm.reset({ code: '', name: '' });
      setErrorText('');
      setNotice(`Department ${d.code} created.`);
      await invalidate();
    },
    onError: e => { setNotice(''); setErrorText(errorMessage(e)); },
  });

  const updateDept = useMutation({
    gcTime: 0, retry: false,
    mutationFn: (v: z.infer<typeof departmentEditSchema>) => {
      if (!editingDept) throw new Error('No department selected');
      const body = { expectedVersion: editingDept.version, name: v.name, active: v.active };
      return api<Department>(revision, `catalog/departments/${editingDept.id}`, body,
        requestKey(`patch-dept-${editingDept.id}`, body), 'PATCH');
    },
    onSuccess: async d => {
      retryRef.current.digest = '';
      setEditingDept(null);
      setErrorText('');
      setNotice(`Department ${d.code} updated (v${d.version}).`);
      await invalidate();
    },
    onError: async e => {
      setNotice('');
      setErrorText(errorMessage(e));
      if (e instanceof CatalogError && e.status === 409) await invalidate();
    },
  });

  const createTest = useMutation({
    gcTime: 0, retry: false,
    mutationFn: (v: z.output<typeof testCreateSchema>) => {
      if (!copySource) return api<TestItem>(revision,'catalog/tests',v,requestKey('create-test',v),'POST');
      if (!canEditDrafts || !sourceHistory.isSuccess || sourceHistory.isFetching) throw new CatalogError(409);
      const body={...v,expectedRevision:sourceHistory.data.total};
      const path=`catalog/tests/${copySource.id}/duplicate`;
      return api<TestItem>(revision,path,body,requestKey(path,body),'POST');
    },
    onSuccess: async t => {
      retryRef.current.digest = '';
      testCreateForm.reset({ code: '', name: '', departmentId: '' });
      setLastCreated(t);
      setCopySource(null);
      setTestPage(0);
      setTestDeptFilter('');
      setTestQuery('');
      setTestSort('-createdAt');
      setErrorText('');
      setNotice(copySource ? `Test ${t.code} copied as an independent inactive test.` : `Test ${t.code} created as inactive draft.`);
      await invalidate();
    },
    onError: e => { setNotice(''); setErrorText(errorMessage(e)); },
  });

  const updateTest = useMutation({
    gcTime: 0, retry: false,
    mutationFn: (v: z.infer<typeof testEditSchema>) => {
      if (!editingTest) throw new Error('No test selected');
      const body = { expectedVersion: editingTest.version, name: v.name, departmentId: v.departmentId };
      return api<TestItem>(revision, `catalog/tests/${editingTest.id}`, body,
        requestKey(`patch-test-${editingTest.id}`, body), 'PATCH');
    },
    onSuccess: async t => {
      retryRef.current.digest = '';
      setEditingTest(null);
      setErrorText('');
      setLastCreated(null);
      setNotice(`Test ${t.code} updated (v${t.version}).`);
      await invalidate();
    },
    onError: async e => {
      setNotice('');
      setErrorText(errorMessage(e));
      if (e instanceof CatalogError && e.status === 409) await invalidate();
    },
  });

  if (!canRead) {
    return <section className="space-y-4">
      <p role="alert">Catalog access is not assigned to this account.</p>
      <button type="button" onClick={close}>Back to workspace</button>
    </section>;
  }

  const departmentName = (id: string) =>
    activeDepts.data?.items.find(d => d.id === id)?.name
    ?? deptSearch.data?.items.find(d => d.id === id)?.name
    ?? id.slice(0, 8);

  return <section className="space-y-6">
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div>
        <h2>Test catalog</h2>
        <p className="text-sm text-muted-foreground">
          {canManage
            ? 'Organization catalog management enabled. New tests remain inactive until clinical publication approval.'
            : 'Read-only shared catalog view. Organization-level catalog management is required for edits.'}
        </p>
      </div>
      <button type="button" onClick={() => { if (leaveDraftAllowed()) close(); }}>Back to workspace</button>
    </div>

    <div className="flex flex-wrap gap-3 border-b border-border pb-3">
      {tab === 'departments'
        ? <Button onClick={() => { if (!leaveDraftAllowed()) return; setDraftTest(null); setDraftDirty(false); setTab('departments'); setErrorText(''); setNotice(''); }}>Departments</Button>
        : <button type="button" onClick={() => { if (!leaveDraftAllowed()) return; setDraftTest(null); setDraftDirty(false); setTab('departments'); setErrorText(''); setNotice(''); }}>Departments</button>}
      {tab === 'tests'
        ? <Button onClick={() => { if (!leaveDraftAllowed()) return; setDraftTest(null); setDraftDirty(false); setTab('tests'); setErrorText(''); setNotice(''); }}>Test definitions</Button>
        : <button type="button" onClick={() => { if (!leaveDraftAllowed()) return; setDraftTest(null); setDraftDirty(false); setTab('tests'); setErrorText(''); setNotice(''); }}>Test definitions</button>}
    </div>

    {notice && <p role="status" className="rounded-md bg-background p-3 text-sm">{notice}</p>}
    {errorText && <p role="alert" className="rounded-md border border-destructive/40 bg-background p-3 text-sm text-destructive">{errorText}</p>}

    {tab === 'departments' && <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm">
          <span>Search departments</span>
          <input className="rounded border border-border px-3 py-2" value={deptQuery}
            onChange={e => { setDeptQuery(e.target.value); setDeptPage(0); }} placeholder="Code or name" />
        </label>
        <label className="grid gap-1 text-sm">
          <span>Status</span>
          <select className="rounded border border-border px-3 py-2" value={deptActive}
            onChange={e => { setDeptActive(e.target.value as 'all' | 'true' | 'false'); setDeptPage(0); }}>
            <option value="all">All</option>
            <option value="true">Active</option>
            <option value="false">Inactive</option>
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          <span>Sort</span>
          <select className="rounded border border-border px-3 py-2" value={deptSort}
            onChange={e => { setDeptSort(e.target.value); setDeptPage(0); }}>
            <option value="-createdAt">Newest first</option>
            <option value="createdAt">Oldest first</option>
            <option value="name">Name A–Z</option>
            <option value="-name">Name Z–A</option>
          </select>
        </label>
      </div>

      {canManage && <form className="grid gap-3 rounded-md border border-border p-4 md:grid-cols-3"
        onSubmit={deptCreateForm.handleSubmit(v => createDept.mutate(v))}>
        <label className="grid gap-1 text-sm">
          <span>Department code</span>
          <input className="rounded border border-border px-3 py-2 uppercase" {...deptCreateForm.register('code')} placeholder="HEM" />
          {deptCreateForm.formState.errors.code && <span className="text-xs text-destructive">{deptCreateForm.formState.errors.code.message}</span>}
        </label>
        <label className="grid gap-1 text-sm">
          <span>Department name</span>
          <input className="rounded border border-border px-3 py-2" {...deptCreateForm.register('name')} placeholder="Hematology" />
          {deptCreateForm.formState.errors.name && <span className="text-xs text-destructive">{deptCreateForm.formState.errors.name.message}</span>}
        </label>
        <div className="flex items-end">
          <Button type="submit" disabled={createDept.isPending}>Add department</Button>
        </div>
      </form>}

      {editingDept && canManage && <form className="grid gap-3 rounded-md border border-primary/50 bg-background p-4 md:grid-cols-4"
        onSubmit={deptEditForm.handleSubmit(v => updateDept.mutate(v))}>
        <div className="grid gap-1 text-sm">
          <span>Code (immutable)</span>
          <strong className="py-2">{editingDept.code}</strong>
        </div>
        <label className="grid gap-1 text-sm">
          <span>Department name</span>
          <input className="rounded border border-border px-3 py-2" {...deptEditForm.register('name')} />
          {deptEditForm.formState.errors.name && <span className="text-xs text-destructive">{deptEditForm.formState.errors.name.message}</span>}
        </label>
        <label className="flex items-center gap-2 pt-6 text-sm">
          <input type="checkbox" {...deptEditForm.register('active')} />
          <span>Active</span>
        </label>
        <div className="flex items-end gap-2">
          <Button type="submit" disabled={updateDept.isPending}>Save department</Button>
          <button type="button" onClick={() => setEditingDept(null)}>Cancel</button>
        </div>
      </form>}

      {deptSearch.isPending ? <p role="status">Loading departments…</p>
        : deptSearch.isError ? <p role="alert">{errorMessage(deptSearch.error)}</p>
        : deptSearch.data.items.length === 0 ? <p className="text-sm text-muted-foreground">No departments found.</p>
        : <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border">
                  <th className="py-2 pr-4">Code</th>
                  <th className="py-2 pr-4">Name</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 pr-4">Version</th>
                  {canManage && <th className="py-2">Actions</th>}
                </tr>
              </thead>
              <tbody>
                {deptSearch.data.items.map(d => <tr key={d.id} className="border-b border-border">
                  <td className="py-2 pr-4 font-mono">{d.code}</td>
                  <td className="py-2 pr-4">{d.name}</td>
                  <td className="py-2 pr-4">{d.active ? 'Active' : 'Inactive'}</td>
                  <td className="py-2 pr-4">{d.version}</td>
                  {canManage && <td className="py-2">
                    <button type="button" onClick={() => {
                      setEditingDept(d);
                      deptEditForm.reset({ name: d.name, active: d.active });
                    }}>Edit</button>
                  </td>}
                </tr>)}
              </tbody>
            </table>
            <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
              <span>{deptSearch.data.total} total</span>
              <div className="flex gap-2">
                <button type="button" disabled={deptPage === 0} onClick={() => setDeptPage(p => p - 1)}>Previous</button>
                <button type="button" disabled={(deptPage + 1) * 25 >= deptSearch.data.total} onClick={() => setDeptPage(p => p + 1)}>Next</button>
              </div>
            </div>
          </div>}
    </div>}

    {tab === 'tests' && <div className="space-y-6">
      {draftTest && canEditDrafts && !draftTest.active ? (
        <ClinicalDraftEditor
          loadLatest={loadLatest}
          key={`${revision}:${draftTest.id}`}
          revision={revision}
          organizationPermissions={organizationPermissions}
          test={draftTest}
          departments={activeDepts.data?.items ?? []}
          onDirtyChange={setDraftDirty}
          onClose={() => {
            setDraftTest(null);
            setDraftDirty(false);
          }}
        />
      ) : (<>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-xl font-semibold">Test Master</h3>
          <p className="text-sm text-muted-foreground">Find a test by code or name.{canEditDrafts && ' Configure starts from the latest saved revision. Drafts opens history and a blank form.'}</p>
        </div>
        {canEditDrafts && lastCreated && !copySource && <Button onClick={()=>{
          setLoadLatest(true);setDraftTest(lastCreated);setLastCreated(null);setNotice('');
        }}>Configure {lastCreated.code}</Button>}
      </header>
      {activeDepts.isError && <p role="alert">Departments could not be loaded. <button onClick={()=>void activeDepts.refetch()}>Retry</button></p>}
      {activeDepts.isSuccess && !activeDepts.data.items.length && canManage &&
        <p role="status">Create an active department first. <button className="underline" onClick={()=>setTab('departments')}>Open Departments</button></p>}
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm">
          <span>Search tests</span>
          <input className="rounded border border-border px-3 py-2" value={testQuery}
            onChange={e => { setTestQuery(e.target.value); setTestPage(0); }} placeholder="Code or name" />
        </label>
        <label className="grid gap-1 text-sm">Sort tests
          <select className="rounded border border-border px-3 py-2" value={testSort}
            onChange={e=>{setTestSort(e.target.value);setTestPage(0);}}>
            <option value="-createdAt">Newest first</option><option value="createdAt">Oldest first</option>
            <option value="name">Name A–Z</option><option value="-name">Name Z–A</option>
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          <span>Department</span>
          <select className="rounded border border-border px-3 py-2" value={testDeptFilter}
            onChange={e => { setTestDeptFilter(e.target.value); setTestPage(0); }}>
            <option value="">All departments</option>
            {activeDepts.data?.items.map(d => <option key={d.id} value={d.id}>{d.name} ({d.code})</option>)}
          </select>
        </label>
      </div>

      {canManage && <form className="grid gap-3 rounded-md border border-border p-4 md:grid-cols-4"
        onSubmit={testCreateForm.handleSubmit(v => createTest.mutate(v))}>
        {copySource && <div className="md:col-span-4 rounded bg-slate-50 p-3 text-sm">
          <strong>Duplicate {copySource.code} · {copySource.name}</strong>
          {sourceHistory.isSuccess && <p>{sourceHistory.data.total
            ? `Copy configuration from revision #${sourceHistory.data.total}. Review labels, formulas and ranges before use.`
            : 'No saved revisions. Only the catalog details will be copied.'} Enter a unique code. Pricing and approvals are excluded.</p>}
          {sourceHistory.isPending && <p role="status">Checking source revision…</p>}
          {sourceHistory.isError && <p role="alert">Cannot read the source configuration.</p>}
          <button type="button" className="mr-4 underline" disabled={createTest.isPending || sourceHistory.isFetching}
            onClick={()=>void sourceHistory.refetch()}>Refresh source</button>
          <button type="button" disabled={createTest.isPending} onClick={()=>{
            setCopySource(null);testCreateForm.reset({code:'',name:'',departmentId:''});setErrorText('');
          }}>Cancel duplicate</button>
        </div>}
        <label className="grid gap-1 text-sm">
          <span>Test code</span>
          <input className="rounded border border-border px-3 py-2 uppercase" {...testCreateForm.register('code')} placeholder="CBC" />
          {testCreateForm.formState.errors.code && <span className="text-xs text-destructive">{testCreateForm.formState.errors.code.message}</span>}
        </label>
        <label className="grid gap-1 text-sm">
          <span>Test name</span>
          <input className="rounded border border-border px-3 py-2" {...testCreateForm.register('name')} placeholder="Complete Blood Count" />
          {testCreateForm.formState.errors.name && <span className="text-xs text-destructive">{testCreateForm.formState.errors.name.message}</span>}
        </label>
        <label className="grid gap-1 text-sm">
          <span>Department</span>
          <select className="rounded border border-border px-3 py-2" {...testCreateForm.register('departmentId')}>
            <option value="">Select department…</option>
            {activeDepts.data?.items.map(d => <option key={d.id} value={d.id}>{d.name} ({d.code})</option>)}
          </select>
          {testCreateForm.formState.errors.departmentId && <span className="text-xs text-destructive">{testCreateForm.formState.errors.departmentId.message}</span>}
        </label>
        <div className="flex items-end">
          <Button type="submit" disabled={createTest.isPending || !activeDepts.data?.items.length ||
            (!!copySource && (!canEditDrafts || !sourceHistory.isSuccess || sourceHistory.isFetching))}>
            {copySource?'Create duplicate':'Add inactive test'}
          </Button>
        </div>
      </form>}

      {editingTest && canManage && <form className="grid gap-3 rounded-md border border-primary/50 bg-background p-4 md:grid-cols-4"
        onSubmit={testEditForm.handleSubmit(v => updateTest.mutate(v))}>
        <div className="grid gap-1 text-sm">
          <span>Code (immutable)</span>
          <strong className="py-2">{editingTest.code}</strong>
        </div>
        <label className="grid gap-1 text-sm">
          <span>Test name</span>
          <input className="rounded border border-border px-3 py-2" {...testEditForm.register('name')} />
          {testEditForm.formState.errors.name && <span className="text-xs text-destructive">{testEditForm.formState.errors.name.message}</span>}
        </label>
        <label className="grid gap-1 text-sm">
          <span>Department</span>
          <select className="rounded border border-border px-3 py-2" {...testEditForm.register('departmentId')}>
            {activeDepts.data?.items.map(d => <option key={d.id} value={d.id}>{d.name} ({d.code})</option>)}
          </select>
        </label>
        <div className="flex items-end gap-2">
          <Button type="submit" disabled={updateTest.isPending}>Save test</Button>
          <button type="button" onClick={() => setEditingTest(null)}>Cancel</button>
        </div>
      </form>}

      {testSearch.isPending ? <p role="status">Loading test definitions…</p>
        : testSearch.isError ? <p role="alert">{errorMessage(testSearch.error)}</p>
        : testSearch.data.items.length === 0 ? <p className="text-sm text-muted-foreground">No test definitions found.</p>
        : <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border">
                  <th className="py-2 pr-4">Code</th>
                  <th className="py-2 pr-4">Name</th>
                  <th className="py-2 pr-4">Department</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 pr-4">Version</th>
                  {canManage && <th className="py-2">Actions</th>}
                </tr>
              </thead>
              <tbody>
                {testSearch.data.items.map(t => <tr key={t.id} className="border-b border-border">
                  <td className="py-2 pr-4 font-mono">{t.code}</td>
                  <td className="py-2 pr-4">{t.name}</td>
                  <td className="py-2 pr-4">{departmentName(t.departmentId)}</td>
                  <td className="py-2 pr-4">{t.active?'Active':'Inactive (awaiting approval)'}</td>
                  <td className="py-2 pr-4">{t.version}</td>
                  {(canManage || canEditDrafts) && <td className="py-2">
                    <div className="flex flex-wrap gap-3">
                      {canManage && <button type="button" onClick={() => {
                        setEditingTest(t);
                        testEditForm.reset({ name: t.name, departmentId: t.departmentId });
                      }}>Edit</button>}
                      {canEditDrafts && !t.active && <>
                        <button type="button" className="font-semibold text-primary" onClick={()=>{
                          setEditingTest(null);setNotice('');setErrorText('');setLoadLatest(true);setDraftTest(t);
                        }}>Configure</button>
                        <button type="button" disabled={createTest.isPending} onClick={()=>{
                          if ((testCreateForm.formState.isDirty || copySource) && !confirm('Replace the unsaved test details?')) return;
                          setEditingTest(null);setNotice('');setErrorText('');setCopySource(t);
                          testCreateForm.reset({code:'',name:t.name,departmentId:t.departmentId});
                          testCreateForm.setFocus('code');
                        }}>Duplicate</button>
                      </>}
                      {canEditDrafts && !t.active && <button type="button" className="font-semibold text-primary underline-offset-2 hover:underline" onClick={() => {
                        setLoadLatest(false);
                        setEditingTest(null);
                        setErrorText('');
                        setNotice('');
                        setDraftTest(t);
                      }}>Drafts</button>}
                    </div>
                  </td>}
                </tr>)}
              </tbody>
            </table>
            <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
              <span>{testSearch.data.total} total</span>
              <div className="flex gap-2">
                <button type="button" disabled={testPage === 0} onClick={() => setTestPage(p => p - 1)}>Previous</button>
                <button type="button" disabled={(testPage + 1) * 25 >= testSearch.data.total} onClick={() => setTestPage(p => p + 1)}>Next</button>
              </div>
            </div>
          </div>}
      </>)}
    </div>}
  </section>;
}
