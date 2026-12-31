package com.labbuddy.specimen.service;

import com.labbuddy.audit.service.AuditService;
import com.labbuddy.shared.service.IdempotencyService;
import com.labbuddy.shared.tenancy.SessionAccess;
import com.labbuddy.shared.tenancy.TenantTransactions;
import com.labbuddy.shared.tenancy.TenantTransactions.Scope;
import com.labbuddy.specimen.dto.SyntheticSpecimenModels.Event;
import com.labbuddy.specimen.dto.SyntheticSpecimenModels.LabelEvent;
import com.labbuddy.specimen.dto.SyntheticSpecimenModels.LabelRequest;
import com.labbuddy.specimen.dto.SyntheticSpecimenModels.RejectionReason;
import com.labbuddy.specimen.dto.SyntheticSpecimenModels.Scan;
import com.labbuddy.specimen.dto.SyntheticSpecimenModels.Specimen;
import com.labbuddy.specimen.dto.SyntheticSpecimenModels.State;
import com.labbuddy.specimen.repository.SyntheticSpecimenRepository;
import com.labbuddy.specimen.dto.SyntheticSpecimenModels.Booking;
import com.labbuddy.specimen.dto.SyntheticSpecimenModels.LabelBatch;
import java.time.Instant;
import java.util.HashSet;
import java.util.List;
import java.util.UUID;
import java.util.function.Function;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

@Service
@ConditionalOnProperty(name={"labbuddy.booking.synthetic-enabled","labbuddy.billing.synthetic-enabled",
    "labbuddy.reception.synthetic-enabled"},havingValue="true")
public record SyntheticSpecimenService(TenantTransactions tx, SyntheticSpecimenRepository specimens,
                                       IdempotencyService replay, AuditService audit, JsonMapper json) {
    public List<Specimen> list(SessionAccess actor, UUID revision, State state, String sample,
                               UUID order, UUID patient, Boolean urgent, Instant from, Instant before, int page) {
        verifyPage(page);
        if (sample!=null && !sample.matches("[A-Z0-9-]{3,60}"))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"SPECIMEN_SCAN_INVALID");
        if (from!=null && before!=null && !from.isBefore(before))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"SPECIMEN_DATE_FILTER_INVALID");
        return tx.execute(actor,revision,"sample.read",false,scope->
            specimens.list(scope,state,sample,order,patient,urgent,from,before,page));
    }

    public List<Booking> bookings(SessionAccess actor, UUID revision, UUID order, UUID patient,
                                   String query, Boolean urgent, State state, int page) {
        verifyPage(page);
        if (query.length()>160) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return tx.execute(actor,revision,"sample.read",false,scope->{
            if (!tx.hasPermission(actor,revision,"order.read",false) ||
                !tx.hasPermission(actor,revision,"patient.read",false))
                throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            return specimens.bookings(scope,order,patient,query.strip(),urgent,state,page,
                tx.hasPermission(actor,revision,"sample.label",false));
        });
    }

    public byte[] labels(SessionAccess actor, UUID revision, UUID key, LabelBatch input) {
        if (new HashSet<>(input.specimens()).size()!=input.specimens().size())
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT,"SPECIMEN_DUPLICATE_LABEL");
        return tx.execute(actor,revision,"sample.label",false,scope->{
            if (!tx.hasPermission(actor,revision,"sample.read",false))
                throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            specimens.lockOrder(scope,input.order());
            // Same order-first lock hierarchy as single issuance and cancellation, including retries.
            for (UUID id:input.specimens()) {
                if (!find(scope,id).order().equals(input.order()))
                    throw new ResponseStatusException(HttpStatus.NOT_FOUND);
            }
            input.specimens().stream().sorted().forEach(id->specimens.lock(scope,id));
            var selected=input.specimens().stream().map(id->eligibleLabel(scope,id)).toList();
            replay.once(scope,"synthetic-specimen/labels",key,json.writeValueAsBytes(input),()->{
                for (var specimen:selected) issue(scope,specimen,null);
                return input.order();
            });
            return SyntheticSpecimenLabel.combine(input.specimens().stream()
                .map(id->specimens.label(scope,id).orElseThrow()).toList());
        });
    }

    public Specimen detail(SessionAccess actor, UUID revision, UUID id) {
        return tx.execute(actor,revision,"sample.read",false,scope->find(scope,id));
    }

    public Specimen scan(SessionAccess actor, UUID revision, String barcode) {
        if (!barcode.matches("[0-9A-F]{32}"))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"SPECIMEN_SCAN_INVALID");
        UUID id=UUID.fromString(barcode.replaceFirst("(.{8})(.{4})(.{4})(.{4})(.{12})","$1-$2-$3-$4-$5"));
        return tx.execute(actor,revision,"sample.read",false,scope->eligibleLabel(scope,id));
    }

    public byte[] label(SessionAccess actor, UUID revision, UUID id, UUID key, LabelRequest input) {
        boolean reprint=input.reason()!=null;
        if (reprint && input.reason().isBlank())
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT,"SPECIMEN_REASON_REQUIRED");
        Function<Scope,byte[]> work=scope->{
            specimens.lockOrder(scope,find(scope,id).order());
            specimens.lock(scope,id);
            var specimen=eligibleLabel(scope,id);
            replay.once(scope,"synthetic-specimen/label/"+id,key,json.writeValueAsBytes(input),
                ()->issue(scope,specimen,input.reason()));
            return specimens.label(scope,id).orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND));
        };
        return reprint ? tx.executeFreshTotp(actor,revision,"sample.label",false,work)
            : tx.execute(actor,revision,"sample.label",false,work);
    }

    private UUID issue(Scope scope, Specimen specimen, String reason) {
        UUID id=specimen.id();
        boolean reprint=reason!=null;
        boolean archived=specimens.label(scope,id).isPresent();
        if (archived!=reprint) throw new ResponseStatusException(HttpStatus.CONFLICT,
            archived ? "SPECIMEN_REPRINT_REASON_REQUIRED" : "SPECIMEN_LABEL_NOT_ISSUED");
        if (!archived) {
            var template=specimens.template(scope).orElseThrow(()->
                new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT,"SPECIMEN_LABEL_TEMPLATE_MISSING"));
            specimens.archiveLabel(scope,id,template,SyntheticSpecimenLabel.render(specimen.sampleNumber(),id,
                template.width(),template.height(),template.brand()));
        }
        UUID event=specimens.labelEvent(scope,id,reprint,reprint ? reason.strip() : null);
        audit.append(scope,reprint ? "SYNTHETIC_LABEL_REPRINTED" : "SYNTHETIC_LABEL_ISSUED","synthetic_specimen",id);
        return event;
    }

    public List<LabelEvent> labelHistory(SessionAccess actor, UUID revision, UUID id, int page) {
        verifyPage(page);
        return tx.execute(actor,revision,"sample.label",false,scope->{
            find(scope,id);
            return specimens.labelHistory(scope,id,page);
        });
    }

    public List<Event> history(SessionAccess actor, UUID revision, UUID id, int page) {
        verifyPage(page);
        return tx.execute(actor,revision,"sample.read",false,scope->{
            find(scope,id);
            return specimens.events(scope,id,null,page);
        });
    }

    public Event transition(SessionAccess actor, UUID revision, UUID id, UUID key, State state, Scan input) {
        String permission=switch (state) {
            case COLLECTED -> "sample.collect";
            case RECEIVED -> "sample.receive";
            case PROCESSING,PROCESSED -> "sample.process";
            case REJECTED -> "sample.reject";
            default -> throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        };
        Function<Scope,Event> work=scope->{
            if (!tx.hasPermission(actor,revision,"sample.read",false))
                throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            var scanned=find(scope,id);
            verifyIdentity(scanned,input);
            replay.once(scope,"synthetic-specimen/"+state+"/"+id,key,json.writeValueAsBytes(input),()->{
                specimens.lockOrder(scope,scanned.order());
                specimens.lock(scope,id);
                var current=find(scope,id);
                if (current.cancelled()) throw new ResponseStatusException(HttpStatus.CONFLICT,"SPECIMEN_INACTIVE");
                if (current.version()!=input.expectedVersion())
                    throw new ResponseStatusException(HttpStatus.CONFLICT,"SPECIMEN_VERSION_CHANGED");
                if (!state.accepts(current.state()))
                    throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT,"SPECIMEN_TRANSITION_INVALID");
                String reason=input.reason()==null || input.reason().isBlank() ? null : input.reason().strip();
                if (state==State.REJECTED && (reason==null || specimens.reasons(scope).stream()
                    .noneMatch(allowed->allowed.code().equals(input.rejectionCode()))))
                    throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT,"SPECIMEN_REASON_REQUIRED");
                specimens.append(scope,current,state,reason,state==State.REJECTED ? input.rejectionCode() : null);
                audit.append(scope,"SYNTHETIC_SPECIMEN_"+state,"synthetic_specimen",id);
                return id;
            });
            return specimens.events(scope,id,input.expectedVersion()+1,0).getFirst();
        };
        if (state==State.PROCESSING || state==State.PROCESSED || state==State.REJECTED)
            return tx.executeFreshTotp(actor,revision,permission,false,work);
        return tx.execute(actor,revision,permission,false,work);
    }

    public Specimen recollect(SessionAccess actor, UUID revision, UUID id, UUID key, Scan input) {
        return tx.execute(actor,revision,"sample.collect",false,scope->{
            if (!tx.hasPermission(actor,revision,"sample.read",false))
                throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            var scanned=find(scope,id);
            verifyIdentity(scanned,input);
            if (input.reason()==null || input.reason().isBlank())
                throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT,"SPECIMEN_REASON_REQUIRED");
            UUID replacement=replay.once(scope,"synthetic-specimen/recollect/"+id,key,json.writeValueAsBytes(input),()->{
                specimens.lockOrder(scope,scanned.order());
                specimens.lock(scope,id);
                var rejected=find(scope,id);
                if (rejected.version()!=input.expectedVersion() || rejected.state()!=State.REJECTED
                    || rejected.replacement()!=null || rejected.cancelled())
                    throw new ResponseStatusException(HttpStatus.CONFLICT,"SPECIMEN_REPLACEMENT_UNAVAILABLE");
                var created=specimens.replace(id,input.expectedVersion(),input.reason().strip());
                audit.append(scope,"SYNTHETIC_SPECIMEN_REPLACED","synthetic_specimen",created);
                return created;
            });
            return find(scope,replacement);
        });
    }

    public List<RejectionReason> reasons(SessionAccess actor, UUID revision) {
        return tx.execute(actor,revision,"sample.reject",false,scope->specimens.reasons(scope));
    }

    private static void verifyIdentity(Specimen target, Scan input) {
        if (!target.patient().equals(input.patient()) || !target.order().equals(input.order())
            || !target.sampleNumber().equals(input.sampleNumber()))
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT,"SPECIMEN_IDENTITY_MISMATCH");
    }

    private Specimen find(Scope scope, UUID id) {
        return specimens.find(scope,id).orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    private Specimen eligibleLabel(Scope scope, UUID id) {
        var specimen=find(scope,id);
        if (specimen.state()==State.REJECTED || specimen.replacement()!=null || specimen.cancelled())
            throw new ResponseStatusException(HttpStatus.CONFLICT,"SPECIMEN_INACTIVE");
        return specimen;
    }

    private static void verifyPage(int page) {
        if (page<0 || page>10000) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
    }
}
