package com.labbuddy.catalog.service;

import com.labbuddy.audit.service.AuditService;
import com.labbuddy.catalog.domain.CatalogDraft;
import com.labbuddy.catalog.domain.DraftBands;
import com.labbuddy.catalog.dto.DraftData;
import com.labbuddy.catalog.dto.request.ParameterDraftRequest;
import com.labbuddy.catalog.dto.response.ParameterDraftResponse;
import com.labbuddy.catalog.dto.response.ParameterDraftResponse.Comparison;
import com.labbuddy.catalog.dto.response.ParameterDraftResponse.FieldChange;
import com.labbuddy.catalog.mapper.DraftMapper;
import com.labbuddy.catalog.repository.ParameterDraftRepository;
import com.labbuddy.catalog.repository.ReferenceRangeDraftRepository;
import com.labbuddy.shared.service.IdempotencyService;
import com.labbuddy.shared.tenancy.SessionAccess;
import com.labbuddy.shared.tenancy.TenantTransactions;
import java.util.*;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

@Service
public record ParameterDraftService(TenantTransactions tx, ParameterDraftRepository repository,
                                    ReferenceRangeDraftRepository references,
                                    IdempotencyService replay, AuditService audit, JsonMapper json) {
    private static final List<String> REQUIRED=List.of("catalog.read","catalog.manage");
    private static final int PAGE_SIZE=25;

    public List<ParameterDraftResponse> list(SessionAccess user, UUID revision, String search, String kind, int page) {
        if (search.length()>160 || (!kind.isEmpty() && !Set.of("NUMERIC","QUALITATIVE","DESCRIPTIVE").contains(kind)))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return tx.executeOrganizationAll(user,revision,REQUIRED,s->repository.list(s.organization(),
            search.strip().toLowerCase(Locale.ROOT),kind,offset(page),PAGE_SIZE)
            .stream().map(r->repository.enrich(s.organization(),r)).toList());
    }

    public List<ParameterDraftResponse> history(SessionAccess user, UUID revision, UUID id, int page) {
        return tx.executeOrganizationAll(user,revision,REQUIRED,s->repository.history(s.organization(),id,offset(page),PAGE_SIZE)
            .stream().map(r->repository.enrich(s.organization(),r)).toList());
    }

    public List<ParameterDraftResponse.Usage> usage(SessionAccess user, UUID revision, UUID id, int page) {
        return tx.executeOrganizationAll(user,revision,REQUIRED,s->repository.usage(s.organization(),id,offset(page),PAGE_SIZE));
    }

    public Comparison compare(SessionAccess user, UUID revision, UUID id, long fromRev, long toRev) {
        if (fromRev<1 || toRev<1) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return tx.executeOrganizationAll(user,revision,REQUIRED,s->{
            var prev=repository.findByRevision(s.organization(),id,fromRev)
                .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND));
            var next=repository.findByRevision(s.organization(),id,toRev)
                .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND));
            return new Comparison(id,next.definition().code(),fromRev,toRev,diff(prev.definition(),next.definition()));
        });
    }

    public ParameterDraftResponse save(SessionAccess user, UUID revision, UUID id, UUID key, ParameterDraftRequest input) {
        return tx.executeOrganizationAll(user,revision,REQUIRED,s->{
            CatalogDraft.Parameter definition;
            try {
                DraftData.Parameter requested=resolveReference(s.organization(),references,input.definition());
                definition=DraftMapper.parameter(requested);
                if (definition.formula()!=null || definition.sourceRevision()!=null || definition.label().length()>160)
                    throw new IllegalArgumentException("Formulas require a test definition");
            } catch (IllegalArgumentException | NullPointerException invalid) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            }
            var bytes=json.writeValueAsBytes(input);
            if (bytes.length>49152) throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE);
            try {
                UUID result=replay.onceOrganization(s,"POST /catalog/parameters"+(id==null?"":"/"+id),key,bytes,()->{
                    UUID parameter=id;
                    long current=0;
                    if (parameter==null) {
                        if (input.expectedRevision()!=0) throw new ResponseStatusException(HttpStatus.CONFLICT);
                        parameter=repository.create(s.organization(),definition.code());
                    } else {
                        repository.serialize(s.organization(),parameter);
                        var head=repository.history(s.organization(),parameter,0,1).stream().findFirst()
                            .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND));
                        current=head.revision();
                        if (current!=input.expectedRevision() || !head.definition().code().equals(definition.code()))
                            throw new ResponseStatusException(HttpStatus.CONFLICT);
                    }
                    UUID saved=repository.append(s.organization(),s.actor(),parameter,current+1,input.reason().strip(),definition);
                    try {
                        DraftBands.verifyStructuredReferences(s.organization(),saved,definition);
                    } catch (IllegalArgumentException invalidBands) {
                        throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"REFERENCE_INTERVAL_OVERLAP");
                    }
                    audit.append(s,"ORGANIZATION","PARAMETER_DRAFT_SAVED","parameter_draft",saved,
                        json.writeValueAsString(Map.of("parameterId",parameter,"revision",current+1)));
                    return saved;
                });
                return repository.enrich(s.organization(),repository.find(s.organization(),result).orElseThrow());
            } catch (DuplicateKeyException duplicate) {
                throw new ResponseStatusException(HttpStatus.CONFLICT);
            }
        });
    }

    static DraftData.Parameter resolveReference(UUID org, ReferenceRangeDraftRepository refs, DraftData.Parameter req) {
        if (req.referenceSourceRevision()==null) return req;
        var saved=refs.find(org,req.referenceSourceRevision())
            .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND)).definition();
        if (!saved.parameterKind().equals(req.kind()))
            throw new IllegalArgumentException("Reference kind mismatch");
        if ("NUMERIC".equals(req.kind())) {
            if (req.unit()==null || saved.unit()==null || !saved.unit().code().equals(req.unit().code()))
                throw new IllegalArgumentException("Reference unit mismatch");
        }
        if ("QUALITATIVE".equals(req.kind()) && !saved.options().isEmpty()) {
            if (req.options()==null || !new HashSet<>(req.options()).containsAll(saved.options()))
                throw new IllegalArgumentException("Reference qualitative options mismatch");
        }
        return new DraftData.Parameter(req.code(),req.label(),req.kind(),req.unit(),req.options(),
            saved.ranges(),req.formula(),req.sourceRevision(),req.shortName(),req.reportLabel(),
            req.decimalPlaces(),req.referenceSourceRevision(),req.required());
    }

    static List<FieldChange> diff(DraftData.Parameter prev, DraftData.Parameter next) {
        var out=new ArrayList<FieldChange>();
        cmp(out,"label",prev.label(),next.label());
        cmp(out,"shortName",prev.shortName(),next.shortName());
        cmp(out,"reportLabel",prev.reportLabel(),next.reportLabel());
        cmp(out,"kind",prev.kind(),next.kind());
        cmp(out,"required",Boolean.toString(!Boolean.FALSE.equals(prev.required())),
            Boolean.toString(!Boolean.FALSE.equals(next.required())));
        cmp(out,"unit",unitStr(prev.unit()),unitStr(next.unit()));
        cmp(out,"decimalPlaces",prev.decimalPlaces()==null?null:prev.decimalPlaces().toString(),
            next.decimalPlaces()==null?null:next.decimalPlaces().toString());
        cmp(out,"options",String.join(", ",prev.options()),String.join(", ",next.options()));
        cmp(out,"formula",prev.formula(),next.formula());
        cmp(out,"referenceSourceRevision",
            prev.referenceSourceRevision()==null?null:prev.referenceSourceRevision().toString(),
            next.referenceSourceRevision()==null?null:next.referenceSourceRevision().toString());
        int max=Math.max(prev.ranges().size(),next.ranges().size());
        for (int i=0;i<max;i++) {
            String b=i<prev.ranges().size()?ReferenceRangeDraftService.formatRange(prev.ranges().get(i)):null;
            String a=i<next.ranges().size()?ReferenceRangeDraftService.formatRange(next.ranges().get(i)):null;
            cmp(out,"range["+(i+1)+"]",b,a);
        }
        return List.copyOf(out);
    }

    private static void cmp(List<FieldChange> out, String field, String before, String after) {
        if (!Objects.equals(before,after))
            out.add(new FieldChange(field,before,after,before==null?"ADDED":after==null?"REMOVED":"CHANGED"));
    }

    private static String unitStr(DraftData.Unit u) {
        return u==null?null:u.code()+" ("+u.label()+")";
    }

    private static int offset(int page) {
        if (page<0 || page>10000) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return page*PAGE_SIZE;
    }
}
