package com.labbuddy.identity.config;

import com.labbuddy.identity.repository.IdentityRepository;
import com.zaxxer.hikari.HikariDataSource;
import java.time.Clock;
import javax.sql.DataSource;
import org.springframework.beans.factory.annotation.*;
import org.springframework.context.annotation.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.support.JdbcTransactionManager;
import org.springframework.security.crypto.argon2.Argon2PasswordEncoder;
import org.springframework.session.jdbc.config.annotation.*;
import org.springframework.session.jdbc.config.annotation.web.http.EnableJdbcHttpSession;
import org.springframework.session.web.http.DefaultCookieSerializer;
import org.springframework.transaction.support.TransactionTemplate;

@Configuration
@EnableJdbcHttpSession
class IdentityConfig {
    @Bean(defaultCandidate = false, destroyMethod = "close")
    @SpringSessionDataSource
    HikariDataSource identityPool(@Value("${spring.datasource.url}") String url,
                                  @Value("${IDENTITY_DB_PASSWORD}") String password) {
        var pool = new HikariDataSource();
        pool.setJdbcUrl(url);
        pool.setUsername("lab_identity");
        pool.setPassword(password);
        pool.setMaximumPoolSize(6);
        pool.setConnectionTimeout(3000);
        return pool;
    }

    @Bean(defaultCandidate = false)
    @SpringSessionTransactionManager
    JdbcTransactionManager identityManager(@Qualifier("identityPool") DataSource pool) {
        return new JdbcTransactionManager(pool);
    }

    @Bean
    IdentityRepository identityRepository(@Qualifier("identityPool") DataSource pool,
                                @Qualifier("identityManager") JdbcTransactionManager tx) {
        return new IdentityRepository(new JdbcTemplate(pool), new TransactionTemplate(tx));
    }

    @Bean
    DefaultCookieSerializer cookieSerializer(@Value("${COOKIE_SECURE:true}") boolean secure) {
        var cookie = new DefaultCookieSerializer();
        cookie.setCookieName("LABSESSION");
        cookie.setUseHttpOnlyCookie(true);
        cookie.setUseSecureCookie(secure);
        cookie.setCookiePath("/");
        cookie.setSameSite("Lax");
        return cookie;
    }

    @Bean
    Clock clock() { return Clock.systemUTC(); }

    @Bean
    Argon2PasswordEncoder encoder() {
        return new Argon2PasswordEncoder(16, 32, 1, 19456, 2);
    }
}
