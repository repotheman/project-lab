package com.labbuddy.organization.repository;

import com.labbuddy.organization.dto.response.EmployeeResponse;
import com.labbuddy.organization.dto.response.EmployeeAccessResponse;
import com.labbuddy.organization.dto.response.Page;
import com.labbuddy.organization.dto.response.PermissionResponse;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

@Repository
public class AdministrationRepository {
    private final JdbcTemplate db;
    private final JsonMapper json;

    AdministrationRepository(JdbcTemplate db, JsonMapper json) {
        this.db = db;
        this.json = json;
    }

    public void require(String code,boolean wide) {
        db.queryForMap("select require_admin(?,?)",code,wide);
    }

    public UUID execute(String action, UUID target, String body, UUID correlation) {
        return db.queryForObject("select change_administration(?,?,jsonb_strip_nulls(?::jsonb),?)",
            UUID.class,action,target,body,correlation);
    }

    public <T> T receipt(UUID id,String action,Class<T> type) {
        String result=db.queryForObject("select result::text from admin_receipts where id=? and operation=?",
            String.class,id,action);
        return json.readValue(result,type);
    }

    public EmployeeAccessResponse access(UUID org,UUID branch,UUID employee) {
        // One snapshot under runtime RLS. Preserve dormant bindings but never describe them as usable.
        var rows=db.query("""
            select jsonb_build_object('membershipId',m.id,'branchId',?::uuid,'membershipActive',m.active,
              'organizationGrants',available_organization_grants(m.user_id,m.id),
              'branchRoles',coalesce((
                select jsonb_agg(role_view(r.organization_id,r.id)-'version' order by r.name,r.id)
                from branch_memberships bm
                join role_grants g on (g.organization_id,g.branch_id,g.branch_membership_id)=
                  (bm.organization_id,bm.branch_id,bm.id)
                join roles r on (r.organization_id,r.id)=(g.organization_id,g.role_id)
                where bm.organization_id=m.organization_id and bm.membership_id=m.id and bm.branch_id=?
              ),'[]'::jsonb))::text
            from memberships m where m.organization_id=? and m.id=?
            """,(rs,n)->json.readValue(rs.getString(1),EmployeeAccessResponse.class),branch,branch,org,employee);
        return rows.stream().findFirst().orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    public <T> Page<T> list(Class<T> result, Map<String,String> query) {
        boolean staff=result==EmployeeResponse.class, permissions=result==PermissionResponse.class;
        var pg=new DirectoryRepository.Paging(query,staff);
        String from;
        String order;
        if (permissions) {
            if (!query.getOrDefault("sort","code").equals("code")) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            from=" from (select code,jsonb_build_object('code',code) data from delegable_codes()) d";
            order=" order by code";
        } else {
            from=staff ? """
                 from (select id,display_name as name,created_at,active,
                   employee_view(organization_id,current_setting('lab.branch')::uuid,id) data from memberships) d
                """ : """
                 from (select id,name,created_at,role_view(organization_id,id) data from roles) d
                """;
            from=" "+from;
            if (pg.active()!=null) from+=pg.active()?" where active":" where not active";
            order=pg.order();
        }
        var items=db.query("select data::text"+from+order+" limit ? offset ?",
            (rs,i)->json.readValue(rs.getString(1),result),pg.size(),pg.offset());
        return new Page<>(items,pg.page(),pg.size(),db.queryForObject("select count(*)"+from,Long.class));
    }
}
