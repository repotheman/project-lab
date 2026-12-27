package com.labbuddy.billing.service;

import com.labbuddy.billing.domain.FinancialAmounts;
import com.labbuddy.billing.dto.FinancialModels.*;
import com.labbuddy.billing.exception.BillingConflict;
import com.labbuddy.billing.repository.DiscountDraftMasterRepository;
import com.labbuddy.billing.repository.BillingSettingsRepository;
import com.labbuddy.billing.repository.FinancialRepository.Policy;
import com.labbuddy.reception.dto.response.ReceptionSelection;
import com.labbuddy.reception.service.EstimateDraftService;
import com.labbuddy.shared.tenancy.SessionAccess;
import com.labbuddy.shared.tenancy.TenantTransactions;
import com.labbuddy.shared.tenancy.TenantTransactions.Scope;
import java.math.BigDecimal;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

@Service
public record FinancialQuoteService(TenantTransactions tx, EstimateDraftService reception,
                                    DiscountDraftMasterRepository discounts, BillingSettingsRepository settings,
                                    Clock clock, JsonMapper json) {
    Quote calculate(SessionAccess user, UUID revision, Scope scope, Policy policy, Selection input) {
        require(user,revision,"catalog.read");
        require(user,revision,"price.read");
        if (input.selections().isEmpty() || input.selections().size()>50
            || new HashSet<>(input.selections()).size()!=input.selections().size())
            throw invalid("FINANCE_DUPLICATE_SELECTION");
        Map<UUID,ReceptionSelection> available=new HashMap<>();
        reception.financeSelections(scope,input.selections(),clock.instant())
            .forEach(line->available.put(line.configurationRevision(),line));
        var lines=new ArrayList<Line>();
        var covered=new HashSet<String>();
        var total=BigDecimal.ZERO.setScale(policy.scale());
        List<UUID> restrictionRevisions=List.of();
        if (input.discount()!=null && input.selections().size()!=1) throw invalid("FINANCE_DISCOUNT_ALLOCATION_UNRESOLVED");
        for (UUID id:input.selections()) {
            var selected=available.get(id);
            if (selected==null) throw invalid("FINANCE_CONFIGURATION_UNAVAILABLE");
            if (!"TEST".equals(selected.kind())) require(user,revision,"package.read");
            for (var component:selected.components())
                if (!covered.add(component.code())) throw invalid("FINANCE_OVERLAP");
            if (selected.price()==null || !policy.currency().equals(selected.price().currency()))
                throw invalid("FINANCE_PRICE_UNAVAILABLE");
            var rate=exactRate(selected.price().amount(),policy);
            var applied=input.discount()==null ? new AppliedDiscount(BigDecimal.ZERO.setScale(policy.scale()),List.of())
                : discount(user,revision,scope,policy,rate,input.discount());
            var discount=applied.amount();
            restrictionRevisions=applied.restrictionIds();
            var amounts=FinancialAmounts.charge(rate,discount,policy.tax(),policy.inclusive(),policy.scale(),policy.rounding());
            if (amounts.total().precision()-amounts.total().scale()>18) throw invalid("FINANCE_AMOUNT_LIMIT");
            total=total.add(amounts.total());
            if (total.precision()-total.scale()>18) throw invalid("FINANCE_AMOUNT_LIMIT");
            lines.add(new Line(id,selected.price().revision(),selected.kind(),selected.code(),selected.name(),
                selected.components().stream().map(ReceptionSelection.Component::revision).toList(),
                rate.toPlainString(),discount.toPlainString(),amounts.tax().toPlainString(),amounts.total().toPlainString()));
        }
        UUID settingsRevision=effectiveSettings(user,revision,scope);
        var quote=new Quote(policy.id(),settingsRevision,policy.currency(),List.copyOf(lines),input.discount(),
            restrictionRevisions,total.toPlainString(),null);
        return new Quote(quote.policy(),quote.settingsRevision(),quote.currency(),quote.lines(),quote.discount(),
            quote.discountRestrictions(),quote.total(),
            digest(json.writeValueAsBytes(quote)));
    }

    private UUID effectiveSettings(SessionAccess user, UUID revision, Scope scope) {
        if (!tx.hasPermission(user,revision,"billing.settings.read",false)
            && !tx.hasPermission(user,revision,"billing.settings.read",true)) return null;
        var defaults=settings.history(scope.organization(),null,1);
        if (defaults.isEmpty()) return null;
        var parent=defaults.getFirst();
        var overrides=settings.history(scope.organization(),scope.branch(),1);
        if (Boolean.TRUE.equals(parent.branchOverrideAllowed()) && !overrides.isEmpty()) {
            var branch=overrides.getFirst();
            if (!branch.inherited() && parent.id().equals(branch.parentRevisionId())) return branch.id();
        }
        return parent.id();
    }

    private record AppliedDiscount(BigDecimal amount, List<UUID> restrictionIds) {}

    private AppliedDiscount discount(SessionAccess user, UUID revision, Scope scope, Policy policy, BigDecimal rate, Discount input) {
        require(user,revision,"discount.apply");
        require(user,revision,"discount.read");
        if (!tx.hasEnrolledMfa()) throw new ResponseStatusException(HttpStatus.FORBIDDEN,"MFA_ENROLLMENT_REQUIRED");
        try {
            var now=clock.instant();
            var organization=discounts.currentFinancialRevision(scope.organization(),input.definition(),null,now);
            var branch=discounts.currentFinancialRevision(scope.organization(),input.definition(),scope.branch(),now);
            if (!organization.filter(input.organizationRevision()::equals).isPresent()
                || !Objects.equals(input.branchRevision(),branch.orElse(null))) throw invalid("FINANCE_DISCOUNT_CHANGED");
            var effective=discounts.previewEffective(scope.organization(),input.definition(),scope.branch(),
                input.organizationRevision(),input.branchRevision(),user.membershipId(),"discount.apply",now,now);
            boolean percent="PERCENT".equals(input.kind());
            var requested=FinancialAmounts.parse(input.amount(),percent ? 6 : policy.scale());
            if (!(percent ? "PERCENTAGE" : "FIXED_AMOUNT").equals(effective.kind())
                || !effective.entryModes().contains("ALLOW_MANUAL")
                || effective.requiredChecks().contains("APPROVAL_REF")
                || effective.requiredChecks().stream().anyMatch(check->!Set.of("BASELINE","REASON").contains(check))
                || !(percent ? "PERCENT" : policy.currency()).equals(effective.unit())
                || requested.signum()<=0 || requested.compareTo(new BigDecimal(effective.maxValue()))>0
                || percent && requested.compareTo(BigDecimal.valueOf(100))>0)
                throw invalid("FINANCE_DISCOUNT_DENIED");
            var value=percent ? rate.multiply(requested).movePointLeft(2).setScale(policy.scale(),policy.rounding()) : requested;
            if (value.compareTo(rate)>0) throw invalid("FINANCE_DISCOUNT_DENIED");
            return new AppliedDiscount(value,effective.appliedRestrictions().stream()
                .map(source->source.restrictionId()).distinct().sorted().toList());
        } catch (BillingConflict | IllegalArgumentException denied) {
            throw invalid("FINANCE_DISCOUNT_DENIED");
        }
    }

    private static BigDecimal exactRate(String amount, Policy policy) {
        try {
            var rate=new BigDecimal(amount).setScale(policy.scale());
            if (rate.signum()<0 || rate.precision()-rate.scale()>18) throw new ArithmeticException();
            return rate;
        } catch (ArithmeticException | NumberFormatException invalid) {
            throw invalid("FINANCE_PRICE_PRECISION");
        }
    }

    private void require(SessionAccess user, UUID revision, String code) {
        if (!tx.hasPermission(user,revision,code,false)) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    }

    private static ResponseStatusException invalid(String code) {
        return new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT,code);
    }

    private static String digest(byte[] bytes) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }
}
