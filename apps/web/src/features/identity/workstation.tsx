'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AccessError, command, current, workspace, type Command, type Session } from '@/lib/api/session';
import { Credentials, Reset } from './credentials';
import { Selection } from './selection';
import { Button } from '@/components/ui/button';
import { Patients } from '../patient/patients';
import { Catalog } from '../catalog/catalog';
import { MastersWorkspace } from '../masters/masters-workspace';
import type { MasterAreaId } from '../masters/types';
import { LivePriceMaster } from '../price-draft-preview/live-price-master';
import { LivePackageMaster } from '../package-draft-preview/live-package-master';
import { LiveDiscountMaster } from '../discount-draft-preview/live-discount-master';
import { Administration } from '../organization/administration';
import type { Section } from '../organization/api';

const key = ['identity', 'session'] as const;

function failure(error: unknown) {
  if (!(error instanceof AccessError)) return 'Connection interrupted. Check your session before trying again.';
  switch (error.status) {
    case 401: return 'Check your credentials and authenticator code.';
    case 403: return 'Access denied. Refresh and check your assigned branch.';
    case 409: return 'Your active branch changed. Refresh this tab.';
    case 422: return 'Check the code and password requirements.';
    case 429: return 'Too many attempts. Wait before trying again.';
    default: return 'This request could not be completed.';
  }
}

function notifyTabs() {
  if (typeof BroadcastChannel === 'undefined') return;
  const channel = new BroadcastChannel('labbuddy-session');
  channel.postMessage('changed');
  channel.close();
}

function Branch({ session, onLock, onLogout, onChange, onSessionUpdate }: {
  session: Session; onLock: () => void; onLogout: () => void; onChange: () => void;
  onSessionUpdate: (next: Session) => void;
}) {
  const [patients,setPatients]=useState(false);
  const [catalog,setCatalog]=useState<'departments'|'tests'|'masters'|'rates'|'packages'|'billing-settings'>();
  const [admin,setAdmin]=useState(false);
  const [section,setSection]=useState<Section>();
  const scope = session.scopes.find(s => s.branchId === session.branchId && s.membershipId === session.membershipId);
  const hasPerm=(code:string)=>Boolean(scope&&(scope.permissions.includes(code)||(scope.organizationPermissions??[]).includes(code)));
  const hasOrg=(code:string)=>Boolean(scope&&(scope.organizationPermissions??[]).includes(code));
  const hasBranch=(code:string)=>Boolean(scope&&scope.permissions.includes(code));
  const allowedMasterAreas:MasterAreaId[]=[];
  if (hasPerm('catalog.read')) allowedMasterAreas.push('departments','tests');
  if (hasPerm('package.read')) allowedMasterAreas.push('packages');
  if (hasPerm('price.read')) allowedMasterAreas.push('rates');
  if (hasPerm('discount.read')) allowedMasterAreas.push('billing-settings');
  const result = useQuery({
    queryKey: ['workspace', session.userId, scope?.organizationId, scope?.branchId,
      scope?.authorizationVersion, session.contextRevision],
    queryFn: ({ signal }) => workspace(session.contextRevision, signal),
    gcTime: 0,
  });
  if (result.isPending) return <p role="status">Checking branch access…</p>;
  if (!scope || result.isError || result.data.branchId !== scope.branchId) {
    return <section className="space-y-5">
      <h1>Access unavailable</h1>
      <p role="alert">{failure(result.error)}</p>
      <button onClick={() => location.reload()}>Refresh session</button>
      {session.scopes.length > 1 && <button onClick={onChange}>Choose another branch</button>}
      <button onClick={onLogout}>Sign out</button>
    </section>;
  }
  return <section className="space-y-6">
    <header>
      <p className="text-sm font-semibold text-primary">{scope.organizationName}</p>
      <h1>{result.data.branchName}</h1>
      <p className="text-muted-foreground">Signed in as {scope.displayName}</p>
    </header>
    {catalog==='masters' ? <>
      <button onClick={()=>setCatalog(undefined)}>Back to workspace</button>
      <MastersWorkspace key={session.contextRevision} status="ready"
        context={{organizationId:scope.organizationId,organizationName:scope.organizationName,
          branchId:scope.branchId,branchName:scope.branchName,contextRevision:session.contextRevision,
          authorityVersion:scope.authorizationVersion}}
        allowedAreaIds={allowedMasterAreas}
        onSelectArea={area=>{
          if(area==='departments'||area==='tests'||area==='rates'||area==='packages'||area==='billing-settings'){
            setCatalog(area);
          }
        }} />
    </> : catalog==='rates' ? <>
      <div className="flex flex-wrap gap-3">
        <button onClick={()=>setCatalog('masters')}>← Masters</button>
        <button onClick={()=>setCatalog(undefined)}>Back to workspace</button>
      </div>
      <LivePriceMaster key={session.contextRevision} organizationName={scope.organizationName}
        branchId={scope.branchId} branchName={scope.branchName} revision={session.contextRevision}
        canManageOrg={hasOrg('price.manage')} canManageBranch={hasBranch('price.manage')}
        canReadPackages={hasPerm('package.read')} onAccessLoss={()=>location.reload()} />
    </> : catalog==='packages' ? <>
      <div className="flex flex-wrap gap-3">
        <button onClick={()=>setCatalog('masters')}>← Masters</button>
        <button onClick={()=>setCatalog(undefined)}>Back to workspace</button>
      </div>
      <LivePackageMaster key={session.contextRevision} organizationName={scope.organizationName}
        revision={session.contextRevision} canManageOrg={hasOrg('package.manage')}
        canReadPrices={hasPerm('price.read')} onAccessLoss={()=>location.reload()} />
    </> : catalog==='billing-settings' ? <>
      <div className="flex flex-wrap gap-3">
        <button onClick={()=>setCatalog('masters')}>← Masters</button>
        <button onClick={()=>setCatalog(undefined)}>Back to workspace</button>
      </div>
      <LiveDiscountMaster key={session.contextRevision} organizationName={scope.organizationName}
        branchId={scope.branchId} branchName={scope.branchName} revision={session.contextRevision}
        canManageOrg={hasOrg('discount.manage')} canManageBranch={hasBranch('discount.manage')}
        onAccessLoss={()=>location.reload()} />
    </> : catalog ? <Catalog key={session.contextRevision} initialTab={catalog} permissions={scope.permissions}
      organizationPermissions={scope.organizationPermissions ?? []} revision={session.contextRevision}
      close={()=>setCatalog(undefined)}/> : patients ? <Patients key={session.contextRevision} permissions={scope.permissions} revision={session.contextRevision} close={()=>setPatients(false)}/> : admin ? <Administration scope={scope} revision={session.contextRevision} selected={section}
      setSection={setSection} onSessionUpdate={onSessionUpdate} close={()=>setAdmin(false)}/> :
    <nav aria-label="Workstation" className="flex flex-wrap items-center gap-4 border-y border-border py-4">
      {scope.permissions.some(code=>['organization.read','employee.manage','role.manage','branch.read'].includes(code)) &&
        <button onClick={()=>setAdmin(true)}>Administration</button>}
      {scope.permissions.some(code=>['patient.read','patient.create','doctor.manage'].includes(code)) &&
        <button onClick={()=>setPatients(true)}>Patients</button>}
      {(scope.permissions.includes('catalog.read') ||
        (scope.organizationPermissions ?? []).some(code=>['catalog.read','catalog.manage'].includes(code))) &&
        <button onClick={()=>setCatalog('departments')}>Catalog</button>}
      {allowedMasterAreas.length > 0 &&
        <button onClick={()=>setCatalog('masters')}>Masters</button>}
      <a href="/">System status</a>
      {session.scopes.length > 1 && <button onClick={onChange}>Change location</button>}
    </nav>}
    <div className="flex flex-wrap items-center gap-5">
      <Button onClick={onLock}>Lock workstation</Button>
      <button onClick={onLogout}>Switch employee</button>
      <button onClick={onLogout}>Sign out</button>
    </div>
  </section>;
}

export function Workstation() {
  const client = useQueryClient();
  const [screen, setScreen] = useState<'auto' | 'reset' | 'lock' | 'choose' | 'login'>('auto');
  const [notice, setNotice] = useState('');
  const query = useQuery({ queryKey: key, queryFn: ({ signal }) => current(signal),
    enabled: screen === 'auto', gcTime: 0, refetchOnReconnect: false });
  const session = query.data;
  const locked = screen === 'lock' || (screen === 'auto' && query.error instanceof AccessError && query.error.status === 423);

  const action = useMutation({
    mutationFn: ({ path, input }: { path: Command; input: object }) => command(path,input,session?.contextRevision),
    gcTime: 0,
    onSuccess: async (next, { path }) => {
      await client.cancelQueries();
      client.clear();
      if (next) client.setQueryData(key,next);
      setScreen(next ? 'auto' : path === 'auth/lock' ? 'lock' : 'login');
      setNotice(path === 'auth/reset' ? 'Password changed. Sign in again.' : '');
      notifyTabs();
    },
    onError(error) {
      if (error instanceof AccessError && error.status === 423) {
        client.clear();
        setScreen('lock');
      }
      setNotice(failure(error));
    },
  });

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel('labbuddy-session');
    channel.onmessage = () => {
      client.clear();
      location.reload();
    };
    return () => channel.close();
  }, [client]);

  useEffect(() => {
    if (!session || locked) return;
    const deadline = query.dataUpdatedAt + session.lockSeconds * 1000;
    const hide = () => {
      client.clear();
      setScreen('lock');
      setNotice('');
      void command('auth/lock', {}).then(notifyTabs).catch(() => location.reload());
    };
    const timer = window.setTimeout(hide, Math.max(0, deadline - Date.now()));
    const visible = () => {
      if (document.visibilityState === 'visible' && Date.now() >= deadline) hide();
    };
    document.addEventListener('visibilitychange', visible);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [client, session, locked, query.dataUpdatedAt]);

  async function run(path: Command, input: object = {}) {
    if (action.isPending) return;
    setNotice('');
    try { await action.mutateAsync({ path, input }); } catch { /* displayed by onError */ }
    finally { action.reset(); }
  }

  const logout = () => {
    if(window.dispatchEvent(new Event('staff-exit',{cancelable:true}))) void run('auth/logout');
  };
  const busy = action.isPending;
  if (screen === 'auto' && query.isPending) return <p role="status">Checking session…</p>;
  if (screen === 'auto' && !locked && query.error &&
      (!(query.error instanceof AccessError) || query.error.status !== 401)) {
    return <><p role="alert">Cannot verify your session.</p>
      <button onClick={() => location.reload()}>Retry</button></>;
  }

  return <div className="space-y-5">
    {notice && <p role="status" className="rounded-md bg-background p-3 text-sm">{notice}</p>}
    {screen === 'reset' ? <>
      <h1>Reset password</h1>
      <Reset busy={busy} submit={input => run('auth/reset',input)} />
      <button disabled={busy} onClick={() => setScreen('login')}>Back to sign in</button>
    </> : locked ? <>
      <h1>Workstation locked</h1>
      <Credentials key="unlock" locked busy={busy} submit={input => run('auth/unlock',input)} />
      <button disabled={busy} onClick={logout}>Switch employee</button>
    </> : session && screen !== 'login' ? (
      screen === 'choose' || !session.branchId ? <>
        <h1>Choose your location</h1>
        <Selection session={session} busy={busy} select={(membershipId,branchId) =>
          void run('context',{ membershipId, branchId })} />
        <button disabled={busy} onClick={logout}>Sign out</button>
      </> : <Branch session={session} onLock={() => void run('auth/lock')}
        onLogout={logout} onChange={() => setScreen('choose')}
        onSessionUpdate={next => client.setQueryData(key, next)} />
    ) : <>
      <h1>Staff sign in</h1>
      <Credentials key="login" locked={false} busy={busy} submit={input => run('auth/login',input)} />
      <button disabled={busy} onClick={() => setScreen('reset')}>Forgot password?</button>
    </>}
  </div>;
}
