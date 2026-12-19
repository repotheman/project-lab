package com.labbuddy.shared.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

@Component
public record AuthPolicy(
    @Value("${auth.lock-seconds:300}") int lockSeconds,
    @Value("${auth.idle-seconds:1800}") int idleSeconds,
    @Value("${auth.absolute-seconds:43200}") int absoluteSeconds,
    @Value("${auth.max-sessions:0}") int maxSessions,
    @Value("${auth.fresh-seconds:300}") int freshSeconds) {
    public AuthPolicy {
        if (lockSeconds < 1 || lockSeconds >= idleSeconds || absoluteSeconds < idleSeconds
                || maxSessions < 0 || freshSeconds < 1) throw new IllegalArgumentException("Invalid session policy");
    }
}
