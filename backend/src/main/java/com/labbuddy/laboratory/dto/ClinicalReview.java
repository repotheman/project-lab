package com.labbuddy.laboratory.dto;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import tools.jackson.databind.JsonNode;

public final class ClinicalReview {
    private ClinicalReview() {}

    public enum Stage { PENDING_VERIFICATION, PENDING_AUTHORIZATION, RETURNED, AUTHORIZED }
    public enum Model { COMBINED, STANDARD, INDEPENDENT, INHERIT }
    public enum Action {
        VERIFY("result.verify"), AUTHORIZE("report.authorize"), COMBINED("result.verify"),
        RETURN("result.verify"), AMEND("report.authorize"), COMMUNICATE("result.acknowledge"),
        ACKNOWLEDGE("result.acknowledge");

        private final String permission;
        Action(String permission) { this.permission=permission; }
        public String permission() { return permission; }
    }

    public record Decision(@NotNull Action action,@NotNull UUID resultId,@NotNull UUID workflowId,
                           @Size(max=500) String reason,@Size(max=160) String parameterCode) {}

    public record Settings(boolean organizationDefault,@Min(0) long expectedVersion,@NotNull Model model,
                           boolean allowVerifiedReturn,boolean syntheticEligibility,
                           @Size(max=120) String criticalRecipient,boolean requireAcknowledgment,
                           @NotBlank @Size(max=500) String reason) {}

    public record Workspace(ManualResults.View result, JsonNode workflow, List<JsonNode> history,
                            Map<Action,String> actions, Map<String,Map<Action,String>> criticalActions,
                            JsonNode eligibility) {}

    public record Outcome(UUID decisionId,UUID resultId,Action action) {}
}
