package com.labbuddy.dashboard.service;

import com.labbuddy.dashboard.repository.OperationsRepository;
import com.labbuddy.shared.tenancy.*;
import java.time.*;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;

@Service
public record OperationsService(TenantTransactions tx,OperationsRepository store){
    // A ticket is bound to one branch. Changing branches always rotates context.
    static void selected(UUID branch,List<UUID> requested){
        if(requested!=null&&!requested.equals(List.of(branch))) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    }
    public JsonNode day(SessionAccess a,UUID c,LocalDate date,List<UUID> branches){
        return tx.execute(a,c,"dashboard.read",false,s->{
            selected(s.branch(),branches);
            return store.day(date);
        });
    }
    public List<JsonNode> audit(SessionAccess a,UUID c,Instant from,Instant to,UUID actor,String action,UUID entity,
                                List<UUID> branches,int page){
        if(!from.isBefore(to)||Duration.between(from,to).compareTo(Duration.ofDays(93))>0)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return tx.execute(a,c,"audit.read",false,s->{
            selected(s.branch(),branches);
            return store.monitor("audit",from,to,actor,action,entity,null,page);
        });
    }
    public List<JsonNode> jobs(SessionAccess a,UUID c,String state,int page){
        return tx.execute(a,c,"jobs.read",false,s->store.monitor("jobs",null,null,null,null,null,state,page));
    }
    public Object backup(SessionAccess a,UUID c){
        return tx.executeOrganization(a,c,"backup.read",false,s->{
            var checks=store.monitor("backup",null,null,null,null,null,null,0);
            return checks.isEmpty()?Map.of("outcome","UNKNOWN"):checks.getFirst();
        });
    }
}
