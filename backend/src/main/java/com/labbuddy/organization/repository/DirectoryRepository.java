package com.labbuddy.organization.repository;

import com.labbuddy.organization.dto.Contact;
import com.labbuddy.organization.dto.Numbering;
import com.labbuddy.organization.dto.response.BranchResponse;
import com.labbuddy.organization.dto.response.OrganizationResponse;
import com.labbuddy.organization.dto.response.Page;
import com.labbuddy.shared.tenancy.TenantTransactions;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

@Repository
public class DirectoryRepository {
    private final JdbcTemplate db;
    private final JsonMapper json;
    DirectoryRepository(JdbcTemplate db, JsonMapper json) { this.db=db; this.json=json; }

    public OrganizationResponse profile(TenantTransactions.Scope scope) {
        return db.queryForObject("""
            select o.id,o.name,c.contact,c.registration,c.accreditation,c.currency,c.timezone,
                   c.numbering,c.mobile_required,c.logo_id,coalesce(c.version,0)
              from organizations o left join organization_config c on c.organization_id=o.id where o.id=?
            """, (rs,i)->new OrganizationResponse(rs.getObject(1,UUID.class),rs.getString(2),contact(rs.getString(3)),
                rs.getString(4),rs.getString(5),rs.getString(6),rs.getString(7),numbers(rs.getString(8)),
                rs.getObject(9,Boolean.class),rs.getObject(10,UUID.class),rs.getLong(11)),scope.organization());
    }

    private Contact contact(String raw) { return raw==null ? null : json.readValue(raw,Contact.class); }
    private List<Numbering> numbers(String raw) {
        return raw==null ? List.of() : Arrays.asList(json.readValue(raw,Numbering[].class));
    }

    public Page<BranchResponse> branches(Map<String,String> query) {
        var page = new Paging(query,true);
        String where = page.active()==null ? "" : page.active() ? " where active" : " where not active";
        String source = " from directory_branches()" + where;
        var rows = db.query("select *" + source + page.order() + " limit ? offset ?", (rs,i) ->
            new BranchResponse(rs.getObject(1,UUID.class),rs.getString(2),rs.getString(3),contact(rs.getString(4)),
                rs.getString(5),rs.getBoolean(6),numbers(rs.getString(7)),rs.getLong(8)),page.size(),page.offset());
        return new Page<>(rows,page.page(),page.size(),db.queryForObject("select count(*)"+source,Long.class));
    }

    public record Paging(int page, int size, String sort, Boolean active) {
        public Paging(Map<String,String> q, boolean filter) {
            this(number(q,"page",0),number(q,"size",25),q.getOrDefault("sort","-createdAt"),
                q.containsKey("active") ? Boolean.valueOf(q.get("active")) : null);
            if (!Set.of("size","page","sort","active").containsAll(q.keySet()) || page<0 || size<1 || size>100
                || active!=null && (!filter || !Set.of("true","false").contains(q.get("active")))) throw bad();
        }
        private static int number(Map<String,String> q,String field,int fallback) {
            try { return q.containsKey(field) ? Integer.parseInt(q.get(field)) : fallback; }
            catch (NumberFormatException e) { throw bad(); }
        }
        private static ResponseStatusException bad() { return new ResponseStatusException(HttpStatus.BAD_REQUEST); }
        long offset() { return (long)page*size; }
        String order() {
            return switch(sort) {
                case "name" -> " order by name,id";
                case "-name" -> " order by name desc,id";
                case "createdAt" -> " order by created_at,id";
                case "-createdAt" -> " order by created_at desc,id";
                default -> throw bad();
            };
        }
    }
}
