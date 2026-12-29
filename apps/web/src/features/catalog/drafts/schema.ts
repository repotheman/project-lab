import { z } from 'zod';
import { comparePlainDecimals, isPlainDecimal } from './decimal';
import type {
  ClinicalDraftRecord,
  CreateClinicalDraftPayload,
  DraftTestTarget,
  DraftParameter,
} from './types';

export const MAX_DRAFT_PAYLOAD_BYTES = 131_072; // 128 KiB enforced by ClinicalDraftService
export const PARAMETER_CODE_REGEX = /^[A-Z0-9_-]{1,24}$/;
export const MAX_TEST_NAME_LENGTH = 160;
export const MAX_REASON_LENGTH = 500;

export const boundaryChoiceSchema = z.enum(['', 'true', 'false']);

export const draftRangeFormSchema = z.object({
  criteria: z.string(),
  display: z.string(),
  lower: z.string(),
  includeLower: boundaryChoiceSchema,
  upper: z.string(),
  includeUpper: boundaryChoiceSchema,
  purpose: z.enum(['', 'REFERENCE', 'CRITICAL']).optional(),
  sex: z.string().optional(),
  ageUnit: z.string().optional(),
  minAge: z.string().optional(),
  maxAge: z.string().optional(),
  criticalReviewNote: z.string(),
  qualitativeValue: z.string().optional(),
});

export const draftOptionFormSchema = z.object({
  value: z.string(),
});

export const draftParameterFormSchema = z.object({
  code: z.string(),
  label: z.string(),
  kind: z.enum(['NUMERIC', 'QUALITATIVE', 'DESCRIPTIVE']),
  unitEnabled: z.boolean(),
  unitCode: z.string(),
  unitLabel: z.string(),
  formula: z.string().optional(),
  sourceRevision: z.string().uuid().optional(),
  referenceSourceRevision: z.string().uuid().optional(),
  shortName: z.string().max(64).optional(),
  reportLabel: z.string().max(160).optional(),
  decimalPlaces: z.string().regex(/^(?:[0-9]|1[0-8])?$/, 'Use a whole number from 0 to 18.').optional(),
  required: z.boolean().optional(),
  options: z.array(draftOptionFormSchema),
  ranges: z.array(draftRangeFormSchema),
});

export const draftSpecimenFormSchema = z.object({
  material: z.string(),
  sourceRevision: z.string().uuid().optional(),
  containerSourceRevision: z.string().uuid().optional(),
  handling: z.string().optional(),
  container: z.string().optional(),
  quantity: z.string().optional(),
  quantityUnit: z.string().optional(),
  instructions: z.string(),
});

export const clinicalDraftFormSchema = z
  .object({
    reason: z.string().trim().min(1, 'Revision reason is required.').max(MAX_REASON_LENGTH, `Reason must be ${MAX_REASON_LENGTH} characters or fewer.`),
    name: z.string().trim().min(1, 'Test name is required.').max(MAX_TEST_NAME_LENGTH, `Test name must be ${MAX_TEST_NAME_LENGTH} characters or fewer.`),
    department: z.string().uuid('Select an active department.'),
    shortName: z.string().trim().max(64).optional(),
    reportLabel: z.string().trim().max(160).optional(),
    parameters: z.array(draftParameterFormSchema),
    specimens: z.array(draftSpecimenFormSchema),
    startEvent: z.string().optional(),
    endEvent: z.string().optional(),
    minutes: z.string().optional(),
    timingUnit: z.enum(['minutes', 'hours']).optional(),
    turnaroundReviewNote: z.string(),
  })
  .superRefine((form, ctx) => {
    const start = form.startEvent?.trim(), end = form.endEvent?.trim();
    if ((start || end || form.minutes?.trim()) &&
        (!start || !end || start.toUpperCase() === end.toUpperCase() || !/^[1-9][0-9]{0,8}$/.test(form.minutes?.trim() ?? ''))) {
      ctx.addIssue({ code: 'custom', path: ['minutes'], message: 'Enter distinct start and end events and a positive whole duration (up to nine digits).' });
    }
    const seenCodes = new Set<string>();

    form.parameters.forEach((param, pIdx) => {
      if (param.formula?.trim() && (param.kind !== 'NUMERIC' || !param.unitEnabled || !param.unitCode.trim())) {
        ctx.addIssue({ code: 'custom', path: ['parameters', pIdx, 'formula'], message: 'Use a numeric parameter with a unit.' });
      }
      const normalizedCode = param.code.trim().toUpperCase();
      if (!PARAMETER_CODE_REGEX.test(normalizedCode)) {
        ctx.addIssue({
          code: 'custom',
          path: ['parameters', pIdx, 'code'],
          message: 'Code must be 1–24 uppercase letters, digits, hyphens, or underscores.',
        });
      } else if (seenCodes.has(normalizedCode)) {
        ctx.addIssue({
          code: 'custom',
          path: ['parameters', pIdx, 'code'],
          message: `Duplicate parameter code "${normalizedCode}".`,
        });
      } else {
        seenCodes.add(normalizedCode);
      }

      if (!param.label.trim()) {
        ctx.addIssue({
          code: 'custom',
          path: ['parameters', pIdx, 'label'],
          message: 'Parameter label is required.',
        });
      }

      if (param.unitEnabled) {
        if (!param.unitCode.trim()) {
          ctx.addIssue({
            code: 'custom',
            path: ['parameters', pIdx, 'unitCode'],
            message: 'Unit code is required when unit is enabled.',
          });
        }
        if (!param.unitLabel.trim()) {
          ctx.addIssue({
            code: 'custom',
            path: ['parameters', pIdx, 'unitLabel'],
            message: 'Unit label is required when unit is enabled.',
          });
        }
      }

      if (param.kind === 'QUALITATIVE') {
        if (param.options.length === 0) {
          ctx.addIssue({
            code: 'custom',
            path: ['parameters', pIdx, 'options'],
            message: 'Qualitative parameters require at least one option.',
          });
        } else {
          const seenOptions = new Set<string>();
          param.options.forEach((opt, oIdx) => {
            const val = opt.value.trim();
            if (!val) {
              ctx.addIssue({
                code: 'custom',
                path: ['parameters', pIdx, 'options', oIdx, 'value'],
                message: 'Option cannot be blank.',
              });
            } else if (seenOptions.has(val)) {
              ctx.addIssue({
                code: 'custom',
                path: ['parameters', pIdx, 'options', oIdx, 'value'],
                message: `Duplicate option "${val}".`,
              });
            } else {
              seenOptions.add(val);
            }
          });
        }
      } else if (param.options.length > 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['parameters', pIdx, 'options'],
          message: 'Options are only permitted for qualitative parameters.',
        });
      }


      param.ranges.forEach((range, rIdx) => {
        const min = range.minAge?.trim(), max = range.maxAge?.trim();
        if ((min || max ? !['DAYS', 'MONTHS', 'YEARS'].includes(range.ageUnit ?? '') : !!range.ageUnit) ||
            [min, max].some(v => v && !/^[0-9]{1,9}$/.test(v)) ||
            (min && max && Number(min) > Number(max))) {
          ctx.addIssue({ code: 'custom', path: ['parameters', pIdx, 'ranges', rIdx, 'ageUnit'],
            message: 'Choose a unit with at least one whole age. Minimum cannot exceed maximum.' });
        }
        if (!range.criteria.trim()) {
          ctx.addIssue({
            code: 'custom',
            path: ['parameters', pIdx, 'ranges', rIdx, 'criteria'],
            message: 'Proposed criteria text is required.',
          });
        }
        if (!range.display.trim()) {
          ctx.addIssue({
            code: 'custom',
            path: ['parameters', pIdx, 'ranges', rIdx, 'display'],
            message: 'Display text is required.',
          });
        }

        const lowerRaw = range.lower.trim();
        const upperRaw = range.upper.trim();
        const hasLower = lowerRaw !== '';
        const hasUpper = upperRaw !== '';
        const hasIncludeLower = range.includeLower !== '';
        const hasIncludeUpper = range.includeUpper !== '';

        if (param.kind !== 'NUMERIC' && (hasLower || hasUpper || hasIncludeLower || hasIncludeUpper)) {
          ctx.addIssue({
            code: 'custom',
            path: ['parameters', pIdx, 'ranges', rIdx, 'lower'],
            message: 'Numeric bounds are allowed only on NUMERIC parameters.',
          });
          return;
        }

        let lowerValid = false;
        let upperValid = false;

        if (hasLower) {
          if (!isPlainDecimal(lowerRaw)) {
            ctx.addIssue({
              code: 'custom',
              path: ['parameters', pIdx, 'ranges', rIdx, 'lower'],
              message: 'Enter a plain decimal value (no exponents or spaces).',
            });
          } else {
            lowerValid = true;
          }
          if (!hasIncludeLower) {
            ctx.addIssue({
              code: 'custom',
              path: ['parameters', pIdx, 'ranges', rIdx, 'includeLower'],
              message: 'Specify whether the lower boundary is inclusive or exclusive.',
            });
          }
        } else if (hasIncludeLower) {
          ctx.addIssue({
            code: 'custom',
            path: ['parameters', pIdx, 'ranges', rIdx, 'includeLower'],
            message: 'Clear lower boundary inclusion when lower bound is empty.',
          });
        }

        if (hasUpper) {
          if (!isPlainDecimal(upperRaw)) {
            ctx.addIssue({
              code: 'custom',
              path: ['parameters', pIdx, 'ranges', rIdx, 'upper'],
              message: 'Enter a plain decimal value (no exponents or spaces).',
            });
          } else {
            upperValid = true;
          }
          if (!hasIncludeUpper) {
            ctx.addIssue({
              code: 'custom',
              path: ['parameters', pIdx, 'ranges', rIdx, 'includeUpper'],
              message: 'Specify whether the upper boundary is inclusive or exclusive.',
            });
          }
        } else if (hasIncludeUpper) {
          ctx.addIssue({
            code: 'custom',
            path: ['parameters', pIdx, 'ranges', rIdx, 'includeUpper'],
            message: 'Clear upper boundary inclusion when upper bound is empty.',
          });
        }

        if (lowerValid && upperValid && hasIncludeLower && hasIncludeUpper) {
          const cmp = comparePlainDecimals(lowerRaw, upperRaw);
          if (cmp > 0) {
            ctx.addIssue({
              code: 'custom',
              path: ['parameters', pIdx, 'ranges', rIdx, 'upper'],
              message: 'Upper bound must be greater than or equal to lower bound.',
            });
          } else if (cmp === 0 && !(range.includeLower === 'true' && range.includeUpper === 'true')) {
            ctx.addIssue({
              code: 'custom',
              path: ['parameters', pIdx, 'ranges', rIdx, 'includeUpper'],
              message: 'Equal bounds form an empty interval unless both boundaries are inclusive.',
            });
          }
        }
      });
    });

    form.specimens.forEach((spec, sIdx) => {
      const quantity = spec.quantity?.trim();
      if (quantity || spec.quantityUnit?.trim()) {
        if (!quantity || !/^[0-9]+(?:\.[0-9]+)?$/.test(quantity) || !/[1-9]/.test(quantity) || !spec.quantityUnit?.trim()) {
          ctx.addIssue({code:'custom', path:['specimens',sIdx,'quantity'],
            message:'Enter a positive decimal quantity and its unit, or leave both blank.'});
        }
      }
      if (!spec.material.trim()) {
        ctx.addIssue({
          code: 'custom',
          path: ['specimens', sIdx, 'material'],
          message: 'Specimen material is required.',
        });
      }
    });
  });

export type ClinicalDraftFormValues = z.infer<typeof clinicalDraftFormSchema>;
export type DraftParameterFormValue = z.infer<typeof draftParameterFormSchema>;
export type DraftRangeFormValue = z.infer<typeof draftRangeFormSchema>;

export function emptyParameter(): DraftParameterFormValue {
  return {
    code: '',
    label: '',
    kind: 'NUMERIC',
    unitEnabled: false,
    unitCode: '',
    unitLabel: '',
    formula: '',
    options: [],
    ranges: [],
  };
}

export function emptyRange(): DraftRangeFormValue {
  return {
    purpose: '', sex: '', ageUnit: '', minAge: '', maxAge: '',
    criteria: '',
    display: '',
    lower: '',
    includeLower: '',
    upper: '',
    includeUpper: '',
    criticalReviewNote: '',
  };
}

/**
 * Initializes the editor using only the existing test record's name and department.
 * Never prefills medical parameters, units, reference ranges, specimens, or turnaround times.
 */
export function blankDraftForm(target: Pick<DraftTestTarget, 'name' | 'departmentId'>): ClinicalDraftFormValues {
  return {
    reason: '',
    name: target.name,
    department: target.departmentId,
    shortName: '', reportLabel: '',
    startEvent: '', endEvent: '', minutes: '',
    parameters: [],
    specimens: [],
    turnaroundReviewNote: '',
  };
}

export function parameterForm(p: DraftParameter): DraftParameterFormValue {
  return {
    code: p.code,
    label: p.label,
    kind: p.kind,
    unitEnabled: p.unit !== null,
    unitCode: p.unit?.code ?? '',
    unitLabel: p.unit?.label ?? '',
    formula: p.formula ?? '',
    sourceRevision: p.sourceRevision ?? undefined,
    referenceSourceRevision: p.referenceSourceRevision ?? undefined,
    shortName: p.shortName ?? '',
    reportLabel: p.reportLabel ?? '',
    decimalPlaces: p.decimalPlaces?.toString() ?? '',
    required: p.required ?? true,
    options: p.options.map(value => ({ value })),
    ranges: p.ranges.map(r => ({
      criteria: r.criteria,
      display: r.display,
      lower: r.lower ?? '',
      includeLower: r.includeLower === null ? '' : r.includeLower ? 'true' : 'false',
      upper: r.upper ?? '',
      includeUpper: r.includeUpper === null ? '' : r.includeUpper ? 'true' : 'false',
      purpose: r.purpose ?? '',
      sex: r.applicability?.sex ?? '',
      ageUnit: r.applicability?.ageUnit ?? '',
      minAge: r.applicability?.minAge ?? '',
      maxAge: r.applicability?.maxAge ?? '',
      criticalReviewNote: r.criticalReviewNote ?? '',
    qualitativeValue: r.qualitativeValue ?? '',
    })),
  };
}

export function fromDraftRecord(record: ClinicalDraftRecord): ClinicalDraftFormValues {
  return {
    reason: '',
    name: record.definition.name,
    department: record.definition.department,
    shortName: record.definition.shortName ?? '',
    reportLabel: record.definition.reportLabel ?? '',
    parameters: record.definition.parameters.map(parameterForm),
    specimens: record.definition.specimens.map(s => ({
      material: s.material,
      sourceRevision: s.sourceRevision ?? undefined,
      containerSourceRevision: s.containerSourceRevision ?? undefined,
      handling: s.handling ?? '',
      container: s.container ?? '',
      quantity: s.quantity ?? '',
      quantityUnit: s.quantityUnit ?? '',
      instructions: s.instructions ?? '',
    })),
    startEvent: record.definition.timing?.startEvent ?? '',
    endEvent: record.definition.timing?.endEvent ?? '',
    minutes: record.definition.timing?.hours ?? record.definition.timing?.minutes ?? '',
    timingUnit: record.definition.timing?.hours ? 'hours' : 'minutes',
    turnaroundReviewNote: record.definition.turnaroundReviewNote ?? '',
  };
}

function optionalText(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

export function parameterPayload(p: DraftParameterFormValue): DraftParameter {
  return {
    code: p.code.trim().toUpperCase(),
    label: p.label.trim(),
    kind: p.kind,
    unit: p.unitEnabled
      ? { code: p.unitCode.trim(), label: p.unitLabel.trim() }
      : null,
    ...(p.formula?.trim() ? { formula: p.formula.trim() } : {}),
    ...(p.sourceRevision ? { sourceRevision: p.sourceRevision } : {}),
    ...(p.referenceSourceRevision ? { referenceSourceRevision: p.referenceSourceRevision } : {}),
    ...(p.shortName?.trim() ? { shortName: p.shortName.trim() } : {}),
    ...(p.reportLabel?.trim() ? { reportLabel: p.reportLabel.trim() } : {}),
    ...(p.kind === 'NUMERIC' && p.decimalPlaces ? { decimalPlaces: Number(p.decimalPlaces) } : {}),
    ...(p.required === false ? { required: false } : {}),
    options: p.kind === 'QUALITATIVE' ? p.options.map(o => o.value.trim()) : [],
    ranges: p.ranges.map(r => {
      const lower = p.kind === 'NUMERIC' ? optionalText(r.lower) : null;
      const upper = p.kind === 'NUMERIC' ? optionalText(r.upper) : null;
      return {
        criteria: r.criteria.trim(),
        display: r.display.trim(),
        lower,
        includeLower: lower !== null ? r.includeLower === 'true' : null,
        upper,
        includeUpper: upper !== null ? r.includeUpper === 'true' : null,
        ...(r.purpose ? { purpose: r.purpose } : {}),
        ...([r.sex, r.ageUnit, r.minAge, r.maxAge].some(v => v?.trim()) ? {
          applicability: {
            sex: optionalText(r.sex ?? ''), ageUnit: optionalText(r.ageUnit ?? ''),
            minAge: optionalText(r.minAge ?? ''), maxAge: optionalText(r.maxAge ?? ''),
          },
        } : {}),
        criticalReviewNote: optionalText(r.criticalReviewNote),
        ...(p.kind === 'QUALITATIVE' && r.qualitativeValue?.trim()
          ? { qualitativeValue: r.qualitativeValue.trim() } : {}),
      };
    }),
  };
}

export function toCreateDraftPayload(
  expectedRevision: number,
  form: ClinicalDraftFormValues,
): CreateClinicalDraftPayload {
  return {
    expectedRevision,
    reason: form.reason.trim(),
    definition: {
      name: form.name.trim(),
      department: form.department,
      ...(form.shortName?.trim() ? { shortName: form.shortName.trim() } : {}),
      ...(form.reportLabel?.trim() ? { reportLabel: form.reportLabel.trim() } : {}),
      parameters: form.parameters.map(parameterPayload),
      specimens: form.specimens.map(s => ({
        material: s.material.trim(),
        ...(s.sourceRevision ? { sourceRevision: s.sourceRevision } : {}),
        ...(s.containerSourceRevision ? { containerSourceRevision: s.containerSourceRevision } : {}),
        ...(s.handling?.trim() ? { handling: s.handling.trim() } : {}),
        ...(s.container?.trim() ? { container: s.container.trim() } : {}),
        ...(s.quantity?.trim() ? { quantity: s.quantity.trim(), quantityUnit: s.quantityUnit?.trim() } : {}),
        instructions: optionalText(s.instructions),
      })),
      ...(form.minutes?.trim() ? { timing: {
        startEvent: form.startEvent?.trim() ?? '', endEvent: form.endEvent?.trim() ?? '',
        [form.timingUnit ?? 'minutes']: form.minutes.trim(),
      } } : {}),
      turnaroundReviewNote: optionalText(form.turnaroundReviewNote),
    },
  };
}

const decimalOrStringSchema = z.union([z.string(), z.number()]).nullable().transform(v => (v === null ? null : String(v)));

export const draftParameterResponseSchema = z.object({
  code: z.string(),
  label: z.string(),
  kind: z.enum(['NUMERIC', 'QUALITATIVE', 'DESCRIPTIVE']),
  unit: z.object({ code: z.string(), label: z.string() }).nullable(),
  formula: z.string().nullish(),
  sourceRevision: z.string().nullish(),
  referenceSourceRevision: z.string().nullish(),
  shortName: z.string().nullish(),
  reportLabel: z.string().nullish(),
  decimalPlaces: z.number().int().nullish(),
  required: z.boolean().nullish(),
  options: z.array(z.string()),
  ranges: z.array(
    z.object({
      criteria: z.string(),
      display: z.string(),
      lower: decimalOrStringSchema,
      includeLower: z.boolean().nullable(),
      upper: decimalOrStringSchema,
      includeUpper: z.boolean().nullable(),
      purpose: z.enum(['REFERENCE', 'CRITICAL']).nullish(),
      applicability: z.object({
        sex: z.string().nullable(), ageUnit: z.string().nullable(),
        minAge: z.string().nullable(), maxAge: z.string().nullable(),
      }).nullish(),
      criticalReviewNote: z.string().nullable(),
      qualitativeValue: z.string().nullish(),
    }),
  ),
});

export const draftSpecimenResponseSchema = z.object({
  material: z.string(),
  container: z.string().nullish(),
  quantity: z.string().nullish(),
  quantityUnit: z.string().nullish(),
  instructions: z.string().nullable(),
  handling: z.string().nullish(),
  sourceRevision: z.string().uuid().nullish(),
  containerSourceRevision: z.string().uuid().nullish(),
});

const pinInfoSchema = z.object({
  key: z.string(),
  sourceId: z.string().uuid(),
  code: z.string(),
  pinnedRevisionId: z.string().uuid(),
  pinnedRevision: z.number().int(),
  latestRevisionId: z.string().uuid(),
  latestRevision: z.number().int(),
  hasNewerRevision: z.boolean(),
});

export const clinicalDraftResponseSchema = z.object({
  id: z.string(),
  testId: z.string(),
  revision: z.number().int().nonnegative(),
  reason: z.string(),
  definition: z.object({
    name: z.string(),
    department: z.string(),
    shortName: z.string().nullish(),
    reportLabel: z.string().nullish(),
    parameters: z.array(
      draftParameterResponseSchema,
    ),
    specimens: z.array(draftSpecimenResponseSchema),
    timing: z.object({
      startEvent: z.string(), endEvent: z.string(), minutes: z.string().nullish(), hours: z.string().nullish(),
    }).nullish(),
    turnaroundReviewNote: z.string().nullable(),
  }),
  createdAt: z.string(),
  pinSummary: z.object({
    parameters: z.array(pinInfoSchema),
    references: z.array(pinInfoSchema),
    specimens: z.array(pinInfoSchema),
    containers: z.array(pinInfoSchema),
  }).nullish(),
});

export const draftPageResponseSchema = z.object({
  items: z.array(clinicalDraftResponseSchema),
  page: z.number().int().nonnegative(),
  size: z.number().int().positive(),
  total: z.number().int().nonnegative(),
});
