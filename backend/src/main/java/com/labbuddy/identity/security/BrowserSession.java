package com.labbuddy.identity.security;

import java.util.Locale;
import java.util.UUID;
import jakarta.servlet.http.HttpServletRequest;

/** Only the opaque ticket is stored in the browser's server-side session. */
public final class BrowserSession {
    private BrowserSession() {}

    public static String host(HttpServletRequest request) {
        return request.getServerName().toLowerCase(Locale.ROOT);
    }

    public static UUID ticket(HttpServletRequest request) {
        var session = request.getSession(false);
        return session == null ? null : (UUID) session.getAttribute("ticket");
    }

    public static void establish(HttpServletRequest request, UUID ticket, int idleSeconds) {
        invalidate(request);
        var session = request.getSession(true);
        session.setMaxInactiveInterval(idleSeconds);
        session.setAttribute("ticket",ticket);
    }

    public static void invalidate(HttpServletRequest request) {
        var old = request.getSession(false);
        if (old != null) old.invalidate();
    }
}
