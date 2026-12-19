package com.labbuddy.organization.dto.response;

import com.labbuddy.organization.dto.Contact;
import com.labbuddy.organization.dto.Numbering;
import java.util.UUID;
import java.util.List;

public record BranchResponse(UUID id, String code, String name, Contact contact, String timezone, boolean active,
                List<Numbering> numbering, long version) {}
