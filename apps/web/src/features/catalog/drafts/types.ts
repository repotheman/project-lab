/**
 * Private clinical draft contracts mirroring:
 * - backend/src/main/java/com/labbuddy/catalog/dto/DraftData.java
 * - backend/src/main/java/com/labbuddy/catalog/dto/request/CreateClinicalDraftRequest.java
 * - backend/src/main/java/com/labbuddy/catalog/dto/response/ClinicalDraftResponse.java
 *
 * All data is unapproved draft configuration, unavailable for clinical use.
 */

export type ParameterKind = 'NUMERIC' | 'QUALITATIVE' | 'DESCRIPTIVE';

export interface DraftUnit {
  code: string;
  label: string;
}

export interface DraftRange {
  criteria: string;
  display: string;
  /** Exact plain decimal string when supplied; never parsed as float. */
  lower: string | null;
  includeLower: boolean | null;
  /** Exact plain decimal string when supplied; never parsed as float. */
  upper: string | null;
  includeUpper: boolean | null;
  purpose?: 'REFERENCE' | 'CRITICAL' | null;
  applicability?: { sex: string | null; ageUnit: string | null; minAge: string | null; maxAge: string | null } | null;
  criticalReviewNote: string | null;
}

export interface DraftParameter {
  code: string;
  label: string;
  kind: ParameterKind;
  unit: DraftUnit | null;
  formula?: string | null;
  options: string[];
  ranges: DraftRange[];
}

export interface DraftSpecimen {
  material: string;
  container?: string | null;
  quantity?: string | null;
  quantityUnit?: string | null;
  instructions: string | null;
}

export interface DraftDefinition {
  name: string;
  department: string;
  shortName?: string | null;
  reportLabel?: string | null;
  parameters: DraftParameter[];
  specimens: DraftSpecimen[];
  timing?: { startEvent: string; endEvent: string; minutes: string } | null;
  turnaroundReviewNote: string | null;
}

export interface ClinicalDraftRecord {
  id: string;
  testId: string;
  revision: number;
  reason: string;
  definition: DraftDefinition;
  createdAt: string;
}

export interface CreateClinicalDraftPayload {
  expectedRevision: number;
  reason: string;
  definition: DraftDefinition;
}

export interface DraftPage {
  items: ClinicalDraftRecord[];
  page: number;
  size: number;
  total: number;
}

export interface DraftDepartmentOption {
  id: string;
  code: string;
  name: string;
  active: boolean;
}

export interface DraftTestTarget {
  id: string;
  code: string;
  name: string;
  departmentId: string;
  active: boolean;
  version: number;
}
