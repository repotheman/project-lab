package com.labbuddy.identity.service;

import com.labbuddy.identity.dto.response.ScopeResponse;
import com.labbuddy.identity.repository.IdentityRepository;
import com.labbuddy.identity.security.Factors;
import com.labbuddy.shared.tenancy.SessionAccess;
import java.time.Clock;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.argon2.Argon2PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
public class CredentialService {
    private final IdentityRepository store;
    private final LoginThrottle throttle;
    private final Argon2PasswordEncoder encoder;
    private final Factors factors;
    private final Clock clock;
    private final String dummy;

    CredentialService(IdentityRepository store, LoginThrottle throttle, Argon2PasswordEncoder encoder,
                Factors factors, Clock clock) {
        this.store = store;
        this.throttle = throttle;
        this.encoder = encoder;
        this.factors = factors;
        this.clock = clock;
        dummy = encoder.encode(UUID.randomUUID().toString());
    }

    public record Verified(UUID id, long epoch, List<ScopeResponse> scopes, boolean totpVerified) {}

    public Verified verify(String host, String login, SessionAccess current, String password, String otp, String ip) {
        UUID id = current != null ? current.userId() : store.resolve(host,login.toLowerCase(Locale.ROOT));
        String bucket = throttle.reserve(id == null ? host + "/" + login.toLowerCase(Locale.ROOT) : id.toString(), ip);
        var account = store.activeAccount(id);
        if (!encoder.matches(password, account == null ? dummy : account.hash()) || account == null) {
            throw denied(id);
        }
        var scopes = store.scopes(id, null, null);
        if (scopes.isEmpty() || (current != null && account.epoch() != current.epoch())) throw denied(id);
        boolean totpVerified = account.secret() != null;
        if (totpVerified) {
            long step = factors.match(id, account.secret(), otp, clock.instant().getEpochSecond());
            if (step < 0 || !store.acceptStep(account,step)) throw denied(id);
        } else if (scopes.stream().anyMatch(ScopeResponse::privileged)) {
            throw denied(id);
        }
        if (encoder.upgradeEncoding(account.hash())) {
            // A concurrent reset or rehash must win over this login.
            store.rehash(account,encoder.encode(password));
        }
        throttle.success(bucket, ip);
        return new Verified(id, account.epoch(), scopes, totpVerified);
    }

    private ResponseStatusException denied(UUID actor) {
        store.event(actor,"AUTH_DENIED");
        return new ResponseStatusException(HttpStatus.UNAUTHORIZED);
    }

    public void reset(String code, String password, String ip) {
        String digest = factors.digest("reset/" + code);
        String bucket = throttle.reserve(digest, ip);
        if (password.codePointCount(0,password.length()) < 15 || password.codePointCount(0,password.length()) > 128
                || password.isBlank()) throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT);
        UUID id = store.recoverySubject(digest).orElseThrow(() ->
            new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT));
        String hash = encoder.encode(password);
        store.tx().executeWithoutResult(status -> {
            if (!store.consume(id,digest)) throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT);
            store.reset(id,hash);
            store.event(id,"PASSWORD_RESET");
        });
        throttle.success(bucket, ip);
    }
}
