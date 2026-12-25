package com.labbuddy.catalog.dto.request;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.List;
import java.util.UUID;

/** HTTP request DTOs for draft-only Package and Profile Master endpoints. */
public final class PackageDraftRequest {
    private PackageDraftRequest() {}

    public record SectionEntry(@NotBlank @Pattern(regexp = "^(TEST|PARAMETER)$") String kind,
                               @NotNull UUID revisionId) {}

    public record ProfileSection(@NotBlank @Size(max = 120) String title,
                                 @NotNull @Size(max = 200) List<@NotNull @Valid SectionEntry> entries) {}

    public record Presentation(@Size(max = 160) String heading,
                               @Size(max = 160) String reportingTitle,
                               @Size(max = 500) String reportNote,
                               @Size(max = 50) List<@NotNull @Valid ProfileSection> sections) {}

    public record CreatePackage(@NotBlank @Pattern(regexp = "^(PACKAGE|PROFILE)$") String kind,
                                @NotBlank @Size(max = 24) String code,
                                @NotBlank @Size(max = 160) String name,
                                @Size(max = 500) String description,
                                @NotBlank @Size(max = 500) String reason,
                                @NotNull @Size(max = 200) List<@NotNull UUID> definitionRevisions,
                                @Size(max = 200) List<@NotNull UUID> parameterRevisions,
                                @Valid Presentation presentation) {
        public CreatePackage(String kind, String code, String name, String description,
                             String reason, List<UUID> definitionRevisions) {
            this(kind, code, name, description, reason, definitionRevisions, null, null);
        }
    }

    public record RevisePackage(@Min(0) long expectedRevision,
                                @NotBlank @Size(max = 160) String name,
                                @NotBlank @Size(max = 500) String reason,
                                @NotNull @Size(max = 200) List<@NotNull UUID> definitionRevisions,
                                @Size(max = 200) List<@NotNull UUID> parameterRevisions,
                                @Valid Presentation presentation) {
        public RevisePackage(long expectedRevision, String name, String reason,
                             List<UUID> definitionRevisions) {
            this(expectedRevision, name, reason, definitionRevisions, null, null);
        }
    }

    public record UpdateIdentity(@Min(0) long expectedVersion,
                                 @Size(max = 500) String description,
                                 Boolean active) {}
}
