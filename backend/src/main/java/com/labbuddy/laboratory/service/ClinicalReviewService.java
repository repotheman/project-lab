package com.labbuddy.laboratory.service;

import com.labbuddy.audit.service.AuditService;
import com.labbuddy.laboratory.domain.ResultValidation;
import com.labbuddy.laboratory.dto.ClinicalReview.*;
import com.labbuddy.laboratory.dto.ManualResults;
import com.labbuddy.laboratory.repository.ClinicalReviewRepository;
import com.labbuddy.laboratory.repository.ManualResultRepository;
import com.labbuddy.shared.service.IdempotencyService;
import com.labbuddy.shared.tenancy.SessionAccess;
import com.labbuddy.shared.tenancy.TenantTransactions;
import java.time.LocalDate;
import java.util.*;
import org.slf4j.MDC;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

@Service
@ConditionalOnProperty(name={"labbuddy.clinical.synthetic-enabled","labbuddy.results.synthetic-enabled",
    "labbuddy.booking.synthetic-enabled"},havingValue="true")
public record ClinicalReviewService(TenantTransactions tx, ClinicalReviewRepository review,
    ManualResultRepository results, IdempotencyService replay, AuditService audit, JsonMapper json) {

    public List<JsonNode> queue(SessionAccess actor, UUID context, String query, UUID department, LocalDate from,
                                LocalDate through, Boolean urgent, Stage stage, int page) {
        if (query.length()>160 || (from!=null && through!=null && from.isAfter(through)))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return tx.execute(actor,context,"result.read",false,scope->{
            requireRead(actor,context);
            if (Arrays.stream(Action.values()).map(Action::permission).distinct()
                .noneMatch(code->tx.hasPermission(actor,context,code,false))) throw denied();
            return review.queue(query.strip().toLowerCase(Locale.ROOT),department,from,through,urgent,
                stage==null?null:stage.name(),offset(page));
        });
    }

    public Workspace open(SessionAccess actor,UUID context,UUID item) {
        return tx.execute(actor,context,"result.read",false,scope->{
            requireRead(actor,context);
            var task=task(item);
            var current=results.history(scope,item,0).stream().findFirst()
                .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND));
            var settings=review.settings(false);
            JsonNode workflow=settings==null?null:settings.get("effective");
            UUID workflowId=workflow==null || workflow.isNull()?null:UUID.fromString(workflow.path("id").asText());
            Map<Action,String> actions=new EnumMap<>(Action.class);
            Map<String,Map<Action,String>> critical=new LinkedHashMap<>();
            for (Action action : List.of(Action.VERIFY,Action.AUTHORIZE,Action.COMBINED,Action.RETURN,Action.AMEND))
                actions.put(action,availability(item,current.id(),workflowId,action,null));
            var evidenceActions=EnumSet.of(Action.VERIFY,Action.AUTHORIZE,Action.COMBINED);
            if (evidenceActions.stream().anyMatch(action->actions.get(action)==null)) {
                try {
                    verifyEvidence(scope.organization(),task,current);
                } catch (ResponseStatusException invalid) {
                    for (Action action:evidenceActions)
                        if (actions.get(action)==null) actions.put(action,invalid.getReason());
                }
            }
            if (tx.hasPermission(actor,context,"result.acknowledge",false)) {
                current.evidence().path("values").properties().stream()
                    .filter(value->"CRITICAL".equals(value.getValue().path("flag").asText())).forEach(value->{
                        Map<Action,String> entries=new EnumMap<>(Action.class);
                        for (Action action : List.of(Action.COMMUNICATE,Action.ACKNOWLEDGE))
                            entries.put(action,availability(item,current.id(),workflowId,action,value.getKey()));
                        critical.put(value.getKey(),entries);
                    });
            }
            var view=new ManualResults.View(task,results.specimens(task),
                ResultValidation.parameters(current.evidence().path("configuration")),current,
                results.correction(scope,item,current.id()));
            return new Workspace(view,workflow,review.history(item,0),actions,critical,review.eligibility(item,current.id()));
        });
    }

    public List<ManualResults.Department> departments(SessionAccess actor,UUID context) {
        return tx.execute(actor,context,"result.read",false,scope->{
            requireRead(actor,context);
            return review.departments();
        });
    }

    public Map<String,Boolean> availability(SessionAccess actor,UUID context) {
        return tx.executeReadOrOrganizationAny(actor,context,List.of("result.read","organization.manage","branch.manage"),
            scope->Map.of("available",review.settings(false)!=null || review.settings(true)!=null));
    }

    public List<JsonNode> history(SessionAccess actor,UUID context,UUID item,int page) {
        return tx.execute(actor,context,"result.read",false,scope->{
            requireRead(actor,context);
            task(item);
            return review.history(item,offset(page));
        });
    }

    public JsonNode eligibility(SessionAccess actor,UUID context,UUID item,UUID result) {
        return tx.execute(actor,context,"result.read",false,scope->{
            requireRead(actor,context);
            var status=review.eligibility(item,result);
            if (status==null) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
            return status;
        });
    }

    public Outcome decide(SessionAccess actor,UUID context,UUID item,UUID key,Decision input) {
        return tx.execute(actor,context,input.action().permission(),false,scope->{
            requireRead(actor,context);
            if (!tx.hasFreshTotp()) throw blocked("FRESH_MFA_REQUIRED");
            var task=task(item);
            results.lock(scope,task.order());
            requireClear(review.preflight(item,input.resultId(),input.workflowId(),input.action().name(),
                input.parameterCode(),true,false));
            UUID decision=replay.once(scope,"synthetic-clinical/"+item,key,json.writeValueAsBytes(input),()->{
                requireClear(review.preflight(item,input.resultId(),input.workflowId(),input.action().name(),
                    input.parameterCode(),true,true));
                if (EnumSet.of(Action.VERIFY,Action.AUTHORIZE,Action.COMBINED).contains(input.action()))
                    verifyEvidence(scope.organization(),task,results.find(scope,item,input.resultId()));
                String request=MDC.get("correlationId");
                UUID correlation=request==null?key:UUID.fromString(request);
                JsonNode recorded;
                try {
                    recorded=review.decide(item,input.resultId(),input.workflowId(),input.action().name(),
                        input.reason(),input.parameterCode(),correlation);
                } catch (DataIntegrityViolationException error) {
                    if (error.getMostSpecificCause().getMessage().contains("CLINICAL_RESULT_CONFIGURATION_CHANGED"))
                        throw blocked("CLINICAL_RESULT_CONFIGURATION_CHANGED");
                    throw error;
                }
                requireClear(recorded);
                return UUID.fromString(recorded.path("id").asText());
            });
            if (!review.replayAllowed(decision)) throw blocked("CLINICAL_QUALIFICATION_REQUIRED");
            return new Outcome(decision,input.resultId(),input.action());
        });
    }

    public JsonNode settings(SessionAccess actor,UUID context) {
        return tx.executeReadOrOrganizationAny(actor,context,List.of("organization.manage","branch.manage"),scope->{
            var settings=review.settings(true);
            if (settings==null) throw denied();
            return settings;
        });
    }

    public JsonNode configure(SessionAccess actor,UUID context,Settings input) {
        if ((input.organizationDefault() && input.model()==Model.INHERIT)
            || (input.requireAcknowledgment() && (input.criticalRecipient()==null || input.criticalRecipient().isBlank())))
            throw blocked("CLINICAL_CONFIGURATION_INVALID");
        try {
            return tx.executeFreshTotp(actor,context,input.organizationDefault()?"organization.manage":"branch.manage",
                false,scope->{
                    String recipient=input.criticalRecipient()==null || input.criticalRecipient().isBlank()
                        ?null:input.criticalRecipient().strip();
                    UUID saved=review.configure(input.organizationDefault(),input.expectedVersion(),input.model().name(),
                        input.allowVerifiedReturn(),input.syntheticEligibility(),recipient,input.requireAcknowledgment(),input.reason().strip());
                    if (saved==null) throw blocked("CLINICAL_WORKFLOW_CHANGED");
                    audit.append(scope,input.organizationDefault()?"ORGANIZATION":"BRANCH","SYNTHETIC_CLINICAL_WORKFLOW",
                        "clinical_workflow",saved,"{}");
                    return review.settings(true);
                });
        } catch (DataIntegrityViolationException error) {
            throw blocked("CLINICAL_CONFIGURATION_INVALID");
        }
    }

    private String availability(UUID item,UUID result,UUID workflow,Action action,String parameter) {
        return review.preflight(item,result,workflow,action.name(),parameter,false,true).path("blocked").asText(null);
    }

    private void requireRead(SessionAccess actor,UUID context) {
        for (String code:List.of("result.read","patient.read","order.read","sample.read"))
            if (!tx.hasPermission(actor,context,code,false)) throw denied();
    }

    private ManualResults.Task task(UUID item) {
        return results.worklist(item,"",null,null,null,null,0).stream().findFirst()
            .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    private void verifyEvidence(UUID organization,ManualResults.Task task,ManualResults.Revision result) {
        var evidence=result.evidence();
        Map<String,String> manual=new LinkedHashMap<>();
        evidence.path("manual").properties().forEach(entry->manual.put(entry.getKey(),entry.getValue().asText()));
        try {
            var evaluation=ResultValidation.evaluate(organization,task.testRevision(),evidence.path("configuration"),
                manual,evidence.path("observations").asText(null),true);
            JsonNode computed=json.valueToTree(evaluation.values());
            JsonNode saved=evidence.path("values");
            // Older submitted revisions predate the redundant referenceUnresolved field.
            for (var parameter:computed.properties()) {
                var prior=saved.path(parameter.getKey());
                if (prior.isObject() && !prior.has("referenceUnresolved") && parameter.getValue() instanceof ObjectNode value)
                    value.remove("referenceUnresolved");
            }
            if (!evaluation.errors().isEmpty() || !computed.equals(saved)
                || !com.labbuddy.catalog.domain.FormulaPlan.GRAMMAR.equals(evidence.path("formulaGrammar").asText()))
                throw blocked("CLINICAL_RESULT_EVIDENCE_INVALID");
        } catch (IllegalArgumentException | java.time.DateTimeException error) {
            throw blocked("CLINICAL_RESULT_EVIDENCE_INVALID");
        }
    }

    private static int offset(int page) {
        if (page<0 || page>10000) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return page*25;
    }

    private static void requireClear(JsonNode verdict) {
        if (verdict.has("blocked")) throw blocked(verdict.path("blocked").asText());
    }

    private static ResponseStatusException denied() { return blocked("CLINICAL_PERMISSION_REQUIRED"); }

    private static ResponseStatusException blocked(String reason) {
        return new ResponseStatusException(switch (reason) {
            case "CLINICAL_PERMISSION_REQUIRED","FRESH_MFA_REQUIRED","CLINICAL_QUALIFICATION_REQUIRED",
                "CLINICAL_VERIFIED_PERSON_REQUIRED","CLINICAL_INDEPENDENCE_REQUIRED",
                "CLINICAL_INDEPENDENT_SIGNER_REQUIRED","CLINICAL_VERIFIER_QUALIFICATION_EXPIRED" -> HttpStatus.FORBIDDEN;
            case "CLINICAL_RESULT_NOT_FOUND" -> HttpStatus.NOT_FOUND;
            case "CLINICAL_REASON_REQUIRED","CLINICAL_CONFIGURATION_INVALID" -> HttpStatus.UNPROCESSABLE_CONTENT;
            default -> HttpStatus.CONFLICT;
        },reason);
    }
}
