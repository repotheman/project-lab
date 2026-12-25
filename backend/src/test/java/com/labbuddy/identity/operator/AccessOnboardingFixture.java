package com.labbuddy.identity.operator;

import com.labbuddy.identity.security.Factors;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.support.JdbcTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/** Exercises offline onboarding alongside real HTTP enrollment without writing person mappings in tests. */
public final class AccessOnboardingFixture {
    private AccessOnboardingFixture() {}

    public static UUID issueProof(JdbcTemplate db, Factors factors, String host, String login,
                                  UUID user, UUID verifiedPerson) {
        return Provisioning.issue(store(db), factors, new Provisioning.Request(
            UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), host, login, user,
            null, null, null, null), new char[0], verifiedPerson).proof();
    }

    public static void bind(JdbcTemplate db, String host, UUID member, UUID person, Boolean enable) {
        configure(db, host, member, person, enable, java.util.List.of());
    }

    public static void interruptEnable(JdbcTemplate db, String host, UUID member, UUID person) {
        configure(db, host, member, person, true, java.util.List.of(
            new AccessSetup.ScopeGrant(null, "missing.permission", AccessSetup.Action.GRANT, true, "Synthetic failure")));
    }

    private static void configure(JdbcTemplate db, String host, UUID member, UUID person, Boolean enable,
                                  java.util.List<AccessSetup.ScopeGrant> scopes) {
        AccessSetup.configure(store(db), new AccessSetup.Request(UUID.randomUUID(), UUID.randomUUID(),
            UUID.randomUUID(), UUID.randomUUID(), host, member, person, enable, scopes));
    }

    private static OperatorDatabase store(JdbcTemplate db) {
        return new OperatorDatabase(db, new TransactionTemplate(new JdbcTransactionManager(db.getDataSource())));
    }
}
