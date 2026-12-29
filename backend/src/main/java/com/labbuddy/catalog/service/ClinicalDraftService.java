package com.labbuddy.catalog.service;

import com.labbuddy.audit.service.AuditService;
import com.labbuddy.catalog.dto.request.CreateClinicalDraftRequest;
import com.labbuddy.catalog.dto.DraftData;
import com.labbuddy.catalog.domain.FormulaPlan;
import com.labbuddy.catalog.mapper.DraftMapper;
import com.labbuddy.catalog.dto.response.*;
import com.labbuddy.catalog.dto.response.ClinicalDraftResponse.Comparison;
import com.labbuddy.catalog.dto.response.ClinicalDraftResponse.FieldChange;
import com.labbuddy.catalog.dto.response.ClinicalDraftResponse.ParameterDiff;
import com.labbuddy.catalog.dto.response.ClinicalDraftResponse.SpecimenDiff;
import com.labbuddy.catalog.repository.ClinicalDraftRepository;
import com.labbuddy.catalog.repository.ContainerDraftRepository;
import com.labbuddy.catalog.repository.ParameterDraftRepository;
import com.labbuddy.catalog.repository.ReferenceRangeDraftRepository;
import com.labbuddy.catalog.repository.SpecimenDraftRepository;
import com.labbuddy.shared.service.IdempotencyService;
import com.labbuddy.shared.tenancy.*;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

@Service
public record ClinicalDraftService(TenantTransactions tx, ClinicalDraftRepository repository,
        ParameterDraftRepository parameters, ReferenceRangeDraftRepository references,
        SpecimenDraftRepository specimens, ContainerDraftRepository containers,
        IdempotencyService replay, AuditService audit, JsonMapper json) {
    private static final List<String> REQUIRED=List.of("catalog.manage","catalog.read");

    public ClinicalDraftResponse append(SessionAccess user, UUID revision, UUID test, UUID key,
                                         CreateClinicalDraftRequest input) {
        return tx.executeOrganizationAll(user,revision,REQUIRED,s->{
            com.labbuddy.catalog.domain.CatalogDraft.Definition definition;
            try {
                var requested=input.definition();
                var pinned=requested.parameters().stream().map(p->resolveParameter(s.organization(),p)).toList();
                var pinnedSpecimens=requested.specimens().stream().map(p->resolveSpecimen(s.organization(),p)).toList();
                definition=com.labbuddy.catalog.mapper.DraftMapper.definition(new DraftData.Definition(
                    requested.name(),requested.department(),pinned,pinnedSpecimens,requested.turnaroundReviewNote(),
                    requested.timing(),requested.shortName(),requested.reportLabel()));
            } catch (IllegalArgumentException | NullPointerException invalid) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            }
            var bytes=json.writeValueAsBytes(Map.of("test",test,"request",input));
            if (bytes.length>131072) throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE);
            var id=replay.onceOrganization(s,"POST /catalog/tests/{id}/drafts",key,bytes,()->{
                if (!repository.lockTarget(s.organization(),test,input.definition().department()))
                    throw new ResponseStatusException(HttpStatus.NOT_FOUND);
                long current=repository.latest(s.organization(),test);
                if (current!=input.expectedRevision()) throw new ResponseStatusException(HttpStatus.CONFLICT);
                var created=repository.append(s.organization(),test,s.actor(),current+1,input.reason().strip(),definition);
                try {
                    definition.compile(s.organization(),created);
                } catch (com.labbuddy.catalog.domain.FormulaPlan.Invalid invalid) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
                }
                audit.append(s,"ORGANIZATION","CLINICAL_DRAFT_CREATED","clinical_draft",created,
                    json.writeValueAsString(Map.of("scope","ORGANIZATION","testId",test,"revision",current+1)));
                return created;
            });
            return repository.readRevision(s.organization(),test,id);
        });
    }

    private DraftData.Specimen resolveSpecimen(UUID organization, DraftData.Specimen requested) {
        if (requested.sourceRevision()==null) {
            return SpecimenDraftService.resolveContainer(organization,containers,requested);
        }
        var saved=specimens.find(organization,requested.sourceRevision())
            .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND)).definition();
        return new DraftData.Specimen(saved.material(),saved.instructions(),saved.container(),saved.quantity(),
            saved.quantityUnit(),saved.handling(),requested.sourceRevision(),saved.containerSourceRevision());
    }

    private DraftData.Parameter resolveParameter(UUID org, DraftData.Parameter requested) {
        if (requested.sourceRevision()==null) {
            return ParameterDraftService.resolveReference(org,references,requested);
        }
        var saved=parameters.find(org,requested.sourceRevision())
            .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND)).definition();
        return new DraftData.Parameter(saved.code(),saved.label(),saved.kind(),saved.unit(),saved.options(),
            saved.ranges(),requested.formula(),requested.sourceRevision(),saved.shortName(),saved.reportLabel(),
            saved.decimalPlaces(),saved.referenceSourceRevision(),saved.required());
    }

    public CatalogPageResponse<ClinicalDraftResponse> history(SessionAccess user,UUID revision,UUID test,int page,int size) {
        return tx.executeOrganizationAll(user,revision,REQUIRED,s->{
            if (page<0 || size<1 || size>25) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            return repository.history(s.organization(),test,page,size)
                .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND));
        });
    }

    public Comparison compare(SessionAccess user, UUID revision, UUID test, long fromRev, long toRev) {
        if (fromRev<1 || toRev<1) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return tx.executeOrganizationAll(user,revision,REQUIRED,s->{
            var prev=repository.findByRevisionNumber(s.organization(),test,fromRev)
                .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND));
            var next=repository.findByRevisionNumber(s.organization(),test,toRev)
                .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND));
            return compareDefinitions(test,prev,next);
        });
    }

    public static Comparison compareDefinitions(UUID test, ClinicalDraftResponse prev, ClinicalDraftResponse next) {
        var a=prev.definition();
        var b=next.definition();
        var headers=new ArrayList<FieldChange>();
        cmpHeader(headers,"name",a.name(),b.name());
        cmpHeader(headers,"shortName",a.shortName(),b.shortName());
        cmpHeader(headers,"reportLabel",a.reportLabel(),b.reportLabel());
        cmpHeader(headers,"department",String.valueOf(a.department()),String.valueOf(b.department()));
        cmpHeader(headers,"timing",formatTiming(a.timing()),formatTiming(b.timing()));
        cmpHeader(headers,"turnaroundReviewNote",a.turnaroundReviewNote(),b.turnaroundReviewNote());

        var prevParams=new LinkedHashMap<String,DraftData.Parameter>();
        for (var p : a.parameters()) prevParams.put(p.code(),p);
        var nextParams=new LinkedHashMap<String,DraftData.Parameter>();
        for (var p : b.parameters()) nextParams.put(p.code(),p);
        var codes=new LinkedHashSet<String>();
        codes.addAll(nextParams.keySet());
        codes.addAll(prevParams.keySet());
        var paramDiffs=new ArrayList<ParameterDiff>();
        for (String code : codes) {
            var before=prevParams.get(code);
            var after=nextParams.get(code);
            if (before==null) {
                paramDiffs.add(new ParameterDiff(code,"ADDED",List.of()));
            } else if (after==null) {
                paramDiffs.add(new ParameterDiff(code,"REMOVED",List.of()));
            } else {
                var fcs=new ArrayList<FieldChange>();
                if (!Objects.equals(before.sourceRevision(),after.sourceRevision())) {
                    fcs.add(new FieldChange("sourceRevision",
                        before.sourceRevision()==null?null:before.sourceRevision().toString(),
                        after.sourceRevision()==null?null:after.sourceRevision().toString(),"CHANGED"));
                }
                for (var c : ParameterDraftService.diff(before,after)) {
                    fcs.add(new FieldChange(c.field(),c.previousValue(),c.nextValue(),c.change()));
                }
                paramDiffs.add(new ParameterDiff(code,fcs.isEmpty()?"UNCHANGED":"CHANGED",fcs));
            }
        }

        var prevSpecs=new LinkedHashMap<String,DraftData.Specimen>();
        for (var sp : a.specimens()) prevSpecs.putIfAbsent(sp.material().toLowerCase(Locale.ROOT),sp);
        var nextSpecs=new LinkedHashMap<String,DraftData.Specimen>();
        for (var sp : b.specimens()) nextSpecs.putIfAbsent(sp.material().toLowerCase(Locale.ROOT),sp);
        var mats=new LinkedHashSet<String>();
        mats.addAll(nextSpecs.keySet());
        mats.addAll(prevSpecs.keySet());
        var specDiffs=new ArrayList<SpecimenDiff>();
        for (String mat : mats) {
            var before=prevSpecs.get(mat);
            var after=nextSpecs.get(mat);
            if (before==null) {
                specDiffs.add(new SpecimenDiff(after.material(),"ADDED",List.of()));
            } else if (after==null) {
                specDiffs.add(new SpecimenDiff(before.material(),"REMOVED",List.of()));
            } else {
                var fcs=new ArrayList<FieldChange>();
                if (!Objects.equals(before.sourceRevision(),after.sourceRevision())) {
                    fcs.add(new FieldChange("sourceRevision",
                        before.sourceRevision()==null?null:before.sourceRevision().toString(),
                        after.sourceRevision()==null?null:after.sourceRevision().toString(),"CHANGED"));
                }
                for (var c : SpecimenDraftService.diff(before,after)) {
                    fcs.add(new FieldChange(c.field(),c.previousValue(),c.nextValue(),c.change()));
                }
                specDiffs.add(new SpecimenDiff(after.material(),fcs.isEmpty()?"UNCHANGED":"CHANGED",fcs));
            }
        }
        return new Comparison(test,prev.revision(),next.revision(),headers,paramDiffs,specDiffs);
    }

    private static void cmpHeader(List<FieldChange> out, String field, String before, String after) {
        if (!Objects.equals(before,after))
            out.add(new FieldChange(field,before,after,before==null?"ADDED":after==null?"REMOVED":"CHANGED"));
    }

    private static String formatTiming(DraftData.Timing t) {
        if (t==null) return null;
        return t.startEvent()+" -> "+t.endEvent()+" ("+(t.minutes()!=null?t.minutes()+" min":t.hours()+" hr")+")";
    }

    public FormulaPlan.Preview previewFormula(SessionAccess user, UUID revision, UUID test, UUID draft, Map<String,String> input) {
        return tx.executeOrganizationAll(user,revision,REQUIRED,s->{
            var saved=repository.findRevision(s.organization(),test,draft)
                .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND));
            try {
                var plan=DraftMapper.definition(saved.definition()).compile(s.organization(),draft)
                    .orElseThrow(()->new ResponseStatusException(HttpStatus.BAD_REQUEST));
                return plan.preview(input);
            } catch (FormulaPlan.Invalid invalid) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"FORMULA_"+invalid.code().name());
            }
        });
    }
}
