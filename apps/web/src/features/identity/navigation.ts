import type { MasterAreaId } from '../masters/types';

export type WorkspaceRouteId =
  | 'home'
  | 'dashboard'
  | 'audit'
  | 'jobs'
  | 'backup'
  | 'reception'
  | 'reception-settings'
  | 'patients'
  | 'orders'
  | 'billing'
  | 'specimens'
  | 'worklist'
  | 'clinical-review'
  | 'reports'
  | 'report-history'
  | 'catalog'
  | 'masters'
  | 'masters-parameters'
  | 'masters-references'
  | 'masters-specimens'
  | 'masters-containers'
  | 'masters-rates'
  | 'masters-packages'
  | 'masters-billing-settings'
  | 'masters-turnaround'
  | 'settings'
  | 'settings-billing'
  | 'settings-turnaround'
  | 'administration'
  | 'not-found';

export type NavGroupId = 'overview' | 'operations' | 'laboratory' | 'management' | 'system';

export type NavItemDef = {
  id: WorkspaceRouteId;
  label: string;
  href: string;
  group: NavGroupId;
  match?: ReadonlyArray<WorkspaceRouteId>;
};

export type NavGroupDef = {
  id: NavGroupId;
  label: string | null;
};

export const NAV_GROUPS: ReadonlyArray<NavGroupDef> = [
  { id: 'overview', label: null },
  { id: 'operations', label: 'Daily Operations' },
  { id: 'laboratory', label: 'Laboratory' },
  { id: 'management', label: 'Management' },
  { id: 'system', label: 'System' },
];

export type AccessFlags = {
  branchPermissions: ReadonlyArray<string>;
  orgPermissions: ReadonlyArray<string>;
  clinicalAvailable: boolean;
  canReviewClinical: boolean;
  financeAvailable: boolean;
  backupRead: boolean;
};

export function hasBranchPerm(flags: AccessFlags, code: string) {
  return flags.branchPermissions.includes(code);
}

export function hasOrgPerm(flags: AccessFlags, code: string) {
  return flags.orgPermissions.includes(code);
}

export function hasAnyPerm(flags: AccessFlags, code: string) {
  return hasBranchPerm(flags, code) || hasOrgPerm(flags, code);
}

export function computeAllowedMasterAreas(flags: AccessFlags): MasterAreaId[] {
  const areas: MasterAreaId[] = [];
  if (hasAnyPerm(flags, 'catalog.read')) areas.push('departments', 'tests');
  if (hasOrgPerm(flags, 'catalog.read') && hasOrgPerm(flags, 'catalog.manage')) {
    areas.push('parameters', 'specimens');
  }
  if (hasAnyPerm(flags, 'package.read')) areas.push('packages');
  if (hasAnyPerm(flags, 'price.read')) areas.push('rates');
  if (
    hasAnyPerm(flags, 'discount.read') ||
    hasAnyPerm(flags, 'billing.settings.read') ||
    hasAnyPerm(flags, 'billing.settings.manage')
  ) {
    areas.push('billing-settings');
  }
  if (hasAnyPerm(flags, 'turnaround.read') || hasAnyPerm(flags, 'turnaround.manage')) {
    areas.push('turnaround-time');
  }
  return areas;
}

export function canAccessRoute(route: WorkspaceRouteId, flags: AccessFlags): boolean {
  const canReadDiscount = hasAnyPerm(flags, 'discount.read');
  const canReadBillingSettings =
    hasAnyPerm(flags, 'billing.settings.read') || hasAnyPerm(flags, 'billing.settings.manage');
  const canReadTurnaround =
    hasAnyPerm(flags, 'turnaround.read') || hasAnyPerm(flags, 'turnaround.manage');
  const canAdmin = ['organization.read', 'employee.manage', 'role.manage', 'branch.read'].some(code =>
    hasBranchPerm(flags, code),
  );
  const canPatients = ['patient.read', 'patient.create', 'doctor.manage'].some(code =>
    hasBranchPerm(flags, code),
  );
  const canReception = ['estimate.create', 'estimate.read', 'order.create'].some(code =>
    hasBranchPerm(flags, code),
  );
  const canFinance =
    hasBranchPerm(flags, 'invoice.read') ||
    hasBranchPerm(flags, 'collections.read') ||
    flags.financeAvailable;
  const canWorklist = ['worklist.read', 'patient.read', 'order.read', 'sample.read'].every(code =>
    hasBranchPerm(flags, code),
  );
  const canReports =
    hasBranchPerm(flags, 'report.read') || hasBranchPerm(flags, 'report.template.manage');
  const canCatalog =
    hasBranchPerm(flags, 'catalog.read') ||
    hasOrgPerm(flags, 'catalog.read') ||
    hasOrgPerm(flags, 'catalog.manage');
  const canMasters = computeAllowedMasterAreas(flags).length > 0;
  const canSettings =
    hasBranchPerm(flags, 'organization.read') ||
    hasBranchPerm(flags, 'branch.read') ||
    canReadTurnaround ||
    canReadBillingSettings;

  switch (route) {
    case 'home':
      return true;
    case 'dashboard':
      return (
        ['dashboard.read', 'audit.read', 'jobs.read'].some(code => hasBranchPerm(flags, code)) ||
        flags.backupRead
      );
    case 'audit':
      return hasBranchPerm(flags, 'audit.read');
    case 'jobs':
      return hasBranchPerm(flags, 'jobs.read');
    case 'backup':
      return flags.backupRead;
    case 'reception':
      return canReception;
    case 'reception-settings':
      return canReception && canReadBillingSettings;
    case 'patients':
      return canPatients;
    case 'orders':
      return hasBranchPerm(flags, 'order.read');
    case 'billing':
      return canFinance;
    case 'specimens':
      return hasBranchPerm(flags, 'sample.read');
    case 'worklist':
      return canWorklist;
    case 'clinical-review':
      return flags.clinicalAvailable;
    case 'reports':
    case 'report-history':
      return canReports;
    case 'catalog':
      return canCatalog;
    case 'masters':
      return canMasters;
    case 'masters-parameters':
    case 'masters-references':
    case 'masters-specimens':
    case 'masters-containers':
      return hasOrgPerm(flags, 'catalog.read') && hasOrgPerm(flags, 'catalog.manage');
    case 'masters-rates':
      return hasAnyPerm(flags, 'price.read');
    case 'masters-packages':
      return hasAnyPerm(flags, 'package.read');
    case 'masters-billing-settings':
      return canReadDiscount || canReadBillingSettings;
    case 'masters-turnaround':
    case 'settings-turnaround':
      return canReadTurnaround;
    case 'settings':
      return canSettings;
    case 'settings-billing':
      return canReadBillingSettings;
    case 'administration':
      return canAdmin;
    case 'not-found':
      return false;
  }
}

export function buildNavItems(flags: AccessFlags): NavItemDef[] {
  const candidates: NavItemDef[] = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      href: '/workspace/dashboard',
      group: 'overview',
    },
    {
      id: 'reception',
      label: 'Reception',
      href: '/workspace/reception',
      group: 'operations',
      match: ['reception-settings'],
    },
    {
      id: 'patients',
      label: 'Patients',
      href: '/workspace/patients',
      group: 'operations',
    },
    {
      id: 'orders',
      label: 'Order history',
      href: '/workspace/orders',
      group: 'operations',
    },
    {
      id: 'billing',
      label: 'Billing',
      href: '/workspace/billing',
      group: 'operations',
    },
    {
      id: 'specimens',
      label: 'Specimen tracking',
      href: '/workspace/specimens',
      group: 'laboratory',
    },
    {
      id: 'worklist',
      label: 'Laboratory worklist',
      href: '/workspace/worklist',
      group: 'laboratory',
    },
    {
      id: 'clinical-review',
      label: flags.canReviewClinical ? 'Clinical review' : 'Clinical workflow settings',
      href: '/workspace/clinical-review',
      group: 'laboratory',
    },
    {
      id: 'reports',
      label: 'Reports',
      href: '/workspace/reports',
      group: 'laboratory',
      match: ['report-history'],
    },
    {
      id: 'catalog',
      label: 'Catalog',
      href: '/workspace/catalog',
      group: 'management',
    },
    {
      id: 'masters',
      label: 'Masters',
      href: '/workspace/masters',
      group: 'management',
      match: [
        'masters-parameters',
        'masters-references',
        'masters-specimens',
        'masters-containers',
        'masters-rates',
        'masters-packages',
        'masters-billing-settings',
        'masters-turnaround',
      ],
    },
    {
      id: 'administration',
      label: 'Administration',
      href: '/workspace/employees',
      group: 'management',
    },
    {
      id: 'settings',
      label: 'Settings',
      href: '/workspace/settings',
      group: 'management',
      match: ['settings-billing', 'settings-turnaround'],
    },
    {
      id: 'audit',
      label: 'Audit',
      href: '/workspace/audit',
      group: 'system',
    },
    {
      id: 'jobs',
      label: 'Jobs',
      href: '/workspace/jobs',
      group: 'system',
    },
    {
      id: 'backup',
      label: 'Backup',
      href: '/workspace/backup',
      group: 'system',
    },
  ];
  return candidates.filter(item => canAccessRoute(item.id, flags));
}

export function resolveWorkspaceRoute(slug?: ReadonlyArray<string>): WorkspaceRouteId {
  if (!slug || slug.length === 0) return 'home';
  const path = slug.join('/').toLowerCase();
  switch (path) {
    case 'dashboard': return 'dashboard';
    case 'audit': return 'audit';
    case 'jobs': return 'jobs';
    case 'backup': return 'backup';
    case 'reception': return 'reception';
    case 'reception/settings': return 'reception-settings';
    case 'patients': return 'patients';
    case 'orders': return 'orders';
    case 'billing': return 'billing';
    case 'specimens': return 'specimens';
    case 'worklist':
    case 'results': return 'worklist';
    case 'clinical-review': return 'clinical-review';
    case 'reports': return 'reports';
    case 'reports/history': return 'report-history';
    case 'catalog': return 'catalog';
    case 'masters': return 'masters';
    case 'masters/parameters': return 'masters-parameters';
    case 'masters/references': return 'masters-references';
    case 'masters/specimens': return 'masters-specimens';
    case 'masters/containers': return 'masters-containers';
    case 'masters/rates': return 'masters-rates';
    case 'masters/packages': return 'masters-packages';
    case 'masters/billing-settings': return 'masters-billing-settings';
    case 'masters/turnaround': return 'masters-turnaround';
    case 'settings': return 'settings';
    case 'settings/billing': return 'settings-billing';
    case 'settings/turnaround': return 'settings-turnaround';
    case 'employees':
    case 'administration': return 'administration';
    default: return 'not-found';
  }
}

export function routeToHref(route: WorkspaceRouteId): string {
  switch (route) {
    case 'home': return '/workspace';
    case 'dashboard': return '/workspace/dashboard';
    case 'audit': return '/workspace/audit';
    case 'jobs': return '/workspace/jobs';
    case 'backup': return '/workspace/backup';
    case 'reception': return '/workspace/reception';
    case 'reception-settings': return '/workspace/reception/settings';
    case 'patients': return '/workspace/patients';
    case 'orders': return '/workspace/orders';
    case 'billing': return '/workspace/billing';
    case 'specimens': return '/workspace/specimens';
    case 'worklist': return '/workspace/worklist';
    case 'clinical-review': return '/workspace/clinical-review';
    case 'reports': return '/workspace/reports';
    case 'report-history': return '/workspace/reports/history';
    case 'catalog': return '/workspace/catalog';
    case 'masters': return '/workspace/masters';
    case 'masters-parameters': return '/workspace/masters/parameters';
    case 'masters-references': return '/workspace/masters/references';
    case 'masters-specimens': return '/workspace/masters/specimens';
    case 'masters-containers': return '/workspace/masters/containers';
    case 'masters-rates': return '/workspace/masters/rates';
    case 'masters-packages': return '/workspace/masters/packages';
    case 'masters-billing-settings': return '/workspace/masters/billing-settings';
    case 'masters-turnaround': return '/workspace/masters/turnaround';
    case 'settings': return '/workspace/settings';
    case 'settings-billing': return '/workspace/settings/billing';
    case 'settings-turnaround': return '/workspace/settings/turnaround';
    case 'administration': return '/workspace/employees';
    case 'not-found': return '/workspace';
  }
}

export function routeTitle(route: WorkspaceRouteId, canReviewClinical: boolean): string {
  switch (route) {
    case 'home': return 'Workspace';
    case 'dashboard': return 'Dashboard';
    case 'audit': return 'Audit logs';
    case 'jobs': return 'Report jobs';
    case 'backup': return 'Backup status';
    case 'reception': return 'Reception';
    case 'reception-settings': return 'Estimate settings';
    case 'patients': return 'Patients';
    case 'orders': return 'Order history';
    case 'billing': return 'Billing';
    case 'specimens': return 'Specimen tracking';
    case 'worklist': return 'Laboratory worklist';
    case 'clinical-review': return canReviewClinical ? 'Clinical review' : 'Clinical workflow settings';
    case 'reports': return 'Reports';
    case 'report-history': return 'Report history';
    case 'catalog': return 'Catalog';
    case 'masters': return 'Masters';
    case 'masters-parameters': return 'Parameter Master';
    case 'masters-references': return 'Reference Range Master';
    case 'masters-specimens': return 'Specimen Master';
    case 'masters-containers': return 'Container Master';
    case 'masters-rates': return 'Rate Master';
    case 'masters-packages': return 'Packages & Profiles';
    case 'masters-billing-settings': return 'Billing & Discounts';
    case 'masters-turnaround':
    case 'settings-turnaround': return 'Turnaround settings';
    case 'settings': return 'Settings';
    case 'settings-billing': return 'Billing settings';
    case 'administration': return 'Administration';
    case 'not-found': return 'Page not found';
  }
}
