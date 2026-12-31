'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AccessError, command, current, workspace, type Command, type Session } from '@/lib/api/session';
import { Credentials, Reset } from './credentials';
import { Selection } from './selection';
import { AuthSplitLayout } from './auth-layout';
import { PilotAlert, PilotButton } from '@/components/pilot/primitives';
import { AlertTriangleIcon, LabBuddyMark, LockIcon } from '@/components/pilot/icons';
import { Patients } from '../patient/patients';
import { Reception } from '../reception/reception';
import { Catalog } from '../catalog/catalog';
import { ParameterMaster } from '../catalog/drafts/parameter-master';
import { ReferenceRangeMaster } from '../catalog/drafts/reference-master';
import { SpecimenMaster } from '../catalog/drafts/specimen-master';
import { ContainerMaster } from '../catalog/drafts/container-master';
import { TurnaroundSettings } from '../catalog/turnaround-settings';
import { MastersWorkspace } from '../masters/masters-workspace';
import type { MasterAreaId } from '../masters/types';
import { LivePriceMaster } from '../price-draft-preview/live-price-master';
import { LivePackageMaster } from '../package-draft-preview/live-package-master';
import { ClinicalProfileMaster } from '../package-draft-preview/clinical-profile-master';
import { LiveDiscountMaster } from '../discount-draft-preview/live-discount-master';
import { BillingSettings } from '../billing-settings/billing-settings';
import { FinancialWorkspace } from '../billing/financial-workspace';
import { SyntheticSpecimens } from '../reception/synthetic-specimens';
import { SyntheticOrders } from '../reception/synthetic-orders';
import { ManualResults } from '../laboratory/manual-results';
import { ClinicalReview } from '../laboratory/clinical-review';
import { Reports } from '../reporting/reports';
import { Dashboard } from '../dashboard/dashboard';
import { getJson } from '../price-draft-preview/api';
import { z } from 'zod';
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
  const [reception,setReception]=useState(false);
  const [financial,setFinancial]=useState(false);
  const [specimenQueue,setSpecimenQueue]=useState(false);
  const [orderTracking,setOrderTracking]=useState(false);
  const [laboratory,setLaboratory]=useState(false);
  const [clinicalReview,setClinicalReview]=useState(false);
  const [reports,setReports]=useState(false);
  const [dashboard,setDashboard]=useState(false);
  const [reportHistory,setReportHistory]=useState(false);
  const [receptionSettings,setReceptionSettings]=useState(false);
  const [catalog,setCatalog]=useState<'departments'|'tests'|'masters'|'rates'|'packages'|'billing-settings'|'parameters'|'references'|'specimens'|'containers'|'turnaround-time'|'settings-hub'|'billing-config'>();
  const [packageTab,setPackageTab]=useState<'packages'|'profiles'>('packages');
  const [billingTab,setBillingTab]=useState<'discounts'|'settings'>('discounts');
  const [admin,setAdmin]=useState(false);
  const [section,setSection]=useState<Section>();
  const scope = session.scopes.find(s => s.branchId === session.branchId && s.membershipId === session.membershipId);
  const hasPerm=(code:string)=>Boolean(scope&&(scope.permissions.includes(code)||(scope.organizationPermissions??[]).includes(code)));
  const hasOrg=(code:string)=>Boolean(scope&&(scope.organizationPermissions??[]).includes(code));
  const hasBranch=(code:string)=>Boolean(scope&&scope.permissions.includes(code));
  const canReviewClinical=['result.read','patient.read','order.read','sample.read'].every(hasBranch) &&
    ['result.verify','report.authorize','result.acknowledge'].some(hasBranch);
  const clinicalAvailability=useQuery({
    queryKey:['synthetic-clinical-availability',scope?.branchId,session.contextRevision],
    enabled:canReviewClinical||hasBranch('organization.manage')||hasBranch('branch.manage'),retry:false,gcTime:0,
    queryFn:async({signal})=>z.object({available:z.boolean()}).parse(
      await getJson('clinical-review/availability',session.contextRevision,signal)).available,
  });
  const canViewFinance=hasBranch('invoice.read') || hasBranch('collections.read');
  const financeAvailability=useQuery({
    queryKey:['synthetic-finance-availability',scope?.branchId,session.contextRevision],
    enabled:!canViewFinance && hasBranch('estimate.read'),
    retry:false,
    queryFn:async({signal})=>z.object({available:z.boolean()}).parse(
      await getJson('billing/synthetic/availability',session.contextRevision,signal)).available,
  });
  const canReadDiscount=hasPerm('discount.read');
  const canReadBillingSettings=hasPerm('billing.settings.read')||hasPerm('billing.settings.manage');
  const canReadTurnaround=hasPerm('turnaround.read')||hasPerm('turnaround.manage');
  const allowedMasterAreas:MasterAreaId[]=[];
  if (hasPerm('catalog.read')) allowedMasterAreas.push('departments','tests');
  if (hasOrg('catalog.read') && hasOrg('catalog.manage')) allowedMasterAreas.push('parameters','specimens');
  if (hasPerm('package.read')) allowedMasterAreas.push('packages');
  if (hasPerm('price.read')) allowedMasterAreas.push('rates');
  if (canReadDiscount || canReadBillingSettings) allowedMasterAreas.push('billing-settings');
  if (canReadTurnaround) allowedMasterAreas.push('turnaround-time');
  const result = useQuery({
    queryKey: ['workspace', session.userId, scope?.organizationId, scope?.branchId,
      scope?.authorizationVersion, session.contextRevision],
    queryFn: ({ signal }) => workspace(session.contextRevision, signal),
    placeholderData: (prev, prevQuery) => {
      const k = prevQuery?.queryKey;
      return k &&
        k[1] === session.userId &&
        k[2] === scope?.organizationId &&
        k[3] === scope?.branchId &&
        k[4] === scope?.authorizationVersion
        ? prev
        : undefined;
    },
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
  return <section className="lb-pilot mx-auto min-h-screen w-full max-w-[1440px] space-y-5 px-4 py-5 sm:px-6 lg:px-8">
    <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[#e6e6e6] bg-white px-4 py-3 rounded-[12px] border">
      <div className="flex min-w-0 items-center gap-3">
        <LabBuddyMark size={30} className="shrink-0 text-black" />
        <div className="min-w-0">
          <p className="truncate text-[11px] font-semibold uppercase tracking-[0.06em] text-[#59606a]">{scope.organizationName}</p>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="truncate text-lg font-semibold tracking-[-0.02em] text-[#1a1a1a]">{result.data.branchName}</h1>
            <span className="inline-flex items-center gap-1 rounded-full border border-[#36c95d] bg-[#ebfff0] px-2 py-0.5 text-[11px] font-medium text-[#14472a]">
              <span className="size-1.5 rounded-full bg-[#36c95d]" aria-hidden="true" />
              Active branch
            </span>
          </div>
          <p className="truncate text-xs text-[#59606a]">Signed in as {scope.displayName}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <PilotButton variant="secondary" size="sm" onClick={onLock}>
          <LockIcon size={13} />
          Lock workstation
        </PilotButton>
        <PilotButton variant="ghost" size="sm" onClick={onLogout}>Switch employee</PilotButton>
        <PilotButton variant="ghost" size="sm" onClick={onLogout}>Sign out</PilotButton>
      </div>
    </header>
    {orderTracking ? <SyntheticOrders key={scope.branchId} revision={session.contextRevision}
      permissions={scope.permissions} close={()=>setOrderTracking(false)} onSessionUpdate={onSessionUpdate}/>
    : specimenQueue ? <SyntheticSpecimens key={scope.branchId} revision={session.contextRevision}
      permissions={scope.permissions} close={()=>setSpecimenQueue(false)} onSessionUpdate={onSessionUpdate}/>
    : financial ? <FinancialWorkspace key={scope.branchId} revision={session.contextRevision}
      permissions={scope.permissions} close={()=>setFinancial(false)} onSessionUpdate={onSessionUpdate}/>
    : reception && receptionSettings && canReadBillingSettings ? <>
      <button onClick={()=>setReceptionSettings(false)}>Back to Reception</button>
      <BillingSettings key={`${scope.membershipId}:${scope.branchId}`}
        branchId={scope.branchId} branchName={scope.branchName} revision={session.contextRevision}
        canManageOrg={hasOrg('billing.settings.manage')} canManageBranch={hasBranch('billing.settings.manage')}
        onSessionUpdate={onSessionUpdate} onAccessLoss={()=>location.reload()}/>
    </> : reception ? <Reception key={session.contextRevision} revision={session.contextRevision}
      permissions={scope.permissions} close={()=>setReception(false)}
      openSettings={canReadBillingSettings ? ()=>setReceptionSettings(true) : undefined}/> : catalog==='masters' ? <>
      <button onClick={()=>setCatalog(undefined)}>Back to workspace</button>
      <MastersWorkspace key={session.contextRevision} status="ready"
        context={{organizationId:scope.organizationId,organizationName:scope.organizationName,
          branchId:scope.branchId,branchName:scope.branchName,contextRevision:session.contextRevision,
          authorityVersion:scope.authorizationVersion}}
        allowedAreaIds={allowedMasterAreas}
        onSelectArea={area=>{
          if(area==='departments'||area==='tests'||area==='rates'||area==='packages'||area==='billing-settings'||area==='parameters'||area==='specimens'||area==='turnaround-time'){
            if(area==='packages') setPackageTab('packages');
            if(area==='billing-settings') setBillingTab(canReadDiscount?'discounts':'settings');
            setCatalog(area);
          }
        }} />
    </> : catalog==='settings-hub' ? <section className="space-y-4">
      <button onClick={()=>setCatalog(undefined)}>Back to workspace</button>
      <h2 className="text-xl font-semibold">Settings</h2>
      <div className="flex flex-wrap gap-3">
        {hasBranch('organization.read') && <button className="rounded border border-border px-3 py-2 text-sm font-semibold"
          onClick={()=>{setSection('organization');setCatalog(undefined);setAdmin(true);}}>Laboratory settings</button>}
        {hasBranch('branch.read') && <button className="rounded border border-border px-3 py-2 text-sm font-semibold"
          onClick={()=>{setSection('branches');setCatalog(undefined);setAdmin(true);}}>Branch settings</button>}
        {canReadTurnaround && <button className="rounded border border-border px-3 py-2 text-sm font-semibold"
          onClick={()=>setCatalog('turnaround-time')}>Turnaround settings</button>}
        {canReadBillingSettings && <button className="rounded border border-border px-3 py-2 text-sm font-semibold"
          onClick={()=>{setBillingTab('settings');setCatalog('billing-config');}}>Billing settings</button>}
      </div>
    </section> : catalog==='parameters' || catalog==='references' ? <>
      <div className="flex flex-wrap gap-2 border-b border-border pb-2">
        <button className={catalog==='parameters'?'font-semibold underline':''} onClick={()=>setCatalog('parameters')}>Parameters</button>
        <button className={catalog==='references'?'font-semibold underline':''} onClick={()=>setCatalog('references')}>Reference Ranges</button>
      </div>
      {catalog==='parameters'
        ? <ParameterMaster key={session.contextRevision} revision={session.contextRevision} onClose={()=>setCatalog('masters')} />
        : <ReferenceRangeMaster key={session.contextRevision} revision={session.contextRevision} onClose={()=>setCatalog('masters')} />}
    </> : catalog==='specimens' || catalog==='containers' ? <>
      <div className="flex flex-wrap gap-2 border-b border-border pb-2">
        <button className={catalog==='specimens'?'font-semibold underline':''} onClick={()=>setCatalog('specimens')}>Specimens</button>
        <button className={catalog==='containers'?'font-semibold underline':''} onClick={()=>setCatalog('containers')}>Containers</button>
      </div>
      {catalog==='specimens'
        ? <SpecimenMaster key={session.contextRevision} revision={session.contextRevision} onClose={()=>setCatalog('masters')} />
        : <ContainerMaster key={session.contextRevision} revision={session.contextRevision} onClose={()=>setCatalog('masters')} />}
    </> : catalog==='turnaround-time' ? <>
      <div className="flex flex-wrap gap-3">
        <button onClick={()=>setCatalog('masters')}>← Masters</button>
        <button onClick={()=>setCatalog('settings-hub')}>← Settings</button>
        <button onClick={()=>setCatalog(undefined)}>Back to workspace</button>
      </div>
      <TurnaroundSettings key={session.contextRevision} branchId={scope.branchId} branchName={scope.branchName}
        revision={session.contextRevision} canManageOrg={hasOrg('turnaround.manage')}
        canManageBranch={hasBranch('turnaround.manage')} onAccessLoss={()=>location.reload()} />
    </> : catalog==='billing-config' ? <>
      <div className="flex flex-wrap gap-3">
        <button onClick={()=>setCatalog('settings-hub')}>← Settings</button>
        <button onClick={()=>setCatalog(undefined)}>Back to workspace</button>
      </div>
      <BillingSettings key={`${scope.membershipId}:${scope.branchId}`} branchId={scope.branchId} branchName={scope.branchName}
        revision={session.contextRevision} canManageOrg={hasOrg('billing.settings.manage')}
        canManageBranch={hasBranch('billing.settings.manage')} onSessionUpdate={onSessionUpdate}
        onAccessLoss={()=>location.reload()} />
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
      <div className="flex flex-wrap gap-3 border-b border-border pb-2 text-sm">
        <button className={packageTab==='packages'?'font-semibold underline':''} onClick={()=>setPackageTab('packages')}>Commercial Packages</button>
        <button className={packageTab==='profiles'?'font-semibold underline':''} onClick={()=>setPackageTab('profiles')}>Clinical Profiles</button>
      </div>
      {packageTab==='packages'
        ? <LivePackageMaster key={session.contextRevision} organizationName={scope.organizationName}
            revision={session.contextRevision} canManageOrg={hasOrg('package.manage')}
            canReadPrices={hasPerm('price.read')} onAccessLoss={()=>location.reload()} />
        : <ClinicalProfileMaster key={session.contextRevision} revision={session.contextRevision}
            canManageOrg={hasOrg('package.manage')} onAccessLoss={()=>location.reload()} />}
    </> : catalog==='billing-settings' ? <>
      <div className="flex flex-wrap gap-3">
        <button onClick={()=>setCatalog('masters')}>← Masters</button>
        <button onClick={()=>setCatalog(undefined)}>Back to workspace</button>
      </div>
      <div className="flex flex-wrap gap-3 border-b border-border pb-2 text-sm">
        {canReadDiscount && <button className={billingTab==='discounts'?'font-semibold underline':''} onClick={()=>setBillingTab('discounts')}>Discount Master</button>}
        {canReadBillingSettings && <button className={billingTab==='settings'?'font-semibold underline':''} onClick={()=>setBillingTab('settings')}>Billing Settings</button>}
      </div>
      {(billingTab==='settings' || !canReadDiscount) && canReadBillingSettings
        ? <BillingSettings key={`${scope.membershipId}:${scope.branchId}`} branchId={scope.branchId} branchName={scope.branchName}
            revision={session.contextRevision} canManageOrg={hasOrg('billing.settings.manage')}
            canManageBranch={hasBranch('billing.settings.manage')} onSessionUpdate={onSessionUpdate}
            onAccessLoss={()=>location.reload()} />
        : <LiveDiscountMaster key={session.contextRevision} organizationName={scope.organizationName}
            branchId={scope.branchId} branchName={scope.branchName} revision={session.contextRevision}
            canManageOrg={hasOrg('discount.manage')} canManageBranch={hasBranch('discount.manage')}
            onAccessLoss={()=>location.reload()} />}
    </> : dashboard ? <Dashboard key={scope.branchId} branch={scope.branchName} context={session.contextRevision}
      permissions={scope.permissions} backup={hasOrg('backup.read')} onSessionUpdate={onSessionUpdate}
      close={()=>setDashboard(false)} open={task=>{
        setDashboard(false);
        if(task==='samples')setSpecimenQueue(true);
        if(task==='work')setLaboratory(true);
        if(task==='reports'){setReportHistory(true);setReports(true);}
      }}/> : reports ? <Reports key={session.contextRevision} context={session.contextRevision}
      permissions={scope.permissions} startInHistory={reportHistory} close={()=>setReports(false)}
      onSessionUpdate={(next,history)=>{setReportHistory(history);onSessionUpdate(next);}}/>
      : clinicalReview && clinicalAvailability.data!==false ? <ClinicalReview context={session.contextRevision}
      canReview={canReviewClinical} canManageDefault={hasBranch('organization.manage')}
      canManageBranch={hasBranch('branch.manage')} onSessionUpdate={onSessionUpdate} close={()=>setClinicalReview(false)} />
      : laboratory ? <ManualResults key={session.contextRevision} context={session.contextRevision}
      canRead={hasBranch('result.read')} canEnter={hasBranch('result.enter')} close={()=>setLaboratory(false)} />
      : catalog ? <Catalog key={session.contextRevision} initialTab={catalog} permissions={scope.permissions}
      organizationPermissions={scope.organizationPermissions ?? []} revision={session.contextRevision}
      close={()=>setCatalog(undefined)}/> : patients ? <Patients key={session.contextRevision} permissions={scope.permissions} revision={session.contextRevision} close={()=>setPatients(false)}/> : admin ? <Administration scope={scope} revision={session.contextRevision} selected={section}
      setSection={setSection} onSessionUpdate={onSessionUpdate} close={()=>setAdmin(false)}/> :
    <nav aria-label="Workstation" className="flex flex-wrap items-center gap-2 rounded-[12px] border border-[#e6e6e6] bg-white p-3">
      {scope.permissions.some(code=>['organization.read','employee.manage','role.manage','branch.read'].includes(code)) &&
        <PilotButton variant="secondary" size="sm" onClick={()=>setAdmin(true)}>Administration</PilotButton>}
      {scope.permissions.some(code=>['patient.read','patient.create','doctor.manage'].includes(code)) &&
        <PilotButton variant="secondary" size="sm" onClick={()=>setPatients(true)}>Patients</PilotButton>}
      {['estimate.create','estimate.read','order.create'].some(hasBranch) &&
        <PilotButton variant="primary" size="sm" onClick={()=>setReception(true)}>Reception</PilotButton>}
      {(canViewFinance || financeAvailability.data) &&
        <PilotButton variant="secondary" size="sm" onClick={()=>setFinancial(true)}>Billing</PilotButton>}
      {hasBranch('sample.read') && <PilotButton variant="secondary" size="sm" onClick={()=>setSpecimenQueue(true)}>Specimen tracking</PilotButton>}
      {['worklist.read','patient.read','order.read','sample.read'].every(hasBranch) &&
        <PilotButton variant="secondary" size="sm" onClick={()=>setLaboratory(true)}>Laboratory worklist</PilotButton>}
      {clinicalAvailability.data &&
        <PilotButton variant="secondary" size="sm" onClick={()=>setClinicalReview(true)}>
          {canReviewClinical?'Clinical review':'Clinical workflow settings'}
        </PilotButton>}
      {(['dashboard.read','audit.read','jobs.read'].some(hasBranch)||hasOrg('backup.read')) &&
        <PilotButton variant="secondary" size="sm" onClick={()=>setDashboard(true)}>Dashboard</PilotButton>}
      {(hasBranch('report.read')||hasBranch('report.template.manage')) &&
        <PilotButton variant="secondary" size="sm" onClick={()=>{setReportHistory(false);setReports(true);}}>Reports</PilotButton>}
      {hasBranch('order.read') && <PilotButton variant="secondary" size="sm" onClick={()=>setOrderTracking(true)}>Order history</PilotButton>}
      {(scope.permissions.includes('catalog.read') ||
        (scope.organizationPermissions ?? []).some(code=>['catalog.read','catalog.manage'].includes(code))) &&
        <PilotButton variant="secondary" size="sm" onClick={()=>setCatalog('departments')}>Catalog</PilotButton>}
      {allowedMasterAreas.length > 0 &&
        <PilotButton variant="secondary" size="sm" onClick={()=>setCatalog('masters')}>Masters</PilotButton>}
      {(hasBranch('organization.read') || hasBranch('branch.read') || canReadTurnaround || canReadBillingSettings) &&
        <PilotButton variant="secondary" size="sm" onClick={()=>setCatalog('settings-hub')}>Settings</PilotButton>}
      <a href="/" className="inline-flex min-h-8 items-center rounded-[8px] px-2.5 text-xs font-medium text-[#59606a] hover:bg-[#f5f5f5] hover:text-black">System status</a>
      {session.scopes.length > 1 && <PilotButton variant="ghost" size="sm" onClick={onChange}>Change location</PilotButton>}
    </nav>}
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
  if (screen === 'auto' && query.isPending) {
    return (
      <AuthSplitLayout>
        <div className="space-y-2 py-8 text-center">
          <p role="status" className="text-sm font-medium text-[#59606a]">Checking session…</p>
        </div>
      </AuthSplitLayout>
    );
  }
  if (screen === 'auto' && !locked && query.error &&
      (!(query.error instanceof AccessError) || query.error.status !== 401)) {
    return (
      <AuthSplitLayout>
        <div className="space-y-4">
          <PilotAlert tone="danger" role="alert" icon={<AlertTriangleIcon size={15} />}>
            Cannot verify your session.
          </PilotAlert>
          <PilotButton variant="primary" size="lg" className="w-full" onClick={() => location.reload()}>
            Retry
          </PilotButton>
        </div>
      </AuthSplitLayout>
    );
  }

  if (session && screen === 'auto' && !locked && session.branchId) {
    return (
      <div className="space-y-4">
        {notice && (
          <div className="mx-auto max-w-[1440px] px-4 pt-4 sm:px-6 lg:px-8">
            <PilotAlert tone="info" role="status">{notice}</PilotAlert>
          </div>
        )}
        <Branch session={session} onLock={() => void run('auth/lock')}
          onLogout={logout} onChange={() => setScreen('choose')}
          onSessionUpdate={next => client.setQueryData(key, next)} />
      </div>
    );
  }

  return (
    <AuthSplitLayout>
      <div className="space-y-6">
        {notice && (
          <PilotAlert tone="warning" role="status" icon={<AlertTriangleIcon size={15} />}>
            {notice}
          </PilotAlert>
        )}
        {screen === 'reset' ? (
          <div className="space-y-5">
            <header className="space-y-1.5">
              <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.03em] text-black">
                Reset password
              </h1>
              <p className="text-sm text-[#59606a]">Recover access with your private recovery code.</p>
            </header>
            <Reset busy={busy} submit={input => run('auth/reset', input)} />
            <div className="border-t border-[#e6e6e6] pt-4">
              <button
                type="button"
                disabled={busy}
                onClick={() => setScreen('login')}
                className="cursor-pointer text-sm font-medium text-[#1a1a1a] hover:underline disabled:opacity-50"
              >
                Back to sign in
              </button>
            </div>
          </div>
        ) : locked ? (
          <div className="space-y-5">
            <header className="space-y-1.5">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#e5c65c] bg-[#fff9e6] px-2.5 py-0.5 text-[11px] font-medium text-[#6e5000]">
                <LockIcon size={12} />
                Session paused
              </span>
              <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.03em] text-black">
                Workstation locked
              </h1>
              <p className="text-sm text-[#59606a]">Re-enter your password to resume work.</p>
            </header>
            <Credentials key="unlock" locked busy={busy} submit={input => run('auth/unlock', input)} />
            <div className="border-t border-[#e6e6e6] pt-4">
              <button
                type="button"
                disabled={busy}
                onClick={logout}
                className="cursor-pointer text-sm font-medium text-[#59606a] hover:text-black hover:underline disabled:opacity-50"
              >
                Switch employee
              </button>
            </div>
          </div>
        ) : session && screen !== 'login' ? (
          <div className="space-y-5">
            <header className="space-y-1.5">
              <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.03em] text-black">
                Choose your location
              </h1>
              <p className="text-sm text-[#59606a]">Select the laboratory and branch for this session.</p>
            </header>
            <Selection session={session} busy={busy} select={(membershipId, branchId) =>
              void run('context', { membershipId, branchId })} />
            <div className="border-t border-[#e6e6e6] pt-4">
              <button
                type="button"
                disabled={busy}
                onClick={logout}
                className="cursor-pointer text-sm font-medium text-[#59606a] hover:text-black hover:underline disabled:opacity-50"
              >
                Sign out
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            <header className="space-y-1.5">
              <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.03em] text-black">
                Staff sign in
              </h1>
              <p className="text-sm text-[#59606a]">Sign in with your assigned laboratory credentials.</p>
            </header>
            <Credentials key="login" locked={false} busy={busy} submit={input => run('auth/login', input)} />
            <div className="flex items-center justify-between border-t border-[#e6e6e6] pt-4">
              <button
                type="button"
                disabled={busy}
                onClick={() => setScreen('reset')}
                className="cursor-pointer text-sm font-medium text-[#59606a] hover:text-black hover:underline disabled:opacity-50"
              >
                Forgot password?
              </button>
              <a href="/" className="text-xs font-medium text-[#59606a] hover:text-black hover:underline">
                System status
              </a>
            </div>
          </div>
        )}
      </div>
    </AuthSplitLayout>
  );
}
