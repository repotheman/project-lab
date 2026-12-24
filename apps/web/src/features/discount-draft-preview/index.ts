export { DiscountMasterWorkspace } from './discount-master-workspace';
export type { DiscountMasterWorkspaceProps } from './discount-master-workspace';
export {
  compareNonNegativeDecimals,
  createDiscountSchema,
  describeDiscountKind,
  describeOverrideMode,
  discountRevisionSchema,
  resolveDiscountPreview,
  validateBranchOverrideAgainstParent,
} from './logic';
export {
  SYNTHETIC_AUDIT_LOG,
  SYNTHETIC_BRANCH_A,
  SYNTHETIC_BRANCH_B,
  SYNTHETIC_DEF_FIX_ID,
  SYNTHETIC_DEF_PCT_ID,
  SYNTHETIC_DISCOUNT_REVISIONS,
  SYNTHETIC_DISCOUNT_SUMMARIES,
  SYNTHETIC_EMP_1,
  SYNTHETIC_RESTRICTIONS,
} from './synthetic-fixtures';
export type {
  DiscountAuditItem,
  DiscountBranchOption,
  DiscountEmployeeOption,
  DiscountKind,
  DiscountRestrictionItem,
  DiscountRevisionItem,
  DiscountSaveResult,
  DiscountSummaryItem,
  EffectiveDiscountPreviewResult,
  OverrideMode,
  RestrictionKind,
} from './types';
