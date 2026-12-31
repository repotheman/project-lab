package com.labbuddy.reporting.service;

import com.labbuddy.audit.service.AuditService;
import com.labbuddy.reporting.dto.Reports.Job;
import com.labbuddy.reporting.repository.ReportRepository;
import com.labbuddy.shared.tenancy.SessionAccess;
import com.labbuddy.shared.tenancy.TenantTransactions;
import com.labbuddy.shared.tenancy.TenantTransactions.Scope;
import java.util.UUID;
import java.util.function.Function;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class ReportMfaTest {
    private final TenantTransactions tx=mock(TenantTransactions.class);
    private final ReportRepository store=mock(ReportRepository.class);
    private final AuditService audit=mock(AuditService.class);
    private final ReportService service=new ReportService(tx,store,audit,null,null,"unused");
    private final UUID id=UUID.randomUUID();
    private final UUID revision=UUID.randomUUID();
    private final Scope scope=new Scope(UUID.randomUUID(),UUID.randomUUID(),UUID.randomUUID(),"synthetic");
    private final SessionAccess actor=new SessionAccess(UUID.randomUUID(),scope.actor(),UUID.randomUUID(),
        scope.branch(),revision,false,1);

    @BeforeEach void scopeCheck(){
        when(tx.execute(eq(actor),eq(revision),eq("report.release"),eq(false),any())).thenAnswer(call->{
            Function<Scope,?> work=call.getArgument(4);
            return work.apply(scope);
        });
        when(tx.hasPermission(actor,revision,"report.read",false)).thenReturn(true);
        pending(scope.actor());
    }
    private void pending(UUID requester){
        when(store.job(id)).thenReturn(new Job(id,1,"PENDING",requester,UUID.randomUUID(),
            null,null,"digest",null,0,0));
    }
    private ResponseStatusException denied(){
        var failure=assertThrows(ResponseStatusException.class,()->service.process(actor,revision,id));
        assertEquals(HttpStatus.FORBIDDEN,failure.getStatusCode());
        return failure;
    }
    @Test void anotherRequesterCannotResumeWithFreshProof(){
        pending(UUID.randomUUID());
        when(tx.hasFreshTotpPermission(actor,revision,"report.release")).thenReturn(true);
        assertNull(denied().getReason());
        verify(store,never()).claim(any(),any());
    }
    @Test void expiredProofDoesNotSpendAnAttempt(){
        assertEquals("FRESH_MFA_REQUIRED",denied().getReason());
        verify(store,never()).claim(any(),any());
    }
    @Test void expiryAfterClaimOnlyUnwindsTheOwnedLease(){
        when(tx.hasFreshTotpPermission(actor,revision,"report.release")).thenReturn(true,false);
        when(store.claim(eq(id),any())).thenReturn(true);
        when(tx.executeFreshTotp(eq(actor),eq(revision),eq("report.release"),eq(false),any()))
            .thenThrow(new ResponseStatusException(HttpStatus.FORBIDDEN,"FRESH_MFA_REQUIRED"));
        when(store.pause(eq(id),any())).thenReturn(true);
        assertEquals("FRESH_MFA_REQUIRED",denied().getReason());
        var lease=org.mockito.ArgumentCaptor.forClass(UUID.class);
        verify(store).claim(eq(id),lease.capture());
        verify(store).pause(id,lease.getValue());
        verify(store,never()).fail(any(),any(),anyBoolean());
        verify(audit).append(scope,"SYNTHETIC_REPORT_MFA_PAUSE","report",id);
    }
}
