package com.labbuddy.catalog.service;

import com.labbuddy.audit.service.AuditService;
import com.labbuddy.catalog.domain.CatalogDraft;
import com.labbuddy.catalog.dto.DraftData;
import com.labbuddy.catalog.dto.request.SpecimenDraftRequest;
import com.labbuddy.catalog.dto.response.SpecimenDraftResponse;
import com.labbuddy.catalog.dto.response.SpecimenDraftResponse.Comparison;
import com.labbuddy.catalog.dto.response.SpecimenDraftResponse.FieldChange;
import com.labbuddy.catalog.mapper.DraftMapper;
import com.labbuddy.catalog.repository.ContainerDraftRepository;
import com.labbuddy.catalog.repository.SpecimenDraftRepository;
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
public record SpecimenDraftService(TenantTransactions tx, SpecimenDraftRepository repository,
                                    ContainerDraftRepository containers,
                                    IdempotencyService replay, AuditService audit, JsonMapper json) {
    private static final List<String> REQUIRED=List.of("catalog.read","catalog.manage");
    private static final int PAGE_SIZE=25;

    public List<SpecimenDraftResponse> list(SessionAccess user, UUID revision, String search, int page) {
        if (search.length()>160)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return tx.executeOrganizationAll(user,revision,REQUIRED,s->repository.list(s.organization(),
            search.strip().toLowerCase(Locale.ROOT),offset(page),PAGE_SIZE)
            .stream().map(r->repository.enrich(s.organization(),r)).toList());
    }

    public List<SpecimenDraftResponse> history(SessionAccess user, UUID revision, UUID id, int page) {
        return tx.executeOrganizationAll(user,revision,REQUIRED,s->repository.history(s.organization(),id,offset(page),PAGE_SIZE)
            .stream().map(r->repository.enrich(s.organization(),r)).toList());
    }

    public List<SpecimenDraftResponse.Usage> usage(SessionAccess user, UUID revision, UUID id) {
        return tx.executeOrganizationAll(user,revision,REQUIRED,s->repository.usage(s.organization(),id));
    }

    public Comparison compare(SessionAccess user, UUID revision, UUID id, long fromRev, long toRev) {
        if (fromRev<1 || toRev<1) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return tx.executeOrganizationAll(user,revision,REQUIRED,s->{
            var prev=repository.findByRevision(s.organization(),id,fromRev)
                .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND));
            var next=repository.findByRevision(s.organization(),id,toRev)
                .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND));
            return new Comparison(id,next.code(),fromRev,toRev,diff(prev.definition(),next.definition()));
        });
    }

    public SpecimenDraftResponse save(SessionAccess user, UUID revision, UUID id, UUID key, SpecimenDraftRequest input) {
        return tx.executeOrganizationAll(user,revision,REQUIRED,s->{
            String code=input.code().strip().toUpperCase(Locale.ROOT);
            CatalogDraft.Specimen definition;
            try {
                DraftData.Specimen requested=resolveContainer(s.organization(),containers,input.definition());
                definition=DraftMapper.specimen(requested);
                if (definition.sourceRevision()!=null || !com.labbuddy.catalog.domain.CatalogRules.CODE_PATTERN.matcher(code).matches()
                    || exceeds(definition.material(),160) || exceeds(definition.container(),160)
                    || exceeds(definition.quantity(),32) || exceeds(definition.quantityUnit(),64)
                    || exceeds(definition.handling(),1000) || exceeds(definition.instructions(),1000))
                    throw new IllegalArgumentException("Invalid reusable specimen definition");
            } catch (IllegalArgumentException | NullPointerException invalid) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            }
            var bytes=json.writeValueAsBytes(input);
            if (bytes.length>49152) throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE);
            try {
                UUID result=replay.onceOrganization(s,"POST /catalog/specimens"+(id==null?"":"/"+id),key,bytes,()->{
                    UUID specimen=id;
                    long current=0;
                    if (specimen==null) {
                        if (input.expectedRevision()!=0) throw new ResponseStatusException(HttpStatus.CONFLICT);
                        specimen=repository.create(s.organization(),code);
                    } else {
                        repository.serialize(s.organization(),specimen);
                        var head=repository.history(s.organization(),specimen,0,1).stream().findFirst()
                            .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND));
                        current=head.revision();
                        if (current!=input.expectedRevision() || !head.code().equals(code))
                            throw new ResponseStatusException(HttpStatus.CONFLICT);
                    }
                    UUID saved=repository.append(s.organization(),s.actor(),specimen,current+1,input.reason().strip(),definition);
                    audit.append(s,"ORGANIZATION","SPECIMEN_DRAFT_SAVED","specimen_draft",saved,
                        json.writeValueAsString(Map.of("specimenId",specimen,"revision",current+1)));
                    return saved;
                });
                return repository.enrich(s.organization(),repository.find(s.organization(),result).orElseThrow());
            } catch (DuplicateKeyException duplicate) {
                throw new ResponseStatusException(HttpStatus.CONFLICT);
            }
        });
    }

    static DraftData.Specimen resolveContainer(UUID org, ContainerDraftRepository containers, DraftData.Specimen req) {
        if (req.containerSourceRevision()==null) return req;
        var saved=containers.find(org,req.containerSourceRevision())
            .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND)).definition();
        return new DraftData.Specimen(req.material(),req.instructions(),saved.name(),req.quantity(),
            req.quantityUnit(),req.handling(),req.sourceRevision(),req.containerSourceRevision());
    }

    static List<FieldChange> diff(DraftData.Specimen prev, DraftData.Specimen next) {
        var out=new ArrayList<FieldChange>();
        cmp(out,"material",prev.material(),next.material());
        cmp(out,"container",prev.container(),next.container());
        cmp(out,"containerSourceRevision",
            prev.containerSourceRevision()==null?null:prev.containerSourceRevision().toString(),
            next.containerSourceRevision()==null?null:next.containerSourceRevision().toString());
        cmp(out,"quantity",prev.quantity(),next.quantity());
        cmp(out,"quantityUnit",prev.quantityUnit(),next.quantityUnit());
        cmp(out,"handling",prev.handling(),next.handling());
        cmp(out,"instructions",prev.instructions(),next.instructions());
        return List.copyOf(out);
    }

    private static void cmp(List<FieldChange> out, String field, String before, String after) {
        if (!Objects.equals(before,after))
            out.add(new FieldChange(field,before,after,before==null?"ADDED":after==null?"REMOVED":"CHANGED"));
    }

    private static int offset(int page) {
        if (page<0 || page>10000) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return page*PAGE_SIZE;
    }

    private static boolean exceeds(String value, int maxLength) {
        return value!=null && value.length()>maxLength;
    }
}
