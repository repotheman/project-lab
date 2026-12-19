package com.labbuddy.identity.controller;

import com.labbuddy.identity.dto.request.AuthenticationProofRequest;
import com.labbuddy.identity.dto.request.ContextRequest;
import com.labbuddy.identity.dto.request.LoginRequest;
import com.labbuddy.identity.dto.request.PasswordResetRequest;
import com.labbuddy.identity.dto.response.CsrfResponse;
import com.labbuddy.identity.dto.response.SessionResponse;
import com.labbuddy.identity.dto.response.WorkspaceResponse;
import com.labbuddy.identity.service.CredentialService;
import com.labbuddy.identity.service.SessionService;
import com.labbuddy.identity.security.BrowserSession;
import com.labbuddy.shared.tenancy.SessionAccess;
import com.labbuddy.shared.tenancy.TenantTransactions;
import java.util.*;
import jakarta.servlet.http.*;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.web.csrf.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1")
class AuthController {
    private final SessionService sessions;
    private final CredentialService credentials;
    private final TenantTransactions transactions;

    AuthController(SessionService sessions, CredentialService credentials, TenantTransactions transactions) {
        this.sessions = sessions;
        this.credentials = credentials;
        this.transactions = transactions;
    }

    @GetMapping("/auth/csrf")
    CsrfResponse csrf(CsrfToken token) {
        return new CsrfResponse(token.getToken());
    }

    @PostMapping("/auth/login")
    SessionResponse login(@Valid @RequestBody LoginRequest input, HttpServletRequest request) {
        var verified = credentials.verify(BrowserSession.host(request), input.login(), null, input.password(),
            input.otp(), request.getRemoteAddr());
        UUID ticket = UUID.randomUUID();
        var response = sessions.login(BrowserSession.ticket(request),ticket,BrowserSession.host(request),verified);
        BrowserSession.establish(request,ticket,response.idleSeconds());
        return response;
    }

    @PostMapping("/auth/logout")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void logout(HttpServletRequest request) {
        sessions.logout(BrowserSession.ticket(request));
        BrowserSession.invalidate(request);
    }

    @PostMapping("/auth/reset")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void reset(@Valid @RequestBody PasswordResetRequest input, HttpServletRequest request) {
        credentials.reset(input.code(),input.newPassword(),request.getRemoteAddr());
        sessions.logout(BrowserSession.ticket(request));
        BrowserSession.invalidate(request);
    }

    @GetMapping("/me")
    SessionResponse me(@AuthenticationPrincipal SessionAccess actor) {
        return sessions.current(actor);
    }

    @PostMapping("/auth/lock")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void lock(@AuthenticationPrincipal SessionAccess actor) {
        sessions.lock(actor);
    }

    @PostMapping({"/auth/unlock","/auth/reauth"})
    SessionResponse authenticate(@AuthenticationPrincipal SessionAccess actor, @Valid @RequestBody AuthenticationProofRequest input,
                               HttpServletRequest request, HttpServletResponse response) {
        if (actor.locked() != request.getServletPath().endsWith("/unlock"))
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        var verified = credentials.verify(BrowserSession.host(request),null,actor,input.password(),
            input.otp(),request.getRemoteAddr());
        var view = sessions.resume(actor,verified);
        rotate(request,response);
        return view;
    }

    @PostMapping("/context")
    SessionResponse context(@AuthenticationPrincipal SessionAccess actor, @Valid @RequestBody ContextRequest input,
                          @RequestHeader("X-Context-Revision") UUID revision,
                          HttpServletRequest request, HttpServletResponse response) {
        if (!actor.revision().equals(revision)) throw new ResponseStatusException(HttpStatus.CONFLICT);
        var view = sessions.select(actor,input.membershipId(),input.branchId());
        rotate(request,response);
        return view;
    }

    private void rotate(HttpServletRequest request, HttpServletResponse response) {
        request.changeSessionId();
        new HttpSessionCsrfTokenRepository().saveToken(null,request,response);
    }

    @GetMapping("/workspace")
    WorkspaceResponse workspace(@AuthenticationPrincipal SessionAccess actor,
                        @RequestHeader("X-Context-Revision") UUID revision) {
        return transactions.execute(actor,revision,"workspace.read",false,
            scope -> new WorkspaceResponse(scope.branch(),scope.label()));
    }
}
