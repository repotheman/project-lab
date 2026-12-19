package com.labbuddy.organization.dto.request;

import com.labbuddy.organization.dto.Contact;
import com.labbuddy.organization.dto.Numbering;
import java.util.UUID;
import java.util.List;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;

public record BranchRequest(@PositiveOrZero Long expectedVersion,
                         @Pattern(regexp="[A-Z0-9_-]{1,24}") String code,
                         @Size(min=1,max=120) String name, @Valid Contact contact, String timezone,
                         Boolean active, @Size(max=32) List<@Valid @NotNull Numbering> numbering,
                         UUID managerId) {}
