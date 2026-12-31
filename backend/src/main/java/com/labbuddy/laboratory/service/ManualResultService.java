package com.labbuddy.laboratory.service;

import com.labbuddy.audit.service.AuditService;
import com.labbuddy.laboratory.domain.ResultValidation;
import com.labbuddy.laboratory.dto.ManualResults.*;
import com.labbuddy.laboratory.repository.ManualResultRepository;
import com.labbuddy.shared.service.IdempotencyService;
import com.labbuddy.shared.tenancy.SessionAccess;
import com.labbuddy.shared.tenancy.TenantTransactions;
import com.labbuddy.shared.tenancy.TenantTransactions.Scope;
import java.time.LocalDate;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Service
public record ManualResultService(TenantTransactions tx, ManualResultRepository store, IdempotencyService replay,
                                  AuditService audit, JsonMapper json,
                                  @org.springframework.beans.factory.annotation.Value("${labbuddy.clinical.synthetic-enabled:false}")
                                  boolean clinicalEnabled) {
    private static final List<String> CONTEXT_PERMISSIONS=List.of("patient.read","order.read","sample.read");

    public List<Task> worklist(SessionAccess actor, UUID context, String q, UUID department,
                               LocalDate from, LocalDate through, Boolean urgent, int page, Bucket bucket) {
        if (q.length()>160 || (from!=null && through!=null && from.isAfter(through)))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return tx.execute(actor,context,"worklist.read",false,scope->{
            require(actor,context,CONTEXT_PERMISSIONS);
            return store.worklist(null,q.strip().toLowerCase(Locale.ROOT),department,from,through,urgent,offset(page),bucket);
        });
    }

    public View open(SessionAccess actor, UUID context, UUID item) {
        return tx.execute(actor,context,"result.read",false,scope->{
            require(actor,context,CONTEXT_PERMISSIONS);
            var task=task(item);
            return view(scope,task,current(scope,item));
        });
    }

    public List<Department> departments(SessionAccess actor, UUID context) {
        return tx.execute(actor,context,"worklist.read",false,scope->{
            require(actor,context,CONTEXT_PERMISSIONS);
            return store.departments();
        });
    }

    public List<Revision> history(SessionAccess actor, UUID context, UUID item, int page) {
        return tx.execute(actor,context,"result.read",false,scope->{
            require(actor,context,CONTEXT_PERMISSIONS);
            task(item);
            return store.history(scope,item,offset(page));
        });
    }

    public ResultValidation.Evaluation preview(SessionAccess actor, UUID context, UUID item, Draft input, boolean submission) {
        return tx.execute(actor,context,"result.enter",false,scope->{
            requireEntry(actor,context);
            var task=task(item);
            var previous=current(scope,item);
            if (!task.entryAllowed() || ("SUBMITTED".equals(task.state())
                && (submission || correction(scope,item,previous)==null)))
                throw conflict("RESULT_ENTRY_UNAVAILABLE");
            return evaluate(scope,task,store.configuration(item),input.values(),input.observations(),submission);
        });
    }

    public View save(SessionAccess actor, UUID context, UUID item, UUID key, Draft input) {
        return change(actor,context,item,key,input,input.expectedRevision(),input.specimens(),false);
    }

    public View submit(SessionAccess actor, UUID context, UUID item, UUID key, Submit input) {
        return change(actor,context,item,key,input,input.expectedRevision(),input.specimens(),true);
    }

    private View change(SessionAccess actor, UUID context, UUID item, UUID key, Object input, int expected,
                        List<UUID> reviewed, boolean submit) {
        return tx.execute(actor,context,"result.enter",false,scope->{
            requireEntry(actor,context);
            var task=task(item);
            UUID saved=replay.once(scope,"synthetic-result/"+(submit?"submit/":"save/")+item,key,
                json.writeValueAsBytes(input),()->{
                    store.lock(scope,task.order());
                    var specimens=store.specimens(task);
                    if (specimens.isEmpty() || specimens.stream().anyMatch(s->!s.entryAllowed() || (submit && !s.submitAllowed())))
                        throw conflict("RESULT_SPECIMEN_UNAVAILABLE");
                    var exact=specimens.stream().map(Specimen::specimen).collect(java.util.stream.Collectors.toSet());
                    if (!exact.equals(new HashSet<>(reviewed)) || exact.size()!=reviewed.size())
                        throw conflict("RESULT_SPECIMEN_REVIEW_REQUIRED");
                    var previous=current(scope,item);
                    var correction=correction(scope,item,previous);
                    if (expected!=(previous==null?0:previous.revision()) ||
                        (previous!=null && "SUBMITTED".equals(previous.state()) && (submit || correction==null)))
                        throw conflict("RESULT_REVISION_CHANGED");

                    Map<String,String> values=new LinkedHashMap<>();
                    String observations;
                    if (input instanceof Draft draft) {
                        values.putAll(draft.values());
                        observations=draft.observations();
                    } else {
                        if (previous==null) throw conflict("RESULT_DRAFT_REQUIRED");
                        Set<UUID> priorSpecimens=new HashSet<>();
                        previous.evidence().path("specimens").forEach(entry->
                            priorSpecimens.add(UUID.fromString(entry.path("specimen").asText())));
                        if (!exact.equals(priorSpecimens)) throw conflict("RESULT_SPECIMEN_REVIEW_REQUIRED");
                        previous.evidence().path("manual").properties().forEach(entry->
                            values.put(entry.getKey(),entry.getValue().asText()));
                        observations=previous.evidence().path("observations").asText(null);
                    }
                    JsonNode config=store.configuration(item);
                    var evaluation=evaluate(scope,task,config,values,observations,submit);
                    if (!evaluation.errors().isEmpty())
                        throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT,"RESULT_VALIDATION_FAILED");
                    var evidence=json.createObjectNode();
                    evidence.set("configuration",config);
                    evidence.set("specimens",json.valueToTree(specimens.stream().map(SpecimenEvidence::new).toList()));
                    evidence.set("manual",json.valueToTree(values));
                    evidence.set("values",json.valueToTree(evaluation.values()));
                    evidence.put("formulaGrammar",com.labbuddy.catalog.domain.FormulaPlan.GRAMMAR);
                    evidence.put("observations",observations);
                    UUID result=store.append(scope,task,expected+1,submit?"SUBMITTED":"DRAFT",
                        correction==null?null:correction.id(),evidence);
                    audit.append(scope,submit?"SYNTHETIC_RESULT_SUBMITTED":"SYNTHETIC_RESULT_SAVED","result_revision",result);
                    return result;
                });
            return view(scope,task(item),store.find(scope,item,saved));
        });
    }

    private View view(Scope scope,Task task,Revision revision) {
        return new View(task,store.specimens(task),ResultValidation.parameters(store.configuration(task.item())),
            revision,correction(scope,task.item(),revision));
    }

    private Correction correction(Scope scope,UUID item,Revision revision) {
        return revision==null || !clinicalEnabled ? null : store.correction(scope,item,revision.id());
    }

    private ResultValidation.Evaluation evaluate(Scope scope,Task task,JsonNode config,Map<String,String> values,
                                                String observations,boolean submit) {
        try {
            return ResultValidation.evaluate(scope.organization(),task.testRevision(),config,values,observations,submit);
        } catch (IllegalArgumentException | java.time.DateTimeException error) {
            return new ResultValidation.Evaluation(Map.of(),Map.of("_configuration","RESULT_CONFIGURATION_INVALID"));
        }
    }

    private Task task(UUID item) {
        return store.worklist(item,"",null,null,null,null,0).stream().findFirst()
            .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    private Revision current(Scope scope,UUID item) {
        return store.history(scope,item,0).stream().findFirst().orElse(null);
    }

    private void requireEntry(SessionAccess actor,UUID context) {
        require(actor,context,CONTEXT_PERMISSIONS);
        require(actor,context,List.of("result.read"));
    }

    private void require(SessionAccess actor,UUID context,List<String> permissions) {
        for (String code:permissions)
            if (!tx.hasPermission(actor,context,code,false)) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    }

    private static int offset(int page) {
        if (page<0 || page>10000) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return page*25;
    }

    private static ResponseStatusException conflict(String reason) {
        return new ResponseStatusException(HttpStatus.CONFLICT,reason);
    }
}
