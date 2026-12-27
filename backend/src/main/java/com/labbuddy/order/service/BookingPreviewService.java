package com.labbuddy.order.service;

import com.labbuddy.order.dto.request.BookingPreviewRequest;
import com.labbuddy.audit.service.AuditService;
import com.labbuddy.order.dto.response.BookingPreviewResponse;
import com.labbuddy.order.dto.response.BookingPreviewResponse.Item;
import com.labbuddy.order.repository.BookingPreviewRepository;
import com.labbuddy.patient.service.PatientService;
import com.labbuddy.reception.service.EstimateDraftService;
import com.labbuddy.shared.tenancy.SessionAccess;
import com.labbuddy.shared.tenancy.TenantTransactions;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
public record BookingPreviewService(TenantTransactions tx, PatientService patients, BookingPreviewRepository bookings,
                                    EstimateDraftService estimates, AuditService audit) {
    public BookingPreviewResponse preview(SessionAccess user, UUID revision, BookingPreviewRequest request) {
        if (new HashSet<>(request.selections()).size()!=request.selections().size())
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,"RECEPTION_DUPLICATE_SELECTION");
        try {
            return tx.execute(user,revision,"order.create",false,scope->{
                if (!tx.hasPermission(user,revision,"catalog.read",false))
                    throw new ResponseStatusException(HttpStatus.FORBIDDEN);
                patients.verifyBookingReferences(user,revision,scope,request.patientId(),request.doctorId());
                UUID visit=bookings.visit(scope,request.patientId());
                UUID order=bookings.order(scope,visit,request);
                var items=new ArrayList<Item>();
                for (var selection:estimates.resolve(scope,request.selections())) {
                    var item=bookings.item(scope,order,items.size()+1,selection.revision(),selection.compositionRevision(),
                        selection.fixturePriceId())
                        .orElseThrow(()->new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                            "RECEPTION_SELECTION_UNAVAILABLE"));
                    items.add(item);
                }
                audit.append(scope,"ORDER_PREVIEW_VALIDATED","laboratory_order",order);
                throw new PreviewRolledBack(new BookingPreviewResponse(visit,order,request.urgent(),List.copyOf(items)));
            });
        } catch (PreviewRolledBack preview) {
            return preview.response;
        }
    }

    private static final class PreviewRolledBack extends RuntimeException {
        private final BookingPreviewResponse response;

        private PreviewRolledBack(BookingPreviewResponse response) {
            super(null,null,false,false);
            this.response=response;
        }
    }
}
