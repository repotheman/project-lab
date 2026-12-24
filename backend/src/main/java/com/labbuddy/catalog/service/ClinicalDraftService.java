package com.labbuddy.catalog.service;

import com.labbuddy.audit.service.AuditService;
import com.labbuddy.catalog.dto.request.CreateClinicalDraftRequest;
import com.labbuddy.catalog.dto.response.*;
import com.labbuddy.catalog.repository.ClinicalDraftRepository;
import com.labbuddy.shared.service.IdempotencyService;
import com.labbuddy.shared.tenancy.*;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

@Service
public record ClinicalDraftService(TenantTransactions tx, ClinicalDraftRepository repository,
        IdempotencyService replay, AuditService audit, JsonMapper json) {
    private static final List<String> REQUIRED=List.of("catalog.manage","catalog.read");

    public ClinicalDraftResponse append(SessionAccess user, UUID revision, UUID test, UUID key,
                                         CreateClinicalDraftRequest input) {
        return tx.executeOrganizationAll(user,revision,REQUIRED,s->{
            com.labbuddy.catalog.domain.CatalogDraft.Definition definition;
            try {
                definition=com.labbuddy.catalog.mapper.DraftMapper.definition(input.definition());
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

    public CatalogPageResponse<ClinicalDraftResponse> history(SessionAccess user,UUID revision,UUID test,int page,int size) {
        return tx.executeOrganizationAll(user,revision,REQUIRED,s->{
            if (page<0 || size<1 || size>25) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            return repository.history(s.organization(),test,page,size)
                .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND));
        });
    }
}
