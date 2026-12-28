package com.labbuddy.reception.service;

import com.labbuddy.audit.service.AuditService;
import com.labbuddy.reception.dto.request.EstimateRequest;
import com.labbuddy.reception.dto.response.EstimateResponse;
import com.labbuddy.reception.dto.response.EstimateChanges;
import com.labbuddy.reception.dto.response.EstimateChanges.ComponentChange;
import com.labbuddy.reception.dto.response.ReceptionSelection;
import com.labbuddy.reception.dto.response.ReceptionSelection.Pin;
import com.labbuddy.reception.repository.EstimateDraftRepository;
import com.labbuddy.shared.service.IdempotencyService;
import com.labbuddy.shared.tenancy.SessionAccess;
import com.labbuddy.shared.tenancy.TenantTransactions;
import java.time.LocalDate;
import java.time.ZoneId;
import java.sql.Timestamp;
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

    /** Used by isolated issuance inside the verified billing transaction. */
    public EstimateResponse financeDraft(TenantTransactions.Scope scope, UUID id, boolean lock) {
        if (lock) drafts.serialize(scope,id);
        var head=drafts.head(scope,id).orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND));
        return drafts.revision(scope,head.id());
    }

    public EstimateResponse createSuccessor(TenantTransactions.Scope scope, List<UUID> selections) {
        if (new HashSet<>(selections).size()!=selections.size())
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,"RECEPTION_DUPLICATE_SELECTION");
        UUID estimate=drafts.create(scope);
        UUID revision=drafts.append(scope,estimate,1,"DRAFT","",resolve(scope,selections,List.of()));
        return drafts.revision(scope,revision);
    }

    public List<ReceptionSelection> financeSelections(TenantTransactions.Scope scope, List<UUID> ids, java.time.Instant at) {
        var options=drafts.selections(scope,ids,false);
        var effective=drafts.effectiveFinancialRates(scope,options.stream().map(ReceptionSelection::price)
            .filter(Objects::nonNull).map(ReceptionSelection.Price::revision).distinct().toList(),at);
        return options.stream().filter(option->option.price()!=null && effective.contains(option.price().revision())).toList();
    }

    public List<ReceptionSelection> catalog(SessionAccess user, UUID revision, String search, String department, int page) {
        if (search.length()>160 || department.length()>120) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return tx.execute(user,revision,"catalog.read",false,scope->{
            if (!drafts.permits(CREATE)) requirePhase6("order.create");
            return drafts.catalog(scope,search.strip(),department.strip(),offset(page));
        });
    }

    public List<EstimateResponse> list(SessionAccess user, UUID revision, UUID id, String state, LocalDate from,
                                      LocalDate through, UUID employee, boolean mine, int page) {
        if (!Set.of("","DRAFT","CANCELLED").contains(state) || (mine && employee!=null)
            || !validDate(from) || !validDate(through) || (from!=null && through!=null && through.isBefore(from)))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"ESTIMATE_HISTORY_FILTER_INVALID");
        return tx.execute(user,revision,READ,false,scope->{
            requirePhase6(READ);
            if (employee!=null && !scope.actor().equals(employee) && !drafts.permits("employee.manage"))
                throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            ZoneId zone=from==null && through==null ? null : ZoneId.of(drafts.timeZone(scope));
            Timestamp start=from==null ? null : Timestamp.from(from.atStartOfDay(zone).toInstant());
            Timestamp end=through==null ? null : Timestamp.from(through.plusDays(1).atStartOfDay(zone).toInstant());
            return drafts.list(scope,id,state,mine ? scope.actor() : employee,start,end,offset(page));
        });
    }

    private static boolean validDate(LocalDate date) {
        return date==null || (date.getYear()>=1 && date.getYear()<=9999);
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

    public EstimateChanges changes(SessionAccess user, UUID revision, UUID id, long expected) {
        return tx.execute(user,revision,READ,false,scope->{
            requirePhase6(READ);
            requirePhase6("catalog.read");
            var head=drafts.head(scope,id).orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND));
            if (head.revision()!=expected) throw conflict();
            return compare(scope,head);
        });
    }

    public EstimateResponse adopt(SessionAccess user, UUID revision, UUID id, UUID key, EstimateRequest.Adoption input) {
        return tx.execute(user,revision,CREATE,false,scope->{
            requirePhase6(CREATE);
            requirePhase6(READ);
            requirePhase6("catalog.read");
            UUID saved=replay.once(scope,"reception/estimate/adopt/"+id,key,json.writeValueAsBytes(input),()->{
                var head=lockDraft(scope,id,input.expectedRevision());
                var change=compare(scope,head).selections().stream()
                    .filter(s->s.original().equals(input.originalSelection())).findFirst()
                    .orElseThrow(EstimateDraftService::proposalChanged);
                var candidate=change.current();
                UUID price=candidate==null || candidate.price()==null ? null : candidate.price().revision();
                if (candidate==null || !candidate.configurationRevision().equals(input.currentSelection())
                    || !Objects.equals(price,input.proposedPriceRevision()) ||
                    ("UNCHANGED".equals(change.configuration()) && !"CHANGED".equals(change.pricing()))) {
                    throw proposalChanged();
                }
                var previous=drafts.pins(scope,head.id());
                if (!drafts.permits("price.read") && previous.stream().anyMatch(pin->
                    selectionId(pin).equals(input.originalSelection()) && pin.fixturePriceId()!=null)) {
                    throw new ResponseStatusException(HttpStatus.FORBIDDEN);
                }
                var ordered=previous.stream().map(EstimateDraftService::selectionId).distinct()
                    .map(selection->selection.equals(input.originalSelection()) ? input.currentSelection() : selection).toList();
                var retained=previous.stream().filter(pin->!selectionId(pin).equals(input.originalSelection())).toList();
                var next=resolve(scope,ordered,retained);
                // A concurrent fixture change after comparison must not change the acknowledged price.
                UUID savedPrice=next.stream().filter(pin->selectionId(pin).equals(input.currentSelection()))
                    .findFirst().map(Pin::fixturePriceId).orElse(null);
                if (!Objects.equals(price,drafts.priceRevision(scope,savedPrice))) throw proposalChanged();
                UUID result=drafts.append(scope,id,head.revision()+1,"DRAFT",head.note(),next);
                audit.append(scope,"ESTIMATE_DRAFT_ADOPTED","estimate",id);
                return result;
            });
            return drafts.revision(scope,saved);
        });
    }

    private EstimateChanges compare(TenantTransactions.Scope scope, EstimateResponse head) {
        var full=drafts.revision(scope,head.id());
        Map<UUID,List<EstimateResponse.Item>> grouped=new LinkedHashMap<>();
        for (var item:full.items()) {
            UUID selection=item.compositionRevision()==null ? item.configurationRevision() : item.compositionRevision();
            grouped.computeIfAbsent(selection,unused->new ArrayList<>()).add(item);
        }
        var original=index(drafts.selections(scope,grouped.keySet(),true));
        var successors=drafts.successors(scope,grouped.keySet());
        boolean pricingVisible=drafts.permits("price.read");
        var changes=new ArrayList<EstimateChanges.Selection>();
        for (var entry:grouped.entrySet()) {
            UUID id=entry.getKey();
            var before=original.get(id);
            var candidate=before==null ? null : successors.stream()
                .filter(o->o.code().equals(before.code()) && o.kind().equals(before.kind())).findFirst().orElse(null);
            var oldPrice=entry.getValue().getFirst().price();
            var newPrice=candidate==null ? null : candidate.price();
            String configuration=candidate==null ? "UNAVAILABLE"
                : id.equals(candidate.configurationRevision()) ? "UNCHANGED" : "CHANGED";
            String pricing=!pricingVisible ? "RESTRICTED" : newPrice==null ? "UNAVAILABLE"
                : Objects.equals(oldPrice,newPrice) ? "UNCHANGED" : "CHANGED";
            var components=candidate==null ? List.<ComponentChange>of() : componentChanges(entry.getValue(),candidate);
            changes.add(new EstimateChanges.Selection(id,candidate,configuration,pricing,oldPrice,components));
        }
        return new EstimateChanges(head.revision(),List.copyOf(changes));
    }

    private static List<ComponentChange> componentChanges(List<EstimateResponse.Item> previous, ReceptionSelection next) {
        Map<String,UUID> remaining=new LinkedHashMap<>();
        for (var component:next.components()) remaining.put(component.code(),component.revision());
        var changes=new ArrayList<ComponentChange>();
        for (var item:previous) {
            UUID replacement=remaining.remove(item.code());
            if (!item.configurationRevision().equals(replacement))
                changes.add(new ComponentChange(item.code(),item.configurationRevision(),replacement,
                    replacement==null ? "REMOVED" : "REVISED"));
        }
        remaining.forEach((code,id)->changes.add(new ComponentChange(code,null,id,"ADDED")));
        return List.copyOf(changes);
    }

    public List<Pin> resolve(TenantTransactions.Scope scope, List<UUID> selections) {
        return resolve(scope,selections,List.of());
    }

    private List<Pin> resolve(TenantTransactions.Scope scope, List<UUID> selections, List<Pin> previous) {
        var pins=new ArrayList<Pin>();
        var codes=new HashSet<String>();
        Map<UUID,List<Pin>> savedBySelection=new HashMap<>();
        for (Pin pin:previous) savedBySelection.computeIfAbsent(selectionId(pin),unused->new ArrayList<>()).add(pin);
        var fresh=selections.stream().filter(id->!savedBySelection.containsKey(id)).toList();
        var historical=selections.stream().filter(savedBySelection::containsKey).toList();
        var options=index(drafts.selections(scope,fresh,false));
        options.putAll(index(drafts.selections(scope,historical,true)));
        Map<UUID,UUID> prices=new HashMap<>();
        if (drafts.permits("price.read")) drafts.currentPrices(scope,fresh).forEach(p->prices.put(p.subject(),p.id()));
        for (UUID id:selections) {
            var option=options.get(id);
            if (option==null) throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,"RECEPTION_SELECTION_UNAVAILABLE");
            UUID source="TEST".equals(option.kind()) ? null : id;
            var saved=savedBySelection.get(id);
            for (var component:option.components()) {
                if (!codes.add(component.code()))
                    throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,"RECEPTION_OVERLAPPING_SELECTION");
                if (saved==null) pins.add(new Pin(component.revision(),source,prices.get(id)));
                if (pins.size()>50) throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "RECEPTION_TOO_MANY_COMPONENTS");
            }
            if (saved!=null) pins.addAll(saved);
            if (pins.size()>50) throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,"RECEPTION_TOO_MANY_COMPONENTS");
        }
        return List.copyOf(pins);
    }

    private static Map<UUID,ReceptionSelection> index(List<ReceptionSelection> selections) {
        Map<UUID,ReceptionSelection> result=new HashMap<>();
        selections.forEach(selection->result.put(selection.configurationRevision(),selection));
        return result;
    }

    private static ResponseStatusException proposalChanged() {
        return new ResponseStatusException(HttpStatus.CONFLICT,"ESTIMATE_ADOPTION_CHANGED");
    }

    private void requirePhase6(String permission) {
        if (!drafts.permits(permission))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    }

    private EstimateResponse lockDraft(TenantTransactions.Scope scope, UUID id, long expected) {
        drafts.serialize(scope,id);
        var current=drafts.head(scope,id)
            .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND));
        if (current.revision()!=expected || !"DRAFT".equals(current.state()) || drafts.converted(scope,id)) throw conflict();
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
