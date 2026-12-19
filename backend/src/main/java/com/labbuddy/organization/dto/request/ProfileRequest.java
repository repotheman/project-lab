package com.labbuddy.organization.dto.request;

import com.labbuddy.organization.dto.Contact;
import com.labbuddy.organization.dto.Numbering;
import java.util.UUID;
import java.util.List;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;

public record ProfileRequest(@NotNull @PositiveOrZero Long expectedVersion,
                          @Size(min=1,max=120) String name, @Valid Contact contact,
                          @Size(max=120) String registration, @Size(max=120) String accreditation,
                          String currency, String timezone, Boolean mobileRequired,
                          @Size(max=32) List<@Valid @NotNull Numbering> numbering, UUID logoId) {}
