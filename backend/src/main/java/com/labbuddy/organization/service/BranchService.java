package com.labbuddy.organization.service;

import com.labbuddy.organization.dto.request.BranchRequest;
import com.labbuddy.organization.dto.response.BranchResponse;
import com.labbuddy.organization.dto.response.Page;
import com.labbuddy.organization.repository.DirectoryRepository;
import com.labbuddy.shared.tenancy.TenantTransactions;
import com.labbuddy.shared.tenancy.SessionAccess;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;
import static com.labbuddy.organization.service.AdministrationService.Action.*;

@Service
public class BranchService {
    private final AdministrationService commands;
    private final TenantTransactions transactions;
    private final DirectoryRepository directory;

    BranchService(AdministrationService commands, TenantTransactions transactions, DirectoryRepository directory) {
        this.commands = commands;
        this.transactions = transactions;
        this.directory = directory;
    }

    public Page<BranchResponse> branches(SessionAccess actor, UUID revision, Map<String,String> query) {
        return transactions.execute(actor,revision,"branch.read",false,scope->directory.branches(query));
    }

    public BranchResponse addBranch(SessionAccess actor, UUID revision, UUID key,
            BranchRequest input) {
        return commands.change(actor,revision,key,ADD_BRANCH,null,input,BranchResponse.class);
    }

    public BranchResponse editBranch(SessionAccess actor, UUID revision, UUID key,
            UUID id, BranchRequest input) {
        return commands.change(actor,revision,key,EDIT_BRANCH,id,input,BranchResponse.class);
    }
}
