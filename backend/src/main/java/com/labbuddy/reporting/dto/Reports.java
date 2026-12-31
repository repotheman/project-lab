package com.labbuddy.reporting.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.*;
import tools.jackson.databind.JsonNode;

public final class Reports {
    private Reports() {}
    public enum Mode { DIGITAL, PREPRINTED, PDF, INHERIT }
    public record Layout(@NotNull Mode mode,@NotBlank @Size(max=65) String heading,
        @NotNull @Size(max=100) String contact,@NotNull @Size(max=100) String footer,
        @Min(10) @Max(65) int top,@Min(10) @Max(55) int bottom,
        @Min(10) @Max(32) int left,@Min(10) @Max(32) int right,
        @Min(9) @Max(12) int font,boolean partial,boolean combined,boolean requirePaid,
        @Size(max=3000000) String background,@Size(max=350000) String logo) {}
    public record Template(boolean organization,UUID expected,@Valid @NotNull Layout layout,
        @Size(max=64) String previewDigest) {}
    public record Selection(@NotNull UUID item,@NotNull UUID result) {}
    public record Request(@NotNull UUID order,@NotNull @Size(min=1,max=32) List<@NotNull @Valid Selection> items,
        UUID previous,@Size(max=500) String reason,@Size(max=64) String previewDigest) {}
    public record Job(UUID id,long number,String state,UUID actor,UUID order,UUID previous,
        JsonNode snapshot,String digest,String sha256,int bytes,int attempts) {}
    public record Preview(String digest,String pdf) {}
    public record ClinicalPreview(String digest,List<String> pages) {}
}
