package com.labbuddy.organization.service;

import com.labbuddy.organization.dto.request.ProfileRequest;
import com.labbuddy.organization.dto.response.OrganizationResponse;
import com.labbuddy.organization.repository.DirectoryRepository;
import com.labbuddy.shared.tenancy.TenantTransactions;
import com.labbuddy.shared.tenancy.SessionAccess;
import java.util.UUID;
import org.springframework.stereotype.Service;
import static com.labbuddy.organization.service.AdministrationService.Action.*;

@Service
public class OrganizationService {
    private final AdministrationService commands;
    private final TenantTransactions transactions;
    private final DirectoryRepository directory;

    OrganizationService(AdministrationService commands, TenantTransactions transactions, DirectoryRepository directory) {
        this.commands = commands;
        this.transactions = transactions;
        this.directory = directory;
    }

    public OrganizationResponse profile(SessionAccess actor, UUID revision) {
        return transactions.execute(actor,revision,"organization.read",false,directory::profile);
    }

    public OrganizationResponse updateProfile(SessionAccess actor, UUID revision, UUID key,
            ProfileRequest input) {
        return commands.change(actor,revision,key,PROFILE,null,input,OrganizationResponse.class);
    }
}
