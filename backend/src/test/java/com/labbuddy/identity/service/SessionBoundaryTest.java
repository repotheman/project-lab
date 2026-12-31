package com.labbuddy.identity.service;

import com.labbuddy.identity.repository.*;
import com.labbuddy.identity.security.Factors;
import com.labbuddy.shared.config.AuthPolicy;
import com.labbuddy.shared.tenancy.SessionAccess;
import java.time.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.transaction.support.*;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class SessionBoundaryTest {
    private final IdentityRepository identity=mock(IdentityRepository.class);
    private final TicketRepository tickets=mock(TicketRepository.class);
    private final Instant now=Instant.parse("2026-01-01T12:00:00Z");

    SessionBoundaryTest(){
        var tx=mock(TransactionTemplate.class);
        when(identity.tx()).thenReturn(tx);
        when(tx.execute(any())).thenAnswer(call->call.getArgument(0,TransactionCallback.class)
            .doInTransaction(new SimpleTransactionStatus()));
    }

    @Test void absoluteAndIdleBoundariesRevokeBeforeActivityCanRefreshThem(){
        var service=new SessionService(identity,tickets,new AuthPolicy(300,1800,43200,0,300),Clock.fixed(now,ZoneOffset.UTC));
        for(boolean absolute:List.of(true,false)){
            UUID ticket=UUID.randomUUID(),user=UUID.randomUUID();
            var access=new SessionAccess(ticket,user,null,null,UUID.randomUUID(),false,0);
            when(tickets.lockTicket(ticket,"test")).thenReturn(List.of(new TicketRepository.State(access,
                absolute?now:now.minusSeconds(1800),absolute?now:now.plusSeconds(60),1)));
            assertNull(service.resolve(ticket,"test"));
            verify(tickets).revoke(ticket);
            verify(identity).event(user,"EXPIRED");
        }
        verify(tickets,never()).touch(any());
    }

    @Test void eitherLimitReturnsRetryDelayWithoutPersistingRawIdentifier(){
        var factors=new Factors("00".repeat(32));
        for(boolean account:List.of(true,false)){
            var limits=mock(ThrottleRepository.class);
            var throttle=new LoginThrottle(identity,limits,factors,5);
            String bucket=factors.digest(account?"name/test":"source/loopback");
            when(limits.reserve(bucket,account?5:50)).thenReturn(45);
            var error=assertThrows(ResponseStatusException.class,()->throttle.reserve("test","loopback"));
            assertEquals(429,error.getStatusCode().value());
            assertEquals("45",error.getHeaders().getFirst("Retry-After"));
            verify(limits,never()).reserve(eq("test"),anyInt());
        }
    }
}
