package com.labbuddy.patient.domain;

import com.labbuddy.patient.dto.request.PatientRequest;
import com.labbuddy.patient.dto.request.PatientRequest.*;
import java.time.LocalDate;
import java.util.*;

public final class PatientRules {
    private PatientRules() {}

    public static String clean(String input) {
        return input == null ? "" : input.strip().replaceAll("\\s+", " ");
    }

    public static String normalize(Contact contact) {
        String text = clean(contact.value());
        return switch (contact.kind()) {
            case MOBILE -> text.matches("[+]?[0-9() .-]+") ? text.replaceAll("[^0-9]", "") : "";
            case EMAIL, ADDRESS -> text.toLowerCase(Locale.ROOT);
        };
    }

    public static boolean valid(PatientRequest p, LocalDate today, boolean required) {
        if ((p.age()==null)==(p.birthDate()==null)) return false;
        if ((p.age()==null ? p.birthDate() : p.age().observedOn()).isAfter(today)) return false;
        Set<String> values = new HashSet<>();
        boolean mobile = false;
        for (Contact c : p.contacts()) {
            String value = normalize(c);
            if (value.isEmpty() || !values.add(c.kind()+":"+value)) return false;
            if (c.kind()==Kind.MOBILE) {
                if (!value.matches("[0-9]{5,15}")) return false;
                mobile = true;
            }
            if (c.kind()==Kind.EMAIL && !value.matches("[^@\\s]+@[^@\\s]+\\.[^@\\s]+")) return false;
        }
        return !required || mobile;
    }
}
