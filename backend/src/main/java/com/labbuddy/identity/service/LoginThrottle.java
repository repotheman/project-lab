package com.labbuddy.identity.service;

import com.labbuddy.identity.repository.IdentityRepository;
import com.labbuddy.identity.repository.ThrottleRepository;
import com.labbuddy.identity.security.Factors;
import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

@Component
class LoginThrottle {
    private final IdentityRepository store;
    private final ThrottleRepository limits;
    private final Factors factors;
    private final int threshold;

    LoginThrottle(IdentityRepository store, ThrottleRepository limits, Factors factors, @Value("${auth.failures:5}") int threshold) {
        this.store = store;
        this.limits = limits;
        this.factors = factors;
        this.threshold = threshold;
    }

    String reserve(String account, String source) {
        String name = factors.digest("name/" + account);
        String address = factors.digest("source/" + source);
        int retrySeconds = store.tx().execute(status -> {
            for (String bucket : List.of(address, name)) {
                int cap = bucket.equals(name) ? threshold : 10 * threshold;
                int retry = limits.reserve(bucket,cap);
                if (retry > 0) return retry;
            }
            return 0;
        });
        if (retrySeconds > 0) throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS) {
            @Override
            public org.springframework.http.HttpHeaders getHeaders() {
                var headers = new org.springframework.http.HttpHeaders();
                headers.set("Retry-After", Integer.toString(retrySeconds));
                return headers;
            }
        };
        return name;
    }

    void success(String bucket, String ip) {
        limits.success(bucket,factors.digest("source/" + ip));
    }
}
