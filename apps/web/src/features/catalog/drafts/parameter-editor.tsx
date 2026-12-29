'use client';

import {
  useFieldArray,
  useWatch,
  type Control,
  type FieldErrors,
  type UseFormRegister,
  type UseFormSetValue,
} from 'react-hook-form';
import { emptyRange, type ClinicalDraftFormValues } from './schema';

const INPUT_CLASS =
  'rounded border border-border bg-card px-2.5 py-1.5 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';
const SECONDARY_BUTTON_CLASS =
  'cursor-pointer rounded border border-border bg-background px-2.5 py-1 text-xs font-semibold text-foreground hover:bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50';

export function ParameterEditor({
  index,
  total,
  control,
  register,
  setValue,
  errors,
  disabled,
  reusableMaster = false,
  fixedCode = false,
  onMoveUp,
  onMoveDown,
  onRemove,
}: {
  index: number;
  total: number;
  control: Control<ClinicalDraftFormValues>;
  register: UseFormRegister<ClinicalDraftFormValues>;
  setValue: UseFormSetValue<ClinicalDraftFormValues>;
  errors: FieldErrors<ClinicalDraftFormValues>;
  disabled: boolean;
  reusableMaster?: boolean;
  fixedCode?: boolean;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onRemove: () => void;
}) {
  const kind = useWatch({ control, name: `parameters.${index}.kind` });
  const unitEnabled = useWatch({ control, name: `parameters.${index}.unitEnabled` });
  const sourceRevision = useWatch({ control, name: `parameters.${index}.sourceRevision` });
  const required = useWatch({ control, name: `parameters.${index}.required` });
  const parameterLabel = useWatch({ control, name: `parameters.${index}.label` });
  const options = useWatch({ control, name: `parameters.${index}.options` });

  const optionsArray = useFieldArray({ control, name: `parameters.${index}.options` });
  const rangesArray = useFieldArray({ control, name: `parameters.${index}.ranges` });

  const paramErrors = errors.parameters?.[index];
  const codeId = `draft-param-${index}-code`;
  const labelId = `draft-param-${index}-label`;
  const kindId = `draft-param-${index}-kind`;

  const handleKindChange = (nextKind: 'NUMERIC' | 'QUALITATIVE' | 'DESCRIPTIVE') => {
    setValue(`parameters.${index}.kind`, nextKind, { shouldDirty: true, shouldValidate: false });
    if (nextKind !== 'QUALITATIVE') {
      optionsArray.replace([]);
    }
    if (nextKind !== 'NUMERIC') {
      setValue(`parameters.${index}.formula`, '', { shouldDirty: true });
      rangesArray.fields.forEach((_, rIdx) => {
        setValue(`parameters.${index}.ranges.${rIdx}.lower`, '', { shouldDirty: true });
        setValue(`parameters.${index}.ranges.${rIdx}.includeLower`, '', { shouldDirty: true });
        setValue(`parameters.${index}.ranges.${rIdx}.upper`, '', { shouldDirty: true });
        setValue(`parameters.${index}.ranges.${rIdx}.includeUpper`, '', { shouldDirty: true });
      });
    }
  };

  return (
    <fieldset
      disabled={disabled}
      className="space-y-4 rounded-md border border-border bg-background p-4"
    >
      <legend className="px-1 text-sm font-semibold text-foreground">
        {reusableMaster ? 'Parameter definition' : `Parameter #${index + 1}`}
      </legend>

      {!reusableMaster && <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">
          Order position {index + 1} of {total}
        </span>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={SECONDARY_BUTTON_CLASS}
            disabled={disabled || index === 0}
            onClick={onMoveUp}
          >
            Move up
          </button>
          <button
            type="button"
            className={SECONDARY_BUTTON_CLASS}
            disabled={disabled || index === total - 1}
            onClick={onMoveDown}
          >
            Move down
          </button>
          <button
            type="button"
            className="cursor-pointer rounded border border-destructive/40 bg-background px-2.5 py-1 text-xs font-semibold text-destructive hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50"
            disabled={disabled}
            onClick={onRemove}
          >
            Remove parameter
          </button>
        </div>
      </div>}

      {sourceRevision && <p>Pinned reusable parameter · {parameterLabel}. Definition fields are saved in Parameter Master.</p>}
      {sourceRevision && kind === 'NUMERIC' && <label className="grid gap-1 text-sm">
        Draft formula (optional)
        <input className={INPUT_CLASS} {...register(`parameters.${index}.formula`)} />
      </label>}

      <fieldset disabled={!!sourceRevision} hidden={!!sourceRevision} className="space-y-4">
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={required !== false}
          onChange={event => setValue(`parameters.${index}.required`, event.target.checked, { shouldDirty: true })} />
        Required for result submission
      </label>
      <div className="grid gap-3 md:grid-cols-3">
        <label htmlFor={codeId} className="grid gap-1 text-sm">
          <span>Parameter code</span>
          <input
            id={codeId}
            readOnly={fixedCode}
            className={`${INPUT_CLASS} uppercase font-mono`}
            placeholder="PARAM_1"
            aria-invalid={!!paramErrors?.code}
            aria-describedby={paramErrors?.code ? `${codeId}-err` : undefined}
            {...register(`parameters.${index}.code`)}
          />
          {paramErrors?.code && (
            <span id={`${codeId}-err`} className="text-xs text-destructive">
              {paramErrors.code.message}
            </span>
          )}
        </label>

        <label htmlFor={labelId} className="grid gap-1 text-sm">
          <span>Parameter label</span>
          <input
            id={labelId}
            className={INPUT_CLASS}
            placeholder="Display label"
            aria-invalid={!!paramErrors?.label}
            aria-describedby={paramErrors?.label ? `${labelId}-err` : undefined}
            {...register(`parameters.${index}.label`)}
          />
          {paramErrors?.label && (
            <span id={`${labelId}-err`} className="text-xs text-destructive">
              {paramErrors.label.message}
            </span>
          )}
        </label>

        <label htmlFor={kindId} className="grid gap-1 text-sm">
          <span>Result kind</span>
          <select
            id={kindId}
            className={INPUT_CLASS}
            value={kind}
            onChange={e => handleKindChange(e.target.value as 'NUMERIC' | 'QUALITATIVE' | 'DESCRIPTIVE')}
          >
            <option value="NUMERIC">NUMERIC</option>
            <option value="QUALITATIVE">QUALITATIVE</option>
            <option value="DESCRIPTIVE">DESCRIPTIVE</option>
          </select>
        </label>
      </div>

      <div className="space-y-2 rounded border border-border bg-card p-3">
        <label className="inline-flex items-center gap-2 text-sm font-semibold">
          <input
            type="checkbox"
            {...register(`parameters.${index}.unitEnabled`)}
          />
          <span>Include optional unit</span>
        </label>
        {unitEnabled && (
          <div className="grid gap-3 pt-1 sm:grid-cols-2">
            <label className="grid gap-1 text-sm">
              <span>Unit code</span>
              <input
                className={INPUT_CLASS}
                placeholder="e.g. demo-unit"
                aria-invalid={!!paramErrors?.unitCode}
                {...register(`parameters.${index}.unitCode`)}
              />
              {paramErrors?.unitCode && (
                <span className="text-xs text-destructive">{paramErrors.unitCode.message}</span>
              )}
            </label>
            <label className="grid gap-1 text-sm">
              <span>Unit label</span>
              <input
                className={INPUT_CLASS}
                placeholder="e.g. Synthetic unit"
                aria-invalid={!!paramErrors?.unitLabel}
                {...register(`parameters.${index}.unitLabel`)}
              />
              {paramErrors?.unitLabel && (
                <span className="text-xs text-destructive">{paramErrors.unitLabel.message}</span>
              )}
            </label>
          </div>
        )}
      </div>

      {reusableMaster && <div className="grid gap-3 md:grid-cols-3">
        <label>Short name <input className={INPUT_CLASS} {...register(`parameters.${index}.shortName`)} /></label>
        <label>Report display name <input className={INPUT_CLASS} {...register(`parameters.${index}.reportLabel`)} /></label>
        {kind === 'NUMERIC' && <label>Decimal display precision
          <input className={INPUT_CLASS} inputMode="numeric" {...register(`parameters.${index}.decimalPlaces`)} />
        </label>}
      </div>}
      {!reusableMaster && kind === 'NUMERIC' && (
        <label className="grid gap-1 text-sm">
          Draft formula (optional)
          <input className={INPUT_CLASS} disabled={disabled} {...register(`parameters.${index}.formula`)} />
          <span className="text-xs text-muted-foreground">Use [CODE] for a numeric input with a unit. Checked on save, never run here.</span>
          {paramErrors?.formula && <span role="alert">{paramErrors.formula.message}</span>}
        </label>
      )}
      {kind === 'QUALITATIVE' && (
        <div className="space-y-2 rounded border border-border bg-card p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h5 className="text-sm font-semibold text-foreground">Qualitative options</h5>
            <button
              type="button"
              className={SECONDARY_BUTTON_CLASS}
              disabled={disabled}
              onClick={() => optionsArray.append({ value: '' })}
            >
              Add option
            </button>
          </div>
          {paramErrors?.options?.message && (
            <p className="text-xs text-destructive">{paramErrors.options.message}</p>
          )}
          {paramErrors?.options?.root?.message && (
            <p className="text-xs text-destructive">{paramErrors.options.root.message}</p>
          )}
          {optionsArray.fields.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Add at least one unique option for qualitative parameters.
            </p>
          ) : (
            <ul className="space-y-2">
              {optionsArray.fields.map((field, oIdx) => {
                const optErr = paramErrors?.options?.[oIdx]?.value;
                return (
                  <li key={field.id} className="flex flex-wrap items-start gap-2">
                    <div className="grid flex-1 gap-1">
                      <label className="sr-only" htmlFor={`draft-param-${index}-opt-${oIdx}`}>
                        Parameter {index + 1} option {oIdx + 1}
                      </label>
                      <input
                        id={`draft-param-${index}-opt-${oIdx}`}
                        className={INPUT_CLASS}
                        placeholder={`Option ${oIdx + 1}`}
                        aria-invalid={!!optErr}
                        {...register(`parameters.${index}.options.${oIdx}.value`)}
                      />
                      {optErr && <span className="text-xs text-destructive">{optErr.message}</span>}
                    </div>
                    <button
                      type="button"
                      className={SECONDARY_BUTTON_CLASS}
                      disabled={disabled}
                      onClick={() => optionsArray.remove(oIdx)}
                    >
                      Remove option
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      <div className="space-y-3 rounded border border-border bg-card p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h5 className="text-sm font-semibold text-foreground">Proposed range criteria</h5>
            <p className="text-xs text-muted-foreground">
              Recorded for review only. No range matching or clinical flagging occurs.
            </p>
          </div>
          <button
            type="button"
            className={SECONDARY_BUTTON_CLASS}
            disabled={disabled}
            onClick={() => rangesArray.append(emptyRange())}
          >
            Add range
          </button>
        </div>

        {rangesArray.fields.length === 0 ? (
          <p className="text-xs text-muted-foreground">No proposed ranges added.</p>
        ) : (
          <div className="space-y-3">
            {rangesArray.fields.map((field, rIdx) => {
              const rangeErr = paramErrors?.ranges?.[rIdx];
              return (
                <div key={field.id} className="space-y-3 rounded border border-border bg-background p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-foreground">Range #{rIdx + 1}</span>
                    <button
                      type="button"
                      className={SECONDARY_BUTTON_CLASS}
                      disabled={disabled}
                      onClick={() => rangesArray.remove(rIdx)}
                    >
                      Remove range
                    </button>
                  </div>

                  <div className="grid gap-3 md:grid-cols-2">
                    <label className="grid gap-1 text-sm">
                      Range purpose
                      <select className={INPUT_CLASS} disabled={disabled} {...register(`parameters.${index}.ranges.${rIdx}.purpose`)}>
                        <option value="">Unspecified</option>
                        <option value="REFERENCE">Reference</option>
                        <option value="CRITICAL">Critical threshold proposal</option>
                      </select>
                    </label>
                    {kind === 'QUALITATIVE' && <label className="grid gap-1 text-sm">
                      Qualitative reference value
                      <select className={INPUT_CLASS} {...register(`parameters.${index}.ranges.${rIdx}.qualitativeValue`)}>
                        <option value="">Display text only</option>
                        {[...new Set(options.map(option => option.value.trim()).filter(Boolean))].map(value =>
                          <option key={value}>{value}</option>)}
                      </select>
                    </label>}
                    {([['sex', 'Sex criterion'], ['minAge', 'Minimum age'], ['maxAge', 'Maximum age']] as const).map(([field, label]) => (
                      <label key={field} className="grid gap-1 text-sm">
                        {label}
                        <input className={INPUT_CLASS} disabled={disabled} {...register(`parameters.${index}.ranges.${rIdx}.${field}`)} />
                      </label>
                    ))}
                    <label className="grid gap-1 text-sm">
                      Age unit
                      <select className={INPUT_CLASS} disabled={disabled} {...register(`parameters.${index}.ranges.${rIdx}.ageUnit`)}>
                        <option value="">Unspecified</option>
                        <option value="DAYS">Days</option>
                        <option value="MONTHS">Months</option>
                        <option value="YEARS">Years</option>
                      </select>
                      {rangeErr?.ageUnit && <span role="alert">{rangeErr.ageUnit.message}</span>}
                    </label>
                    <label className="grid gap-1 text-sm">
                      <span>Proposed criteria</span>
                      <input
                        className={INPUT_CLASS}
                        placeholder="Opaque review criteria text"
                        aria-invalid={!!rangeErr?.criteria}
                        {...register(`parameters.${index}.ranges.${rIdx}.criteria`)}
                      />
                      {rangeErr?.criteria && (
                        <span className="text-xs text-destructive">{rangeErr.criteria.message}</span>
                      )}
                    </label>
                    <label className="grid gap-1 text-sm">
                      <span>Display text</span>
                      <input
                        className={INPUT_CLASS}
                        placeholder="Human-readable draft display"
                        aria-invalid={!!rangeErr?.display}
                        {...register(`parameters.${index}.ranges.${rIdx}.display`)}
                      />
                      {rangeErr?.display && (
                        <span className="text-xs text-destructive">{rangeErr.display.message}</span>
                      )}
                    </label>
                  </div>

                  {kind === 'NUMERIC' && (
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <label className="grid gap-1 text-sm">
                        <span>Lower bound (exact decimal)</span>
                        <input
                          type="text"
                          inputMode="decimal"
                          autoComplete="off"
                          className={`${INPUT_CLASS} tabular-nums font-mono`}
                          placeholder="Optional"
                          aria-invalid={!!rangeErr?.lower}
                          {...register(`parameters.${index}.ranges.${rIdx}.lower`)}
                        />
                        {rangeErr?.lower && (
                          <span className="text-xs text-destructive">{rangeErr.lower.message}</span>
                        )}
                      </label>
                      <label className="grid gap-1 text-sm">
                        <span>Lower boundary</span>
                        <select
                          className={INPUT_CLASS}
                          aria-invalid={!!rangeErr?.includeLower}
                          {...register(`parameters.${index}.ranges.${rIdx}.includeLower`)}
                        >
                          <option value="">Not specified</option>
                          <option value="true">Inclusive (≥)</option>
                          <option value="false">Exclusive (&gt;)</option>
                        </select>
                        {rangeErr?.includeLower && (
                          <span className="text-xs text-destructive">{rangeErr.includeLower.message}</span>
                        )}
                      </label>
                      <label className="grid gap-1 text-sm">
                        <span>Upper bound (exact decimal)</span>
                        <input
                          type="text"
                          inputMode="decimal"
                          autoComplete="off"
                          className={`${INPUT_CLASS} tabular-nums font-mono`}
                          placeholder="Optional"
                          aria-invalid={!!rangeErr?.upper}
                          {...register(`parameters.${index}.ranges.${rIdx}.upper`)}
                        />
                        {rangeErr?.upper && (
                          <span className="text-xs text-destructive">{rangeErr.upper.message}</span>
                        )}
                      </label>
                      <label className="grid gap-1 text-sm">
                        <span>Upper boundary</span>
                        <select
                          className={INPUT_CLASS}
                          aria-invalid={!!rangeErr?.includeUpper}
                          {...register(`parameters.${index}.ranges.${rIdx}.includeUpper`)}
                        >
                          <option value="">Not specified</option>
                          <option value="true">Inclusive (≤)</option>
                          <option value="false">Exclusive (&lt;)</option>
                        </select>
                        {rangeErr?.includeUpper && (
                          <span className="text-xs text-destructive">{rangeErr.includeUpper.message}</span>
                        )}
                      </label>
                    </div>
                  )}

                  <label className="grid gap-1 text-sm">
                    <span>Critical review note (optional)</span>
                    <input
                      className={INPUT_CLASS}
                      placeholder="Review note only — not an active alert threshold"
                      {...register(`parameters.${index}.ranges.${rIdx}.criticalReviewNote`)}
                    />
                  </label>
                </div>
              );
            })}
          </div>
        )}
      </div>
      </fieldset>
    </fieldset>
  );
}
