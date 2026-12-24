package com.labbuddy.identity.service;

import com.labbuddy.identity.dto.response.ScopeResponse;
import com.labbuddy.identity.dto.response.SessionResponse;
import com.labbuddy.identity.repository.IdentityRepository;
import com.labbuddy.identity.repository.TicketRepository;
import com.labbuddy.shared.config.AuthPolicy;
import com.labbuddy.shared.tenancy.SessionAccess;
import java.time.*;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
public class SessionService {
    private final IdentityRepository store;
    private final TicketRepository tickets;
    private final AuthPolicy policy;
    private final Clock clock;

    SessionService(IdentityRepository store, TicketRepository tickets, AuthPolicy policy, Clock clock) {
        this.store = store;
        this.tickets = tickets;
        this.policy = policy;
        this.clock = clock;
    }

    private SessionResponse view(SessionAccess access, List<ScopeResponse> scopes) {
        return new SessionResponse(access.userId(), access.revision(), access.membershipId(), access.branchId(),
            scopes,policy.lockSeconds(),policy.idleSeconds());
    }

    public SessionResponse current(SessionAccess access) {
        return view(access, store.scopes(access.userId(),null,null));
    }

    public SessionAccess resolve(UUID ticket, String host) {
        if (ticket == null) return null;
        return store.tx().execute(status -> {
            var list = tickets.lockTicket(ticket,host);
            if (list.isEmpty()) return null;
            var state = list.getFirst();
            var access = state.access();
            Instant now = clock.instant();
            if (!state.expires().isAfter(now) || !state.activity().plusSeconds(policy.idleSeconds()).isAfter(now)) {
                revoke(ticket,access.userId(),"EXPIRED");
                return null;
            }
            if (access.membershipId() != null) {
                var scopes = store.scopes(access.userId(),access.membershipId(),access.branchId());
                if (scopes.size()!=1 || scopes.getFirst().authorizationVersion()!=state.version()) {
                    revoke(ticket,access.userId(),"ACCESS_REVOKED");
                    return null;
                }
            }
            if (access.locked()) return access;
            if (!state.activity().plusSeconds(policy.lockSeconds()).isAfter(now)) {
                lock(access);
                return new SessionAccess(ticket,access.userId(),access.membershipId(),access.branchId(),
                    access.revision(),true,access.epoch());
            }
            tickets.touch(ticket);
            return access;
        });
    }

    public SessionResponse login(UUID prior, UUID id, String host, CredentialService.Verified actor) {
        var scope = actor.scopes().size()==1 ? actor.scopes().getFirst() : null;
        var access = new SessionAccess(id,actor.id(),scope==null?null:scope.membershipId(),
            scope==null?null:scope.branchId(),UUID.randomUUID(),false,actor.epoch());
        store.tx().executeWithoutResult(status -> {
            tickets.open(access,prior,host,scope,policy,actor.totpVerified());
            store.event(actor.id(),"LOGIN");
        });
        return view(access,actor.scopes());
    }

    public SessionResponse select(SessionAccess actor, UUID membershipId, UUID branchId) {
        var choices = store.scopes(actor.userId(),null,null);
        var choice = choices.stream().filter(s -> s.membershipId().equals(membershipId)
            && s.branchId().equals(branchId)).findFirst().orElseThrow(() -> new ResponseStatusException(HttpStatus.FORBIDDEN));
        if (choice.privileged() && !tickets.enrolled(actor.userId())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        UUID next = UUID.randomUUID();
        store.tx().executeWithoutResult(status -> {
            changed(tickets.select(actor,choice,next));
            store.event(actor.userId(),"CONTEXT_SELECTED");
        });
        return new SessionResponse(actor.userId(),next,membershipId,branchId,choices,policy.lockSeconds(),policy.idleSeconds());
    }

    public SessionResponse resume(SessionAccess actor, CredentialService.Verified verified) {
        UUID next = UUID.randomUUID();
        store.tx().executeWithoutResult(status -> {
            changed(tickets.resume(actor,verified.epoch(),next,verified.totpVerified()));
            store.event(actor.userId(),actor.locked() ? "UNLOCK" : "REAUTH");
        });
        return new SessionResponse(actor.userId(),next,actor.membershipId(),actor.branchId(),verified.scopes(),
            policy.lockSeconds(),policy.idleSeconds());
    }

    public void lock(SessionAccess actor) {
        store.tx().executeWithoutResult(status -> {
            changed(tickets.lock(actor));
            store.event(actor.userId(),"LOCK");
        });
    }

    public void logout(UUID id) {
        if (id!=null) store.tx().executeWithoutResult(status -> {
            var users = tickets.users(id);
            if (!users.isEmpty()) revoke(id,users.getFirst(),"LOGOUT");
        });
    }

    private void revoke(UUID ticket, UUID user, String action) {
        tickets.revoke(ticket);
        store.event(user,action);
    }

    private void changed(int count) {
        if (count!=1) throw new ResponseStatusException(HttpStatus.CONFLICT);
    }
}
