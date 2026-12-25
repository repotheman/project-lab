package com.labbuddy.reception.service;

import com.labbuddy.audit.service.AuditService;
import com.labbuddy.reception.dto.request.EstimateRequest;
import com.labbuddy.reception.dto.response.EstimateResponse;
import com.labbuddy.reception.dto.response.ReceptionSelection;
import com.labbuddy.reception.dto.response.ReceptionSelection.Pin;
import com.labbuddy.reception.repository.EstimateDraftRepository;
import com.labbuddy.shared.service.IdempotencyService;
import com.labbuddy.shared.tenancy.SessionAccess;
import com.labbuddy.shared.tenancy.TenantTransactions;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

@Service
public record EstimateDraftService(TenantTransactions tx, EstimateDraftRepository drafts,
                                   IdempotencyService replay, AuditService audit, JsonMapper json) {
    private static final String READ = "estimate.read";
    private static final String CREATE = "estimate.create";
    private static final String CANCEL = "estimate.cancel";

    public List<ReceptionSelection> catalog(SessionAccess user, UUID revision, String search, String department, int page) {
        if (search.length()>160 || department.length()>120) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return tx.execute(user,revision,"catalog.read",false,scope->{
            if (!drafts.permits(CREATE)) requirePhase6("order.create");
            return drafts.catalog(scope,search.strip(),department.strip(),offset(page));
        });
    }

    public List<EstimateResponse> list(SessionAccess user, UUID revision, UUID id, String state, int page) {
        if (!Set.of("","DRAFT","CANCELLED").contains(state)) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return tx.execute(user,revision,READ,false,scope->{
            requirePhase6(READ);
            return drafts.list(scope,id,state,offset(page));
        });
    }

    public List<EstimateResponse> history(SessionAccess user, UUID revision, UUID id, int page) {
        return tx.execute(user,revision,READ,false,scope->{
            requirePhase6(READ);
            return drafts.history(scope,id,offset(page));
        });
    }

    public EstimateResponse save(SessionAccess user, UUID revision, UUID id, UUID key, EstimateRequest input) {
        if (new HashSet<>(input.selections()).size()!=input.selections().size())
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,"RECEPTION_DUPLICATE_SELECTION");
        return tx.execute(user,revision,CREATE,false,scope->{
            requirePhase6(CREATE);
            if (!tx.hasPermission(user,revision,"catalog.read",false))
                throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            if (id!=null) requirePhase6(READ);
            UUID saved=replay.once(scope,"reception/estimate/draft/"+id,key,json.writeValueAsBytes(input),()->{
                UUID estimate=id;
                List<Pin> previous=List.of();
                if (estimate==null) {
                    if (input.expectedRevision()!=0) throw conflict();
                    estimate=drafts.create(scope);
                } else {
                    previous=drafts.pins(scope,lockDraft(scope,id,input.expectedRevision()).id());
                }
                UUID result=drafts.append(scope,estimate,input.expectedRevision()+1,"DRAFT",
                    input.note()==null ? "" : input.note().strip(),resolve(scope,input.selections(),previous));
                audit.append(scope,"ESTIMATE_DRAFT_SAVED","estimate",estimate);
                return result;
            });
            return drafts.revision(scope,saved);
        });
    }

    private static UUID selectionId(Pin pin) {
        return pin.compositionRevision()==null ? pin.revision() : pin.compositionRevision();
    }

    public EstimateResponse cancel(SessionAccess user, UUID revision, UUID id, UUID key, EstimateRequest.Cancellation input) {
        return tx.execute(user,revision,CANCEL,false,scope->{
            requirePhase6(CANCEL);
            requirePhase6(READ);
            UUID saved=replay.once(scope,"reception/estimate/cancel/"+id,key,json.writeValueAsBytes(input),()->{
                var draft=lockDraft(scope,id,input.expectedRevision());
                UUID result=drafts.append(scope,id,input.expectedRevision()+1,"CANCELLED",input.reason().strip(),
                    drafts.pins(scope,draft.id()));
                audit.append(scope,"ESTIMATE_DRAFT_CANCELLED","estimate",id);
                return result;
            });
            return drafts.revision(scope,saved);
        });
    }

    public List<Pin> resolve(TenantTransactions.Scope scope, List<UUID> selections) {
        return resolve(scope,selections,List.of());
    }

    private List<Pin> resolve(TenantTransactions.Scope scope, List<UUID> selections, List<Pin> previous) {
        var pins=new ArrayList<Pin>();
        var codes=new HashSet<String>();
        Map<UUID,Pin> savedBySelection=new HashMap<>();
        for (Pin pin:previous) savedBySelection.put(selectionId(pin),pin);
        for (UUID id:selections) {
            Pin saved=savedBySelection.get(id);
            var option=drafts.selection(scope,id,saved!=null).orElseThrow(()->new ResponseStatusException(
                HttpStatus.UNPROCESSABLE_ENTITY,"RECEPTION_SELECTION_UNAVAILABLE"));
            UUID source="TEST".equals(option.kind()) ? null : id;
            UUID price=saved==null ? drafts.currentPrice(scope,id).map(EstimateDraftRepository.Proposal::id).orElse(null)
                : saved.fixturePriceId();
            for (var component:option.components()) {
                if (!codes.add(component.code()))
                    throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,"RECEPTION_OVERLAPPING_SELECTION");
                pins.add(new Pin(component.revision(),source,price));
                if (pins.size()>50) throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "RECEPTION_TOO_MANY_COMPONENTS");
            }
        }
        return List.copyOf(pins);
    }

    private void requirePhase6(String permission) {
        if (!drafts.permits(permission))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    }

    private EstimateResponse lockDraft(TenantTransactions.Scope scope, UUID id, long expected) {
        drafts.serialize(scope,id);
        var current=drafts.history(scope,id,0).stream().findFirst()
            .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND));
        if (current.revision()!=expected || !"DRAFT".equals(current.state())) throw conflict();
        return current;
    }

    private static int offset(int page) {
        if (page<0 || page>10000) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return page*25;
    }

    private static ResponseStatusException conflict() {
        return new ResponseStatusException(HttpStatus.CONFLICT,"ESTIMATE_DRAFT_CHANGED_OR_CANCELLED");
    }
}
