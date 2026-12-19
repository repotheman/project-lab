package com.labbuddy.organization.domain;

import com.labbuddy.organization.dto.Numbering;
import com.labbuddy.organization.dto.request.AssignmentRequest;
import com.labbuddy.organization.dto.request.BranchRequest;
import com.labbuddy.organization.dto.request.EmployeeRequest;
import com.labbuddy.organization.dto.request.EnrollmentRequest;
import com.labbuddy.organization.dto.request.ProfileRequest;
import com.labbuddy.organization.dto.request.RoleRequest;
import java.time.ZoneId;
import java.util.*;

public final class AdministrationRules {
    private AdministrationRules() {}

    public static boolean validSettings(String zone, String currency, List<Numbering> numbers) {
        if (zone!=null && !ZoneId.getAvailableZoneIds().contains(zone)) return false;
        if (currency!=null && Currency.getAvailableCurrencies().stream()
                .noneMatch(c -> c.getCurrencyCode().equals(currency) && c.getDefaultFractionDigits()>=0)) return false;
        if (numbers==null) return true;
        var kinds=new HashSet<String>();
        var prefixes=new HashSet<String>();
        return numbers.stream().allMatch(n -> kinds.add(n.kind()) && prefixes.add(n.prefix()));
    }

    public static boolean valid(Object request,UUID id) {
        return switch(request) {
            case ProfileRequest p -> validSettings(p.timezone(),p.currency(),p.numbering())
                && (p.name()==null || !p.name().isBlank())
                && !allNull(p.name(),p.contact(),p.registration(),p.accreditation(),p.currency(),p.timezone(),
                            p.mobileRequired(),p.numbering(),p.logoId());
            case BranchRequest b -> validSettings(b.timezone(),null,b.numbering()) && (b.name()==null || !b.name().isBlank())
                && (id==null ? b.expectedVersion()==null && b.managerId()!=null && b.name()!=null && b.code()!=null
                    && b.contact()!=null && b.timezone()!=null && Boolean.TRUE.equals(b.active())
                    : b.expectedVersion()!=null && b.managerId()==null &&
                      !allNull(b.name(),b.code(),b.contact(),b.timezone(),b.numbering(),b.active()));
            case EmployeeRequest e -> !allNull(e.displayName(),e.active()) && (e.displayName()==null || !e.displayName().isBlank());
            case RoleRequest r -> (id==null)==(r.expectedVersion()==null) && unique(r.permissionCodes());
            case AssignmentRequest a -> unique(a.roleIds());
            case EnrollmentRequest ignored -> true;
            default -> false;
        };
    }
    private static boolean allNull(Object... fields) { return Arrays.stream(fields).allMatch(Objects::isNull); }
    private static boolean unique(List<?> fields) { return new HashSet<>(fields).size()==fields.size(); }

}
