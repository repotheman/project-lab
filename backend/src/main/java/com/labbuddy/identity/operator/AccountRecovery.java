package com.labbuddy.identity.operator;

import com.labbuddy.identity.security.Factors;
import java.io.Console;
import java.security.SecureRandom;
import java.util.*;
import org.bouncycastle.util.encoders.Base32;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.support.JdbcTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/** Offline operator process. Never expose credentials or recovery output via HTTP or application logs. */
public final class AccountRecovery {
    private AccountRecovery() {}

    public static void operate() {
        Console console = System.console();
        if (console == null) throw new IllegalStateException("Interactive operator terminal required");
        var source = new DriverManagerDataSource(System.getenv("DB_URL"), "lab_migrator",
            Objects.requireNonNull(System.getenv("MIGRATION_DB_PASSWORD")));
        var store = new OperatorDatabase(new JdbcTemplate(source),
            new TransactionTemplate(new JdbcTransactionManager(source)));
        var factors = new Factors(Objects.requireNonNull(System.getenv("AUTH_KEY")));
        UUID user = UUID.fromString(console.readLine("Verified global user UUID: "));
        UUID operator = UUID.fromString(console.readLine("Responsible operator user UUID: "));
        UUID proof = UUID.fromString(console.readLine("Independent identity verification record UUID: "));
        String command = console.readLine("Type RESET, BACKUP or ENROLL to proceed: ");
        String secret = issue(store, factors, user, operator, proof, command);
        console.printf("Deliver once through the verified private channel: %s%n", secret);
    }

    static String issue(OperatorDatabase store, Factors factors, UUID user, UUID operator, UUID proof, String command) {
        return store.tx().execute(status -> {
            if (!List.of("RESET","BACKUP","ENROLL").contains(command)) throw new IllegalArgumentException();
            var db = store.db();
            db.queryForObject("select id from users where id=? and active for update",UUID.class,user);
            db.update("delete from recovery_tokens where user_id=?",user);
            String output;
            if (command.equals("ENROLL")) {
                byte[] seed = new byte[20];
                new SecureRandom().nextBytes(seed);
                db.update("update users set mfa_secret=?,last_step=-1,security_epoch=security_epoch+1 where id=?",
                    factors.seal(user,seed),user);
                output = Base32.toBase32String(seed);
                Arrays.fill(seed,(byte) 0);
            } else {
                byte[] random = new byte[32];
                new SecureRandom().nextBytes(random);
                output = Base64.getUrlEncoder().withoutPadding().encodeToString(random);
                db.update("""
                    insert into recovery_tokens(digest,user_id,expires_at)
                    values(?,?,now()+? * interval '1 minute')
                    """,factors.digest("reset/" + output),user,command.equals("RESET") ? 15 : 43200);
            }
            db.update("""
                insert into security_events(actor_id,action,correlation_id,subject_id)
                values(?,?,?,?)
                """,operator,"ISSUE_" + command,proof,user);
            return output;
        });
    }
}
