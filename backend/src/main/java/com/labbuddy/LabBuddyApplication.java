package com.labbuddy;

import org.flywaydb.core.Flyway;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.security.autoconfigure.UserDetailsServiceAutoConfiguration;

@SpringBootApplication(exclude = UserDetailsServiceAutoConfiguration.class)
public class LabBuddyApplication {
    public static void main(String[] args) {
        if (args.length == 1 && args[0].equals("provision")) {
            com.labbuddy.identity.operator.Provisioning.operate();
            return;
        }
        if (args.length == 1 && args[0].equals("recover")) {
            com.labbuddy.identity.operator.AccountRecovery.operate();
            return;
        }
        if (args.length == 1 && args[0].equals("migrate")) {
            Flyway.configure()
                .dataSource(required("DB_URL"), required("MIGRATION_DB_USER"), required("MIGRATION_DB_PASSWORD"))
                .cleanDisabled(true).load().migrate();
            return;
        }
        SpringApplication.run(LabBuddyApplication.class, args);
    }

    private static String required(String name) {
        String value = System.getenv(name);
        if (value == null || value.isBlank()) throw new IllegalStateException("Missing " + name);
        return value;
    }
}
