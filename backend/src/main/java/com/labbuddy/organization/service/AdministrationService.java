package com.labbuddy.organization.service;

import com.labbuddy.organization.domain.AdministrationRules;
import com.labbuddy.organization.dto.response.EmployeeResponse;
import com.labbuddy.organization.dto.response.EmployeeAccessResponse;
import com.labbuddy.organization.dto.response.Page;
import com.labbuddy.organization.repository.AdministrationRepository;
import com.labbuddy.shared.service.IdempotencyService;
import com.labbuddy.shared.tenancy.SessionAccess;
import com.labbuddy.shared.tenancy.TenantTransactions;
import java.util.*;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.HttpStatus;
import org.slf4j.MDC;
import org.springframework.stereotype.Service;
import tools.jackson.databind.json.JsonMapper;

@Service
record AdministrationService(TenantTransactions tx, AdministrationRepository repository,
                                    IdempotencyService replay, JsonMapper json) {
    enum Action {
        PROFILE("organization.manage"), ADD_BRANCH("branch.manage"), EDIT_BRANCH("branch.manage"),
        ENROLL("employee.manage"), EDIT_EMPLOYEE("employee.manage"), ASSIGN("employee.manage"),
        ADD_ROLE("role.manage"), EDIT_ROLE("role.manage");
        final String permission;
        Action(String permission) { this.permission=permission; }
        boolean wide() { return this!=EDIT_BRANCH && this!=ASSIGN; }
    }

    public <T> T change(SessionAccess actor, UUID revision, UUID key, Action action,
                        UUID id, Object request, Class<T> response) {
        if (!AdministrationRules.valid(request,id))
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT);
        String body=json.writeValueAsString(request);
        return tx.administer(actor,revision,action.permission,scope->{
            repository.require(action.permission,action.wide());
            UUID receipt=replay.once(scope,action.name()+"/"+id,key,json.writeValueAsBytes(request),()->
                repository.execute(action.name(),id,body,UUID.fromString(MDC.get("correlationId"))));
            return repository.receipt(receipt,action.name(),response);
        });
    }

    EmployeeAccessResponse access(SessionAccess actor,UUID revision,UUID employee) {
        return tx.execute(actor,revision,"employee.manage",false,scope->{
            repository.require("employee.manage",true);
            repository.require("role.manage",true);
            return repository.access(scope.organization(),scope.branch(),employee);
        });
    }

    public <T> Page<T> list(SessionAccess actor,UUID revision,Class<T> type,Map<String,String> query) {
        String needed=type==EmployeeResponse.class ? "employee.manage" : "role.manage";
        return tx.execute(actor,revision,needed,false,scope->{
            repository.require(needed,true);
            return repository.list(type,query);
        });
    }
}
