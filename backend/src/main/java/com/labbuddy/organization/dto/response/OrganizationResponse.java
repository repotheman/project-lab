package com.labbuddy.organization.dto.response;

import com.labbuddy.organization.dto.Contact;
import com.labbuddy.organization.dto.Numbering;
import java.util.UUID;
import java.util.List;

public record OrganizationResponse(UUID id, String name, Contact contact, String registration, String accreditation,
                        String currency, String timezone, List<Numbering> numbering,
                        Boolean mobileRequired, UUID logoId, long version) {}
