'use client';

import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { AccessError, command, current, workspace, type Command, type Session } from '@/lib/api/session';
import { Alert, Button, EmptyState, LoadingState } from '@/components/ui';
import { AlertTriangleIcon, ArrowRightIcon, LockIcon } from '@/components/pilot/icons';
import { Credentials, Reset } from './credentials';
import { Selection } from './selection';
import { AuthSplitLayout } from './auth-layout';
import { AppShell } from './app-shell';
import {
  buildNavItems,
  canAccessRoute,
  computeAllowedMasterAreas,
  NAV_GROUPS,
  resolveWorkspaceRoute,
  routeTitle,
  routeToHref,
  type AccessFlags,
  type WorkspaceRouteId,
} from './navigation';
import { Patients, type PatientChoice } from '../patient/patients';
import { Reception } from '../reception/reception';
import { Catalog } from '../catalog/catalog';
import { ParameterMaster } from '../catalog/drafts/parameter-master';
import { ReferenceRangeMaster } from '../catalog/drafts/reference-master';
import { SpecimenMaster } from '../catalog/drafts/specimen-master';
import { ContainerMaster } from '../catalog/drafts/container-master';
import { TurnaroundSettings } from '../catalog/turnaround-settings';
import { MastersWorkspace } from '../masters/masters-workspace';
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

function slugFromPathname(pathname: string | null, fallback?: ReadonlyArray<string>): string[] {
  if (pathname && pathname.startsWith('/workspace')) {
    const rest = pathname.slice('/workspace'.length).split('/').filter(Boolean);
    return rest;
  }
  return fallback ? [...fallback] : [];
}

function Branch({
  session,
  initialSlug,
  onLock,
  onLogout,
  onSwitchEmployee,
  onChange,
  onSessionUpdate,
}: {
  session: Session;
  initialSlug?: ReadonlyArray<string>;
  onLock: () => void;
  onLogout: () => void;
  onSwitchEmployee: () => void;
  onChange: () => void;
  onSessionUpdate: (next: Session) => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const route = resolveWorkspaceRoute(slugFromPathname(pathname, initialSlug));

  // Ensure authenticated sessions opened from /login replace history with /workspace
  // so Browser Back returns to Workspace Home rather than /login.
  useEffect(() => {
    if (pathname === '/login') {
      router.replace('/workspace');
    }
  }, [pathname, router]);

  const [packageTab, setPackageTab] = useState<'packages' | 'profiles'>('packages');
  const [billingTab, setBillingTab] = useState<'discounts' | 'settings'>('discounts');
  const [section, setSection] = useState<Section>();
  // In-memory one-time cross-module handoff context only (never stored in URL or browser storage).
  const [handoff, setHandoff] = useState<{
    patient?: PatientChoice;
    orderId?: string;
    estimateId?: string;
    invoiceId?: string;
    specimenOrderId?: string;
    worklistSample?: string;
    reportPatientNumber?: string;
  }>({});
  // Separate consumed key ensures clearing handoff after mount doesn't remount the active module.
  const [handoffNonce, setHandoffNonce] = useState(0);

  useEffect(() => {
    setHandoff({});
    setHandoffNonce(0);
  }, [session.branchId, session.membershipId]);

  const scope = session.scopes.find(
    s => s.branchId === session.branchId && s.membershipId === session.membershipId,
  );
  const hasPerm = (code: string) =>
    Boolean(scope && (scope.permissions.includes(code) || (scope.organizationPermissions ?? []).includes(code)));
  const hasOrg = (code: string) => Boolean(scope && (scope.organizationPermissions ?? []).includes(code));
  const hasBranch = (code: string) => Boolean(scope && scope.permissions.includes(code));

  const canReviewClinical =
    ['result.read', 'patient.read', 'order.read', 'sample.read'].every(hasBranch) &&
    ['result.verify', 'report.authorize', 'result.acknowledge'].some(hasBranch);

  const clinicalAvailability = useQuery({
    queryKey: ['synthetic-clinical-availability', scope?.branchId, session.contextRevision],
    enabled: canReviewClinical || hasBranch('organization.manage') || hasBranch('branch.manage'),
    retry: false,
    gcTime: 0,
    queryFn: async ({ signal }) =>
      z.object({ available: z.boolean() }).parse(
        await getJson('clinical-review/availability', session.contextRevision, signal),
      ).available,
  });

  const canViewFinance = hasBranch('invoice.read') || hasBranch('collections.read');
  const financeAvailability = useQuery({
    queryKey: ['synthetic-finance-availability', scope?.branchId, session.contextRevision],
    enabled: !canViewFinance && hasBranch('estimate.read'),
    retry: false,
    queryFn: async ({ signal }) =>
      z.object({ available: z.boolean() }).parse(
        await getJson('billing/synthetic/availability', session.contextRevision, signal),
      ).available,
  });

  const result = useQuery({
    queryKey: [
      'workspace',
      session.userId,
      scope?.organizationId,
      scope?.branchId,
      scope?.authorizationVersion,
      session.contextRevision,
    ],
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

  const accessFlags: AccessFlags = {
    branchPermissions: scope?.permissions ?? [],
    orgPermissions: scope?.organizationPermissions ?? [],
    clinicalAvailable: Boolean(clinicalAvailability.data),
    canReviewClinical,
    financeAvailable: Boolean(financeAvailability.data),
    backupRead: hasOrg('backup.read'),
  };

  const navItems = buildNavItems(accessFlags);
  const allowedMasterAreas = computeAllowedMasterAreas(accessFlags);
  const canReadDiscount = hasPerm('discount.read');
  const canReadBillingSettings = hasPerm('billing.settings.read') || hasPerm('billing.settings.manage');
  const canReadTurnaround = hasPerm('turnaround.read') || hasPerm('turnaround.manage');

  function navigate(target: WorkspaceRouteId, keepHandoff = false) {
    if (target === route) return;
    if (!window.dispatchEvent(new Event('staff-exit', { cancelable: true }))) return;
    if (!keepHandoff) setHandoff({});
    router.push(routeToHref(target));
  }

  function handoffTo(target: WorkspaceRouteId, next: typeof handoff) {
    if (!window.dispatchEvent(new Event('staff-exit', { cancelable: true }))) return;
    setHandoff(next);
    setHandoffNonce(n => n + 1);
    router.push(routeToHref(target));
  }

  function handleChangeLocation() {
    if (!window.dispatchEvent(new Event('staff-exit', { cancelable: true }))) return;
    setHandoff({});
    onChange();
  }

  function handleLock() {
    if (!window.dispatchEvent(new Event('staff-exit', { cancelable: true }))) return;
    onLock();
  }

  function handleSwitchEmployee() {
    if (!window.dispatchEvent(new Event('staff-exit', { cancelable: true }))) return;
    setHandoff({});
    onSwitchEmployee();
  }

  function handleLogout() {
    if (!window.dispatchEvent(new Event('staff-exit', { cancelable: true }))) return;
    setHandoff({});
    onLogout();
  }

  if (result.isPending) {
    return (
      <div className="lb-shell flex min-h-screen items-center justify-center bg-[#fafafa] p-6">
        <LoadingState label="Checking branch access…" />
      </div>
    );
  }

  if (!scope || result.isError || result.data.branchId !== scope.branchId) {
    return (
      <div className="lb-shell flex min-h-screen items-center justify-center bg-[#fafafa] p-6">
        <section className="w-full max-w-md space-y-4 rounded-[12px] border border-[#e6e6e6] bg-white p-6">
          <h1 className="text-xl font-semibold text-black">Access unavailable</h1>
          <Alert tone="danger" role="alert" icon={<AlertTriangleIcon size={15} />}>
            {failure(result.error)}
          </Alert>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" size="sm" onClick={() => location.reload()}>
              Refresh session
            </Button>
            {session.scopes.length > 1 && (
              <Button variant="secondary" size="sm" onClick={onChange}>
                Choose another branch
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={onLogout}>
              Sign out
            </Button>
          </div>
        </section>
      </div>
    );
  }

  const branchReadyForClinical =
    route !== 'clinical-review' || !clinicalAvailability.isPending;
  const routeAllowed =
    route === 'home' ||
    (route !== 'not-found' &&
      (canAccessRoute(route, accessFlags) ||
        (route === 'clinical-review' && clinicalAvailability.isPending) ||
        (route === 'billing' && financeAvailability.isPending)));

  const mfaSafeKey = `${scope.membershipId}:${scope.branchId}`;
  const closeToHome = () => navigate('home');

  function renderContent() {
    if (route === 'not-found') {
      return (
        <EmptyState
          title="Page not found"
          description="The requested workspace route does not exist."
          action={
            <Button variant="primary" size="sm" onClick={closeToHome}>
              Return to workspace
            </Button>
          }
        />
      );
    }

    if (!routeAllowed) {
      return (
        <section className="max-w-lg space-y-4 rounded-[12px] border border-[#e6e6e6] bg-white p-6">
          <h2 className="text-lg font-semibold text-black">Access denied</h2>
          <Alert tone="danger" role="alert" icon={<AlertTriangleIcon size={15} />}>
            You do not have permission to open this workspace in {result.data!.branchName}.
          </Alert>
          <Button variant="secondary" size="sm" onClick={closeToHome}>
            Return to workspace
          </Button>
        </section>
      );
    }

    switch (route) {
      case 'orders':
        return (
          <SyntheticOrders
            key={scope!.branchId}
            revision={session.contextRevision}
            permissions={scope!.permissions}
            close={closeToHome}
            onSessionUpdate={onSessionUpdate}
            onOpenBilling={(orderId, invoiceId) =>
              handoffTo('billing', { orderId, invoiceId: invoiceId ?? undefined })
            }
            onOpenSpecimens={orderId =>
              handoffTo('specimens', { specimenOrderId: orderId })
            }
          />
        );
      case 'specimens':
        return (
          <SyntheticSpecimens
            key={`${scope!.branchId}:${handoffNonce}`}
            revision={session.contextRevision}
            permissions={scope!.permissions}
            close={closeToHome}
            onSessionUpdate={onSessionUpdate}
            initialOrder={handoff.specimenOrderId}
            onOpenWorklist={hasBranch('result.read')?sample=>handoffTo('worklist',{worklistSample:sample}):undefined}
            onInitialOrderConsumed={() =>
              setHandoff(prev => (prev.specimenOrderId ? { ...prev, specimenOrderId: undefined } : prev))
            }
          />
        );
      case 'billing':
        return (
          <FinancialWorkspace
            key={`${scope!.branchId}:${handoffNonce}`}
            revision={session.contextRevision}
            permissions={scope!.permissions}
            close={closeToHome}
            onSessionUpdate={onSessionUpdate}
            initialOrder={handoff.orderId}
            initialEstimate={handoff.estimateId}
            initialInvoice={handoff.invoiceId}
            onHandoffConsumed={() =>
              setHandoff(prev =>
                prev.orderId || prev.estimateId || prev.invoiceId
                  ? { ...prev, orderId: undefined, estimateId: undefined, invoiceId: undefined }
                  : prev,
              )
            }
          />
        );
      case 'reception-settings':
        return (
          <div className="space-y-4">
            <Button variant="ghost" size="sm" onClick={() => navigate('reception')}>
              ← Back to Reception
            </Button>
            <BillingSettings
              key={mfaSafeKey}
              branchId={scope!.branchId}
              branchName={scope!.branchName}
              revision={session.contextRevision}
              canManageOrg={hasOrg('billing.settings.manage')}
              canManageBranch={hasBranch('billing.settings.manage')}
              onSessionUpdate={onSessionUpdate}
              onAccessLoss={() => location.reload()}
            />
          </div>
        );
      case 'reception':
        return (
          <Reception
            key={`${session.contextRevision}:${handoffNonce}`}
            revision={session.contextRevision}
            permissions={scope!.permissions}
            close={closeToHome}
            openSettings={canReadBillingSettings ? () => navigate('reception-settings') : undefined}
            initialPatient={handoff.patient}
            onInitialPatientConsumed={() =>
              setHandoff(prev => (prev.patient ? { ...prev, patient: undefined } : prev))
            }
            onOpenBilling={
              canAccessRoute('billing', accessFlags)
                ? ctx =>
                    handoffTo('billing', {
                      orderId: ctx.orderId,
                      estimateId: ctx.estimateId,
                      invoiceId: ctx.invoiceId,
                    })
                : undefined
            }
            onOpenSpecimens={
              canAccessRoute('specimens', accessFlags)
                ? orderId => handoffTo('specimens', { specimenOrderId: orderId })
                : undefined
            }
            onOpenOrders={
              canAccessRoute('orders', accessFlags)
                ? () => navigate('orders')
                : undefined
            }
          />
        );
      case 'patients':
        return (
          <Patients
            key={session.contextRevision}
            permissions={scope!.permissions}
            onStartBooking={
              canAccessRoute('reception', accessFlags)
                ? chosen => handoffTo('reception', { patient: chosen })
                : undefined
            }
            revision={session.contextRevision}
            close={closeToHome}
          />
        );
      case 'worklist':
        return (
          <ManualResults
            key={session.contextRevision+':'+handoffNonce}
            context={session.contextRevision}
            canRead={hasBranch('result.read')}
            canEnter={hasBranch('result.enter')}
            initialSample={handoff.worklistSample}
            onInitialSampleConsumed={()=>setHandoff(prev=>prev.worklistSample?{...prev,worklistSample:undefined}:prev)}
            close={closeToHome}
          />
        );
      case 'clinical-review':
        if (!branchReadyForClinical) return <LoadingState label="Checking clinical review access…" />;
        return (
          <ClinicalReview
            context={session.contextRevision}
            canReview={canReviewClinical}
            canManageDefault={hasBranch('organization.manage')}
            canManageBranch={hasBranch('branch.manage')}
            onOpenReports={hasBranch('report.release')?patientNumber=>handoffTo('reports',{reportPatientNumber:patientNumber}):undefined}
            onSessionUpdate={onSessionUpdate}
            close={closeToHome}
          />
        );
      case 'reports':
      case 'report-history':
        return (
          <Reports
            key={`${mfaSafeKey}:${route}:${handoffNonce}`}
            context={session.contextRevision}
            permissions={scope!.permissions}
            startInHistory={route === 'report-history'}
            initialSearch={handoff.reportPatientNumber}
            onInitialSearchConsumed={()=>setHandoff(prev=>prev.reportPatientNumber?{...prev,reportPatientNumber:undefined}:prev)}
            close={closeToHome}
            onSessionUpdate={(next, history) => {
              onSessionUpdate(next);
              if (history && route !== 'report-history') router.replace('/workspace/reports/history');
            }}
          />
        );
      case 'dashboard':
      case 'audit':
      case 'jobs':
      case 'backup': {
        const initialTab =
          route === 'audit' ? 'Audit' : route === 'jobs' ? 'Jobs' : route === 'backup' ? 'Backup' : 'Daily';
        return (
          <Dashboard
            key={scope!.branchId}
            branch={scope!.branchName}
            context={session.contextRevision}
            permissions={scope!.permissions}
            backup={hasOrg('backup.read')}
            initialTab={initialTab}
            onTabChange={nextTab => {
              const target: WorkspaceRouteId =
                nextTab === 'Audit'
                  ? 'audit'
                  : nextTab === 'Jobs'
                    ? 'jobs'
                    : nextTab === 'Backup'
                      ? 'backup'
                      : 'dashboard';
              if (target !== route) navigate(target);
            }}
            onSessionUpdate={onSessionUpdate}
            close={closeToHome}
            open={task => {
              if (task === 'samples') navigate('specimens');
              if (task === 'work') navigate('worklist');
              if (task === 'reports') navigate('report-history');
            }}
          />
        );
      }
      case 'catalog':
        return (
          <Catalog
            key={session.contextRevision}
            initialTab="departments"
            permissions={scope!.permissions}
            organizationPermissions={scope!.organizationPermissions ?? []}
            revision={session.contextRevision}
            close={closeToHome}
          />
        );
      case 'masters':
        return (
          <div className="space-y-4">
            <MastersWorkspace
              key={session.contextRevision}
              status="ready"
              context={{
                organizationId: scope!.organizationId,
                organizationName: scope!.organizationName,
                branchId: scope!.branchId,
                branchName: scope!.branchName,
                contextRevision: session.contextRevision,
                authorityVersion: scope!.authorizationVersion,
              }}
              allowedAreaIds={allowedMasterAreas}
              onSelectArea={area => {
                if (area === 'departments' || area === 'tests') navigate('catalog');
                else if (area === 'parameters') navigate('masters-parameters');
                else if (area === 'specimens') navigate('masters-specimens');
                else if (area === 'rates') navigate('masters-rates');
                else if (area === 'packages') {
                  setPackageTab('packages');
                  navigate('masters-packages');
                } else if (area === 'billing-settings') {
                  setBillingTab(canReadDiscount ? 'discounts' : 'settings');
                  navigate('masters-billing-settings');
                } else if (area === 'turnaround-time') {
                  navigate('masters-turnaround');
                }
              }}
            />
          </div>
        );
      case 'masters-parameters':
      case 'masters-references':
        return (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2 border-b border-[#e6e6e6] pb-2">
              <Button
                variant={route === 'masters-parameters' ? 'primary' : 'ghost'}
                size="sm"
                onClick={() => navigate('masters-parameters')}
              >
                Parameters
              </Button>
              <Button
                variant={route === 'masters-references' ? 'primary' : 'ghost'}
                size="sm"
                onClick={() => navigate('masters-references')}
              >
                Reference Ranges
              </Button>
            </div>
            {route === 'masters-parameters' ? (
              <ParameterMaster
                key={session.contextRevision}
                revision={session.contextRevision}
                onClose={() => navigate('masters')}
              />
            ) : (
              <ReferenceRangeMaster
                key={session.contextRevision}
                revision={session.contextRevision}
                onClose={() => navigate('masters')}
              />
            )}
          </div>
        );
      case 'masters-specimens':
      case 'masters-containers':
        return (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2 border-b border-[#e6e6e6] pb-2">
              <Button
                variant={route === 'masters-specimens' ? 'primary' : 'ghost'}
                size="sm"
                onClick={() => navigate('masters-specimens')}
              >
                Specimens
              </Button>
              <Button
                variant={route === 'masters-containers' ? 'primary' : 'ghost'}
                size="sm"
                onClick={() => navigate('masters-containers')}
              >
                Containers
              </Button>
            </div>
            {route === 'masters-specimens' ? (
              <SpecimenMaster
                key={session.contextRevision}
                revision={session.contextRevision}
                onClose={() => navigate('masters')}
              />
            ) : (
              <ContainerMaster
                key={session.contextRevision}
                revision={session.contextRevision}
                onClose={() => navigate('masters')}
              />
            )}
          </div>
        );
      case 'masters-rates':
        return (
          <div className="space-y-4">
            <Button variant="ghost" size="sm" onClick={() => navigate('masters')}>
              ← Masters
            </Button>
            <LivePriceMaster
              key={session.contextRevision}
              organizationName={scope!.organizationName}
              branchId={scope!.branchId}
              branchName={scope!.branchName}
              revision={session.contextRevision}
              canManageOrg={hasOrg('price.manage')}
              canManageBranch={hasBranch('price.manage')}
              canReadPackages={hasPerm('package.read')}
              onAccessLoss={() => location.reload()}
            />
          </div>
        );
      case 'masters-packages':
        return (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-3 border-b border-[#e6e6e6] pb-2">
              <Button variant="ghost" size="sm" onClick={() => navigate('masters')}>
                ← Masters
              </Button>
              <Button
                variant={packageTab === 'packages' ? 'primary' : 'ghost'}
                size="sm"
                onClick={() => setPackageTab('packages')}
              >
                Commercial Packages
              </Button>
              <Button
                variant={packageTab === 'profiles' ? 'primary' : 'ghost'}
                size="sm"
                onClick={() => setPackageTab('profiles')}
              >
                Clinical Profiles
              </Button>
            </div>
            {packageTab === 'packages' ? (
              <LivePackageMaster
                key={session.contextRevision}
                organizationName={scope!.organizationName}
                revision={session.contextRevision}
                canManageOrg={hasOrg('package.manage')}
                canReadPrices={hasPerm('price.read')}
                onAccessLoss={() => location.reload()}
              />
            ) : (
              <ClinicalProfileMaster
                key={session.contextRevision}
                revision={session.contextRevision}
                canManageOrg={hasOrg('package.manage')}
                onAccessLoss={() => location.reload()}
              />
            )}
          </div>
        );
      case 'masters-billing-settings':
        return (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-3 border-b border-[#e6e6e6] pb-2">
              <Button variant="ghost" size="sm" onClick={() => navigate('masters')}>
                ← Masters
              </Button>
              {canReadDiscount && (
                <Button
                  variant={billingTab === 'discounts' ? 'primary' : 'ghost'}
                  size="sm"
                  onClick={() => setBillingTab('discounts')}
                >
                  Discount Master
                </Button>
              )}
              {canReadBillingSettings && (
                <Button
                  variant={billingTab === 'settings' ? 'primary' : 'ghost'}
                  size="sm"
                  onClick={() => setBillingTab('settings')}
                >
                  Billing Settings
                </Button>
              )}
            </div>
            {(billingTab === 'settings' || !canReadDiscount) && canReadBillingSettings ? (
              <BillingSettings
                key={mfaSafeKey}
                branchId={scope!.branchId}
                branchName={scope!.branchName}
                revision={session.contextRevision}
                canManageOrg={hasOrg('billing.settings.manage')}
                canManageBranch={hasBranch('billing.settings.manage')}
                onSessionUpdate={onSessionUpdate}
                onAccessLoss={() => location.reload()}
              />
            ) : (
              <LiveDiscountMaster
                key={session.contextRevision}
                organizationName={scope!.organizationName}
                branchId={scope!.branchId}
                branchName={scope!.branchName}
                revision={session.contextRevision}
                canManageOrg={hasOrg('discount.manage')}
                canManageBranch={hasBranch('discount.manage')}
                onAccessLoss={() => location.reload()}
              />
            )}
          </div>
        );
      case 'masters-turnaround':
      case 'settings-turnaround':
        return (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {route === 'masters-turnaround' && (
                <Button variant="ghost" size="sm" onClick={() => navigate('masters')}>
                  ← Masters
                </Button>
              )}
              <Button variant="ghost" size="sm" onClick={() => navigate('settings')}>
                ← Settings
              </Button>
            </div>
            <TurnaroundSettings
              key={session.contextRevision}
              branchId={scope!.branchId}
              branchName={scope!.branchName}
              revision={session.contextRevision}
              canManageOrg={hasOrg('turnaround.manage')}
              canManageBranch={hasBranch('turnaround.manage')}
              onAccessLoss={() => location.reload()}
            />
          </div>
        );
      case 'settings-billing':
        return (
          <div className="space-y-4">
            <Button variant="ghost" size="sm" onClick={() => navigate('settings')}>
              ← Settings
            </Button>
            <BillingSettings
              key={mfaSafeKey}
              branchId={scope!.branchId}
              branchName={scope!.branchName}
              revision={session.contextRevision}
              canManageOrg={hasOrg('billing.settings.manage')}
              canManageBranch={hasBranch('billing.settings.manage')}
              onSessionUpdate={onSessionUpdate}
              onAccessLoss={() => location.reload()}
            />
          </div>
        );
      case 'settings':
        return (
          <section className="space-y-5">
            <div>
              <h2 className="text-xl font-semibold tracking-[-0.02em] text-black">Settings</h2>
              <p className="text-sm text-[#59606a]">
                Configure laboratory defaults, branch overrides, turnaround rules and billing metadata.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {hasBranch('organization.read') && (
                <button
                  type="button"
                  data-lb-control="true"
                  onClick={() => {
                    setSection('organization');
                    navigate('administration');
                  }}
                  className="flex cursor-pointer items-center justify-between rounded-[12px] border border-[#e6e6e6] bg-white px-4 py-3.5 text-left transition-colors hover:border-[#d0d0d0] hover:bg-[#fafafa] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
                >
                  <div>
                    <p className="text-sm font-semibold text-black">Laboratory settings</p>
                    <p className="text-xs text-[#59606a]">Profile, branding, mobile policy, numbering</p>
                  </div>
                  <ArrowRightIcon size={15} className="shrink-0 text-[#59606a]" />
                </button>
              )}
              {hasBranch('branch.read') && (
                <button
                  type="button"
                  data-lb-control="true"
                  onClick={() => {
                    setSection('branches');
                    navigate('administration');
                  }}
                  className="flex cursor-pointer items-center justify-between rounded-[12px] border border-[#e6e6e6] bg-white px-4 py-3.5 text-left transition-colors hover:border-[#d0d0d0] hover:bg-[#fafafa] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
                >
                  <div>
                    <p className="text-sm font-semibold text-black">Branch settings</p>
                    <p className="text-xs text-[#59606a]">Active branch details and site overrides</p>
                  </div>
                  <ArrowRightIcon size={15} className="shrink-0 text-[#59606a]" />
                </button>
              )}
              {canReadTurnaround && (
                <button
                  type="button"
                  data-lb-control="true"
                  onClick={() => navigate('settings-turnaround')}
                  className="flex cursor-pointer items-center justify-between rounded-[12px] border border-[#e6e6e6] bg-white px-4 py-3.5 text-left transition-colors hover:border-[#d0d0d0] hover:bg-[#fafafa] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
                >
                  <div>
                    <p className="text-sm font-semibold text-black">Turnaround settings</p>
                    <p className="text-xs text-[#59606a]">Organization defaults and branch targets</p>
                  </div>
                  <ArrowRightIcon size={15} className="shrink-0 text-[#59606a]" />
                </button>
              )}
              {canReadBillingSettings && (
                <button
                  type="button"
                  data-lb-control="true"
                  onClick={() => {
                    setBillingTab('settings');
                    navigate('settings-billing');
                  }}
                  className="flex cursor-pointer items-center justify-between rounded-[12px] border border-[#e6e6e6] bg-white px-4 py-3.5 text-left transition-colors hover:border-[#d0d0d0] hover:bg-[#fafafa] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
                >
                  <div>
                    <p className="text-sm font-semibold text-black">Billing settings</p>
                    <p className="text-xs text-[#59606a]">Currency, payment methods, estimate metadata</p>
                  </div>
                  <ArrowRightIcon size={15} className="shrink-0 text-[#59606a]" />
                </button>
              )}
              {clinicalAvailability.data && (
                <button
                  type="button"
                  data-lb-control="true"
                  onClick={() => navigate('clinical-review')}
                  className="flex cursor-pointer items-center justify-between rounded-[12px] border border-[#e6e6e6] bg-white px-4 py-3.5 text-left transition-colors hover:border-[#d0d0d0] hover:bg-[#fafafa] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
                >
                  <div>
                    <p className="text-sm font-semibold text-black">Clinical workflow settings</p>
                    <p className="text-xs text-[#59606a]">Review model and critical communication rules</p>
                  </div>
                  <ArrowRightIcon size={15} className="shrink-0 text-[#59606a]" />
                </button>
              )}
            </div>
          </section>
        );
      case 'administration':
        return (
          <Administration
            scope={scope!}
            revision={session.contextRevision}
            selected={section}
            setSection={setSection}
            onSessionUpdate={onSessionUpdate}
            close={closeToHome}
          />
        );
      case 'home':
      default:
        return (
          <section className="space-y-5">
            <div className="space-y-1">
              <h2 className="text-xl font-semibold tracking-[-0.02em] text-black">
                Workspace
              </h2>
              <p className="text-sm text-[#59606a]">
                {scope!.organizationName} · {result.data!.branchName}
              </p>
            </div>
            {navItems.length === 0 ? (
              <EmptyState
                title="No modules assigned"
                description="Your account has access to this branch, but no operational modules are currently granted."
              />
            ) : (
              <div className="space-y-4 rounded-[12px] border border-[#e6e6e6] bg-white p-5">
                <p className="text-sm text-[#1a1a1a]">
                  Choose a workspace from the navigation sidebar to begin work. Only modules
                  permitted for <strong>{result.data!.branchName}</strong> are shown.
                </p>
                <div className="flex flex-wrap gap-2">
                  {NAV_GROUPS.map(group => {
                    const count = navItems.filter(item => item.group === group.id).length;
                    if (count === 0) return null;
                    return (
                      <span
                        key={group.id}
                        className="inline-flex items-center gap-1.5 rounded-full border border-[#e6e6e6] bg-[#fafafa] px-3 py-1 text-xs text-[#59606a]"
                      >
                        <span className="font-medium text-[#111111]">
                          {group.label ?? 'Overview'}
                        </span>
                        <span className="lb-tabular">{count}</span>
                      </span>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        );
    }
  }

  return (
    <AppShell
      organizationName={scope.organizationName}
      branchName={result.data.branchName}
      displayName={scope.displayName}
      activeTitle={routeTitle(route, canReviewClinical)}
      activeRoute={route}
      navItems={navItems}
      canSwitchLocation={session.scopes.length > 1}
      onNavigate={navigate}
      onChangeLocation={handleChangeLocation}
      onLock={handleLock}
      onSwitchEmployee={handleSwitchEmployee}
      onLogout={handleLogout}
    >
      {renderContent()}
    </AppShell>
  );
}

export function Workstation({ initialSlug }: { initialSlug?: ReadonlyArray<string> }) {
  const client = useQueryClient();
  const [screen, setScreen] = useState<'auto' | 'reset' | 'lock' | 'choose' | 'login'>('auto');
  const [notice, setNotice] = useState('');
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => current(signal),
    enabled: screen === 'auto',
    gcTime: 0,
    refetchOnReconnect: false,
  });
  const session = query.data;
  const locked =
    screen === 'lock' ||
    (screen === 'auto' && query.error instanceof AccessError && query.error.status === 423);

  const action = useMutation({
    mutationFn: ({ path, input }: { path: Command; input: object }) =>
      command(path, input, session?.contextRevision),
    gcTime: 0,
    onSuccess: async (next, { path }) => {
      await client.cancelQueries();
      client.clear();
      if (next) client.setQueryData(key, next);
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
    try {
      await action.mutateAsync({ path, input });
    } catch {
      /* displayed by onError */
    } finally {
      action.reset();
    }
  }

  const endSession = (message = '') => {
    if (window.dispatchEvent(new Event('staff-exit', { cancelable: true }))) {
      void run('auth/logout').then(() => {
        if (message) setNotice(message);
      });
    }
  };
  const logout = () => endSession('');
  const switchEmployee = () => endSession('Signed out. Enter another employee’s credentials to continue.');
  const busy = action.isPending;

  if (screen === 'auto' && query.isPending) {
    return (
      <AuthSplitLayout>
        <div className="flex justify-center py-8">
          <LoadingState label="Checking session…" />
        </div>
      </AuthSplitLayout>
    );
  }

  if (
    screen === 'auto' &&
    !locked &&
    query.error &&
    (!(query.error instanceof AccessError) || query.error.status !== 401)
  ) {
    return (
      <AuthSplitLayout>
        <div className="space-y-4">
          <Alert tone="danger" role="alert" icon={<AlertTriangleIcon size={15} />}>
            Cannot verify your session.
          </Alert>
          <Button variant="primary" size="lg" className="w-full" onClick={() => location.reload()}>
            Retry
          </Button>
        </div>
      </AuthSplitLayout>
    );
  }

  if (session && screen === 'auto' && !locked && session.branchId) {
    return (
      <div>
        {notice && (
          <div className="border-b border-[#e6e6e6] bg-white px-4 py-2 sm:px-6">
            <Alert tone="info" role="status">
              {notice}
            </Alert>
          </div>
        )}
        <Branch
          key={`${session.membershipId}:${session.branchId}`}
          session={session}
          initialSlug={initialSlug}
          onLock={() => void run('auth/lock')}
          onLogout={logout}
          onSwitchEmployee={switchEmployee}
          onChange={() => setScreen('choose')}
          onSessionUpdate={next => client.setQueryData(key, next)}
        />
      </div>
    );
  }

  return (
    <AuthSplitLayout>
      <div className="space-y-6">
        {notice && (
          <Alert tone="warning" role="status" icon={<AlertTriangleIcon size={15} />}>
            {notice}
          </Alert>
        )}
        {screen === 'reset' ? (
          <div className="space-y-5">
            <header className="space-y-1.5">
              <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.03em] text-black">
                Reset password
              </h1>
              <p className="text-sm text-[#59606a]">
                Use your private recovery code or contact your identity operator.
              </p>
            </header>
            <Reset busy={busy} submit={input => run('auth/reset', input)} />
            <div className="border-t border-[#e6e6e6] pt-4">
              <button
                type="button"
                data-lb-control="true"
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
                data-lb-control="true"
                disabled={busy}
                onClick={switchEmployee}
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
              <p className="text-sm text-[#59606a]">
                Select the laboratory and branch for this session.
              </p>
            </header>
            <Selection
              session={session}
              busy={busy}
              select={(membershipId, branchId) => void run('context', { membershipId, branchId })}
            />
            <div className="border-t border-[#e6e6e6] pt-4">
              <button
                type="button"
                data-lb-control="true"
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
              <p className="text-sm text-[#59606a]">
                Sign in with your assigned laboratory credentials.
              </p>
            </header>
            <Credentials key="login" locked={false} busy={busy} submit={input => run('auth/login', input)} />
            <div className="flex items-center justify-between border-t border-[#e6e6e6] pt-4">
              <button
                type="button"
                data-lb-control="true"
                disabled={busy}
                onClick={() => setScreen('reset')}
                className="cursor-pointer text-sm font-medium text-[#59606a] hover:text-black hover:underline disabled:opacity-50"
              >
                Forgot password?
              </button>
              <a
                href="/"
                data-lb-control="true"
                className="text-xs font-medium text-[#59606a] hover:text-black hover:underline"
              >
                System status
              </a>
            </div>
          </div>
        )}
      </div>
    </AuthSplitLayout>
  );
}
