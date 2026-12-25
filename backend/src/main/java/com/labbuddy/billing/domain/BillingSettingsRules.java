package com.labbuddy.billing.domain;

import java.math.BigDecimal;
import java.util.*;
import java.util.regex.Pattern;

/**
 * Pure validation, inheritance resolution, diffing, and isolated non-operational simulation
 * for Generic Billing Settings (Decision A).
 *
 * Strictly metadata only: never defines or computes tax basis, inclusive/exclusive tax,
 * currency minor-unit rules, rounding stages, discount stacking, discount-to-tax order,
 * price winner precedence, proportional allocation, invoices, payments, refunds, or credits.
 */
public final class BillingSettingsRules {
    public static final Pattern CODE_PATTERN = Pattern.compile("^[A-Z0-9_-]{1,24}$");
    public static final Pattern CURRENCY_PATTERN = Pattern.compile("^[A-Z0-9_-]{1,16}$");
    public static final Pattern DECIMAL_PATTERN = Pattern.compile("^[0-9]{1,18}(?:\\.[0-9]{1,8})?$");
    public static final int MAX_LIST = 30;
    public static final int MAX_LINKS = 50;
    public static final int MAX_REASON = 500;

    public static final List<String> UNRESOLVED_GATES = List.of(
        "Q08_TAX_BASIS_AND_INCLUSIVE_EXCLUSIVE_UNRESOLVED",
        "Q08_CURRENCY_MINOR_UNIT_AND_ROUNDING_UNRESOLVED",
        "Q08_DISCOUNT_STACKING_AND_TAX_ORDER_UNRESOLVED",
        "Q09_PRICE_WINNER_PRECEDENCE_AND_ALLOCATION_UNRESOLVED",
        "OPERATIONAL_INVOICING_PAYMENTS_REFUNDS_DISABLED"
    );

    private BillingSettingsRules() {}

    public enum Source { BRANCH_OVERRIDE, ORGANIZATION_DEFAULT, UNRESOLVED }

    public record PaymentMethod(String code, String label, boolean enabled, boolean requiresReference) {
        public PaymentMethod {
            code = normalizeCode(code, CODE_PATTERN);
            label = normalizeRequired(label, 80);
        }
    }

    public record PaymentWorkflow(boolean allowSplitPaymentDraft, boolean requireReferenceForNonCash,
                                  boolean allowPartialPaymentDraft) {}

    public record TaxCategory(String code, String label, boolean active, String description) {
        public TaxCategory {
            code = normalizeCode(code, CODE_PATTERN);
            label = normalizeRequired(label, 80);
            description = normalizeOptional(description, 240);
        }
    }

    public record EstimateMetadata(String label, Integer validityDuration, String validityUnit, String prefix,
                                   String numberingNote, boolean optionalContact, String terms,
                                   String footer, String printNote) {
        public EstimateMetadata {
            label=normalizeOptional(label,80);
            prefix=normalizeOptional(prefix,24);
            numberingNote=normalizeOptional(numberingNote,160);
            terms=normalizeOptional(terms,1000);
            footer=normalizeOptional(footer,500);
            printNote=normalizeOptional(printNote,500);
            if ((validityDuration==null)!=(validityUnit==null) || (validityDuration!=null &&
                (validityDuration<1 || validityDuration>999999 || !Set.of("HOURS","DAYS").contains(validityUnit))))
                throw new IllegalArgumentException("Estimate validity requires a positive duration and a supported unit");
        }
    }

    public record BillingWorkflow(String estimateNote, String receiptPrefixLabel, boolean allowDraftDiscountReference,
                                  EstimateMetadata estimateMetadata) {
        public BillingWorkflow(String estimateNote, String receiptPrefixLabel, boolean allowDraftDiscountReference) {
            this(estimateNote,receiptPrefixLabel,allowDraftDiscountReference,null);
        }
        public BillingWorkflow {
            estimateNote = normalizeOptional(estimateNote, 500);
            receiptPrefixLabel = normalizeOptional(receiptPrefixLabel, 24);
        }
    }

    public record Config(String currencyCode, String currencyDisplayLabel,
                         List<PaymentMethod> paymentMethods, PaymentWorkflow paymentWorkflow,
                         List<TaxCategory> taxCategories, BillingWorkflow billingWorkflow,
                         List<UUID> linkedRateCategoryIds, List<UUID> linkedDiscountDefinitionIds) {
        public Config {
            currencyCode = normalizeCode(currencyCode, CURRENCY_PATTERN);
            currencyDisplayLabel = normalizeOptional(currencyDisplayLabel, 64);
            paymentMethods = paymentMethods == null ? List.of() : List.copyOf(paymentMethods);
            taxCategories = taxCategories == null ? List.of() : List.copyOf(taxCategories);
            linkedRateCategoryIds = linkedRateCategoryIds == null ? List.of() : List.copyOf(linkedRateCategoryIds);
            linkedDiscountDefinitionIds = linkedDiscountDefinitionIds == null ? List.of() : List.copyOf(linkedDiscountDefinitionIds);
            Objects.requireNonNull(paymentWorkflow, "paymentWorkflow required");
            Objects.requireNonNull(billingWorkflow, "billingWorkflow required");
            if (paymentMethods.size() > MAX_LIST) throw new IllegalArgumentException("Too many payment methods");
            if (taxCategories.size() > MAX_LIST) throw new IllegalArgumentException("Too many tax categories");
            if (linkedRateCategoryIds.size() > MAX_LINKS || linkedDiscountDefinitionIds.size() > MAX_LINKS)
                throw new IllegalArgumentException("Too many linked references");
            ensureUnique(paymentMethods.stream().map(PaymentMethod::code).toList(), "payment method");
            ensureUnique(taxCategories.stream().map(TaxCategory::code).toList(), "tax category");
            if (new HashSet<>(linkedRateCategoryIds).size() != linkedRateCategoryIds.size()
                || linkedRateCategoryIds.stream().anyMatch(Objects::isNull))
                throw new IllegalArgumentException("Duplicate or null linked rate category");
            if (new HashSet<>(linkedDiscountDefinitionIds).size() != linkedDiscountDefinitionIds.size()
                || linkedDiscountDefinitionIds.stream().anyMatch(Objects::isNull))
                throw new IllegalArgumentException("Duplicate or null linked discount definition");
        }
    }

    public record FieldChange(String field, String previousValue, String nextValue, String change) {}

    public record SimulationOutcome(boolean operational, String source, String currencyCode,
                                    String echoedSampleAmount, boolean paymentMethodFound,
                                    boolean paymentMethodEnabled, boolean referenceRequired,
                                    boolean taxCategoryFound, boolean taxCategoryActive,
                                    List<String> unresolvedGates, List<String> notes) {}

    public static String normalizeCode(String raw, Pattern pattern) {
        if (raw == null || raw.isBlank()) throw new IllegalArgumentException("Code required");
        String code = raw.strip().toUpperCase(Locale.ROOT);
        if (!pattern.matcher(code).matches()) throw new IllegalArgumentException("Invalid code: " + code);
        return code;
    }

    public static String normalizeRequired(String raw, int maxLen) {
        if (raw == null || raw.isBlank()) throw new IllegalArgumentException("Required text");
        String trimmed = raw.strip();
        if (trimmed.length() > maxLen) throw new IllegalArgumentException("Text exceeds max length " + maxLen);
        return trimmed;
    }

    public static String normalizeOptional(String raw, int maxLen) {
        if (raw == null || raw.isBlank()) return null;
        String trimmed = raw.strip();
        if (trimmed.length() > maxLen) throw new IllegalArgumentException("Text exceeds max length " + maxLen);
        return trimmed;
    }

    public static String parsePlainDecimalOrNull(String raw) {
        if (raw == null || raw.isBlank()) return null;
        String trimmed = raw.strip();
        if (!DECIMAL_PATTERN.matcher(trimmed).matches())
            throw new IllegalArgumentException("Invalid plain decimal string");
        return new BigDecimal(trimmed).toPlainString();
    }

    public static Source resolveSource(Config orgDefault, boolean overrideAllowed, Config branchOverride) {
        if (branchOverride != null && overrideAllowed) return Source.BRANCH_OVERRIDE;
        if (orgDefault != null) return Source.ORGANIZATION_DEFAULT;
        return Source.UNRESOLVED;
    }

    public static SimulationOutcome simulate(Source source, Config effective, String paymentMethodCode,
                                             String taxCategoryCode, String rawSampleAmount) {
        String echoed = parsePlainDecimalOrNull(rawSampleAmount);
        var notes = new ArrayList<String>();
        notes.add("Isolated draft simulation only. Zero tax, rounding, discount stacking, allocation, invoice, payment, or refund calculation was performed.");
        if (effective == null || source == Source.UNRESOLVED) {
            notes.add("No organization billing settings draft is saved yet.");
            return new SimulationOutcome(false, Source.UNRESOLVED.name(), null, echoed,
                false, false, false, false, false, UNRESOLVED_GATES, List.copyOf(notes));
        }
        String pmCode = paymentMethodCode == null || paymentMethodCode.isBlank() ? null : paymentMethodCode.strip().toUpperCase(Locale.ROOT);
        boolean pmFound = false, pmEnabled = false, refRequired = false;
        if (pmCode != null) {
            var match = effective.paymentMethods().stream().filter(m -> m.code().equals(pmCode)).findFirst();
            if (match.isPresent()) {
                pmFound = true;
                pmEnabled = match.get().enabled();
                refRequired = match.get().requiresReference()
                    || (effective.paymentWorkflow().requireReferenceForNonCash() && !"CASH".equals(pmCode));
                notes.add("Payment method " + pmCode + " is " + (pmEnabled ? "enabled" : "disabled")
                    + " in the " + source.name() + " draft"
                    + (refRequired ? " and flags a reference field." : "."));
            } else {
                notes.add("Payment method " + pmCode + " is not defined in the active draft.");
            }
        }
        String taxCode = taxCategoryCode == null || taxCategoryCode.isBlank() ? null : taxCategoryCode.strip().toUpperCase(Locale.ROOT);
        boolean taxFound = false, taxActive = false;
        if (taxCode != null) {
            var match = effective.taxCategories().stream().filter(t -> t.code().equals(taxCode)).findFirst();
            if (match.isPresent()) {
                taxFound = true;
                taxActive = match.get().active();
                notes.add("Tax category metadata " + taxCode + " is " + (taxActive ? "active" : "inactive")
                    + ". Tax calculation remains disabled until Q08 qualified validation.");
            } else {
                notes.add("Tax category metadata " + taxCode + " is not defined in the active draft.");
            }
        }
        if (echoed != null) {
            notes.add("Sample input amount " + echoed + " (" + effective.currencyCode()
                + ") preserved verbatim with exact decimal precision; no math applied.");
        }
        return new SimulationOutcome(false, source.name(), effective.currencyCode(), echoed,
            pmFound, pmEnabled, refRequired, taxFound, taxActive, UNRESOLVED_GATES, List.copyOf(notes));
    }

    public static List<FieldChange> compare(boolean prevInherited, Boolean prevOverrideAllowed, Config prev,
                                            boolean nextInherited, Boolean nextOverrideAllowed, Config next) {
        var out = new ArrayList<FieldChange>();
        cmp(out, "inherited", String.valueOf(prevInherited), String.valueOf(nextInherited));
        cmp(out, "branchOverrideAllowed", str(prevOverrideAllowed), str(nextOverrideAllowed));
        cmp(out, "currencyCode", prev == null ? null : prev.currencyCode(), next == null ? null : next.currencyCode());
        cmp(out, "currencyDisplayLabel", prev == null ? null : prev.currencyDisplayLabel(),
            next == null ? null : next.currencyDisplayLabel());
        cmp(out, "paymentMethods", fmtMethods(prev), fmtMethods(next));
        cmp(out, "paymentWorkflow", prev == null ? null : fmtPayWf(prev.paymentWorkflow()),
            next == null ? null : fmtPayWf(next.paymentWorkflow()));
        cmp(out, "taxCategories", fmtTax(prev), fmtTax(next));
        cmp(out, "billingWorkflow", prev == null ? null : fmtBillWf(prev.billingWorkflow()),
            next == null ? null : fmtBillWf(next.billingWorkflow()));
        cmp(out,"estimateMetadata",prev==null ? null : Objects.toString(prev.billingWorkflow().estimateMetadata(),null),
            next==null ? null : Objects.toString(next.billingWorkflow().estimateMetadata(),null));
        cmp(out, "linkedRateCategoryIds", prev == null ? null : prev.linkedRateCategoryIds().toString(),
            next == null ? null : next.linkedRateCategoryIds().toString());
        cmp(out, "linkedDiscountDefinitionIds", prev == null ? null : prev.linkedDiscountDefinitionIds().toString(),
            next == null ? null : next.linkedDiscountDefinitionIds().toString());
        return List.copyOf(out);
    }

    private static String fmtMethods(Config c) {
        if (c == null) return null;
        return c.paymentMethods().stream()
            .map(m -> m.code() + ":" + m.label() + (m.enabled() ? "[on]" : "[off]")
                + (m.requiresReference() ? "[ref]" : ""))
            .toList().toString();
    }

    private static String fmtTax(Config c) {
        if (c == null) return null;
        return c.taxCategories().stream()
            .map(t -> t.code() + ":" + t.label() + (t.active() ? "[active]" : "[inactive]"))
            .toList().toString();
    }

    private static String fmtPayWf(PaymentWorkflow w) {
        return "split=" + w.allowSplitPaymentDraft() + ", nonCashRef=" + w.requireReferenceForNonCash()
            + ", partial=" + w.allowPartialPaymentDraft();
    }

    private static String fmtBillWf(BillingWorkflow w) {
        return "prefix=" + str(w.receiptPrefixLabel()) + ", discountRef=" + w.allowDraftDiscountReference()
            + ", note=" + str(w.estimateNote());
    }

    private static String str(Object o) { return o == null ? null : o.toString(); }

    private static void cmp(List<FieldChange> out, String field, String before, String after) {
        if (!Objects.equals(before, after)) {
            out.add(new FieldChange(field, before, after,
                before == null ? "ADDED" : after == null ? "REMOVED" : "CHANGED"));
        }
    }

    private static void ensureUnique(List<String> codes, String label) {
        if (new HashSet<>(codes).size() != codes.size()) {
            throw new IllegalArgumentException("Duplicate " + label + " code");
        }
    }
}
