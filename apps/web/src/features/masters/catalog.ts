import type {
  MasterAreaDefinition,
  MasterAreaId,
  MasterGroupDefinition,
} from './types';

/**
 * Workflow groupings for the eleven ADR-33 Master areas.
 * Used solely to enrich IDs explicitly present in the parent allowlist.
 * Never rendered or disclosed for omitted or unauthorized areas.
 */
export const MASTER_GROUPS: ReadonlyArray<MasterGroupDefinition> = [
  {
    id: 'clinical',
    label: 'Clinical configuration',
    description: 'Laboratory structure, test definitions, parameters, specimens, profiles, and timing metadata.',
  },
  {
    id: 'commercial',
    label: 'Commercial and billing',
    description: 'Isolated rate schedules and billing settings subject to separate financial controls.',
  },
  {
    id: 'operations',
    label: 'Directory and output',
    description: 'Referring doctors and versioned report layout templates.',
  },
  {
    id: 'governance',
    label: 'Access and governance',
    description: 'Role templates, custom roles, employee rules, mandates, and effective access.',
  },
];

export const MASTER_AREA_DEFINITIONS: ReadonlyArray<MasterAreaDefinition> = [
  {
    id: 'departments',
    group: 'clinical',
    title: 'Department Master',
    summary: 'Organization codes, names, lifecycle state, and dependent test references.',
    defaultScope: 'ORGANIZATION',
    searchTerms: ['department', 'dept', 'code', 'section', 'catalog'],
  },
  {
    id: 'tests',
    group: 'clinical',
    title: 'Test Master',
    summary: 'Single or multi-parameter definitions, department linkage, display order, and revision history.',
    defaultScope: 'ORGANIZATION',
    searchTerms: ['test', 'definition', 'panel', 'draft', 'version', 'catalog'],
  },
  {
    id: 'parameters',
    group: 'clinical',
    title: 'Parameter Master',
    summary: 'Optional reusable parameter definitions, units, result kinds, dependencies, range bands, and thresholds.',
    defaultScope: 'ORGANIZATION',
    searchTerms: ['parameter', 'analyte', 'unit', 'range', 'band', 'threshold', 'formula'],
  },
  {
    id: 'specimens',
    group: 'clinical',
    title: 'Specimen Master',
    summary: 'Materials, containers, handling instructions, sharing rules, and routing proposals.',
    defaultScope: 'ORGANIZATION',
    searchTerms: ['specimen', 'sample', 'container', 'tube', 'material', 'routing'],
  },
  {
    id: 'packages',
    group: 'clinical',
    title: 'Package and Profile Master',
    summary: 'Test groupings, pinned component revisions, and overlap choices.',
    defaultScope: 'ORGANIZATION',
    searchTerms: ['package', 'profile', 'bundle', 'component', 'overlap'],
  },
  {
    id: 'turnaround-time',
    group: 'clinical',
    title: 'Turnaround Time',
    summary: 'Timing events, calendars, target metadata, and eligible site variations.',
    defaultScope: 'ORGANIZATION_AND_BRANCH',
    searchTerms: ['turnaround', 'tat', 'calendar', 'clock', 'sla', 'target'],
  },
  {
    id: 'rates',
    group: 'commercial',
    title: 'Rate Master',
    summary: 'Organization schedules, authorized branch variations, categories, and dated test or package entries.',
    defaultScope: 'ORGANIZATION_AND_BRANCH',
    searchTerms: ['rate', 'price', 'schedule', 'tariff', 'category', 'corporate'],
  },
  {
    id: 'billing-settings',
    group: 'commercial',
    title: 'Billing Settings',
    summary: 'Tax classification choices, precision, rounding, discount bounds, and payment method settings.',
    defaultScope: 'ORGANIZATION_AND_BRANCH',
    searchTerms: ['billing', 'tax', 'rounding', 'discount', 'payment', 'currency'],
  },
  {
    id: 'doctors',
    group: 'operations',
    title: 'Doctor Master',
    summary: 'Referring doctor identities, contact records, and availability status.',
    defaultScope: 'ORGANIZATION',
    searchTerms: ['doctor', 'referring', 'clinician', 'contact'],
  },
  {
    id: 'report-templates',
    group: 'operations',
    title: 'Report Template Master',
    summary: 'Approved layouts, section ordering, presentation assets, and branch variants.',
    defaultScope: 'ORGANIZATION_AND_BRANCH',
    searchTerms: ['report', 'template', 'letterhead', 'layout', 'pdf', 'margin'],
  },
  {
    id: 'roles-permissions',
    group: 'governance',
    title: 'Roles and Permissions',
    summary: 'Role templates, custom roles, employee rules, delegation mandates, effective access, and history.',
    defaultScope: 'ORGANIZATION_AND_BRANCH',
    searchTerms: ['role', 'permission', 'mandate', 'access', 'governance', 'employee'],
  },
];

export const MASTER_AREA_BY_ID: ReadonlyMap<MasterAreaId, MasterAreaDefinition> = new Map(
  MASTER_AREA_DEFINITIONS.map(def => [def.id, def]),
);

export const MASTER_GROUP_BY_ID = new Map(MASTER_GROUPS.map(g => [g.id, g]));
