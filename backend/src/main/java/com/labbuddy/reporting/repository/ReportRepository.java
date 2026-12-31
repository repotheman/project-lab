package com.labbuddy.reporting.repository;

import com.labbuddy.reporting.dto.Reports.*;
import com.labbuddy.shared.tenancy.TenantTransactions.Scope;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Repository
public class ReportRepository {
    private final JdbcTemplate db;
    private final JsonMapper json;
    public ReportRepository(JdbcTemplate db, JsonMapper json){
        this.db=db;
        this.json=json;
    }
    private List<JsonNode> read(String sql,Object... args){
        return db.query(sql,(r,n)->json.readTree(r.getString(1)),args);
    }
    public void lock(Scope scope,UUID order){
        db.queryForMap("SELECT pg_advisory_xact_lock(hashtextextended(?,660))",
            scope.organization()+"/"+scope.branch()+"/"+order);
    }
    public void lockSettings(Scope scope){
        db.queryForMap("SELECT pg_advisory_xact_lock(hashtextextended(?,711))",scope.organization().toString());
    }
    public List<JsonNode> settings(){
        return read("""
            SELECT jsonb_build_object('id',id,'organization',branch_id IS NULL,'layout',layout,'version',version)
            FROM (SELECT DISTINCT ON (branch_id) * FROM synthetic_report_templates
              ORDER BY branch_id,version DESC) latest ORDER BY branch_id NULLS LAST
            """);
    }
    public UUID save(Scope s,Template t,Layout safe){
        return db.queryForObject("""
            INSERT INTO synthetic_report_templates(organization_id,branch_id,layout,actor)
            VALUES(?,?,?::jsonb,?) RETURNING id
            """,UUID.class,s.organization(),t.organization()?null:s.branch(),json.writeValueAsString(safe),s.actor());
    }
    public JsonNode input(Selection selection){
        return read("SELECT coalesce(synthetic_report_input(?,?), 'null'::jsonb)",selection.item(),selection.result()).getFirst();
    }
    public boolean requiresAmendment(UUID order,Selection selection){
        return Boolean.TRUE.equals(db.queryForObject("""
            SELECT EXISTS(SELECT FROM synthetic_reports r, jsonb_array_elements(r.snapshot->'lines') AS line
              WHERE r.order_id=? AND r.state='RELEASED' AND line->>'item'=? AND line->>'result'<>?
              AND NOT EXISTS(SELECT FROM synthetic_reports successor
                WHERE successor.previous=r.id AND successor.state='RELEASED'))
            """,Boolean.class,order,selection.item().toString(),selection.result().toString()));
    }
    public List<JsonNode> queue(String q,int offset){
        return read("SELECT task FROM synthetic_release_queue(?,?)",q,offset);
    }
    public UUID create(Scope s,Request input,JsonNode snapshot,String intent,String digest){
        return db.queryForObject("""
            INSERT INTO synthetic_reports(organization_id,branch_id,id,order_id,template_id,previous,reason,
                actor,snapshot,intent,digest) VALUES(?,?,gen_random_uuid(),?,?,?,?,?,?::jsonb,?,?) RETURNING id
            """,UUID.class,s.organization(),s.branch(),input.order(),UUID.fromString(snapshot.path("template").asText()),
            input.previous(),input.reason(),s.actor(),json.writeValueAsString(snapshot),intent,digest);
    }
    public List<JsonNode> history(String query,UUID order,UUID patient,int offset,boolean fresh){
        return read("""
            SELECT jsonb_build_object('id',id,'number',number,'order',order_id,'state',state,'previous',previous,
             'requester',actor=current_setting('lab.actor')::uuid,
             'recovery',CASE WHEN state<>'RELEASED' THEN synthetic_render_status(id) END,
             'awaitingMfa',state='PENDING' AND actor=current_setting('lab.actor')::uuid AND NOT ?,
             'name',snapshot#>>'{lines,0,name}','patientNumber',snapshot#>>'{lines,0,number}',
             'releasedAt',released_at,'createdAt',created_at,'items',(
              SELECT jsonb_agg(jsonb_build_object('test',l->>'test','item',l->>'item','result',l->>'result'))
              FROM jsonb_array_elements(snapshot->'lines') l),
             'superseded',EXISTS(SELECT FROM synthetic_reports x WHERE x.previous=r.id AND x.state='RELEASED'))
            FROM synthetic_reports r
            WHERE (?::uuid IS NULL OR order_id=?) AND (?::uuid IS NULL OR
                (state='RELEASED' AND snapshot#>>'{lines,0,patient}'=?))
            AND (position(? in lower(concat_ws(' ',number::text,order_id::text,snapshot#>>'{lines,0,name}',
                snapshot#>>'{lines,0,number}')))>0 OR EXISTS (SELECT FROM jsonb_array_elements(snapshot->'lines') l,
                jsonb_array_elements(l->'samples') s WHERE lower(s->>'sampleNumber')=?))
            ORDER BY created_at DESC,id LIMIT 25 OFFSET ?
            """,fresh,order,order,patient,Objects.toString(patient,""),query,query,offset);
    }
    public void link(Scope s,UUID failed,UUID successor,String reason){
        db.update("INSERT INTO synthetic_report_retries(organization_id,branch_id,failed,successor,reason) VALUES(?,?,?,?,?)",
            s.organization(),s.branch(),failed,successor,reason);
    }
    public Job job(UUID id){
        return db.query("SELECT * FROM synthetic_reports WHERE id=?",(r,n)->new Job(id,r.getLong("number"),
            r.getString("state"),r.getObject("actor",UUID.class),r.getObject("order_id",UUID.class),
            r.getObject("previous",UUID.class),json.readTree(r.getString("snapshot")),r.getString("digest"),
            r.getString("sha256"),r.getInt("bytes"),r.getInt("attempts")),id).stream().findFirst().orElse(null);
    }
    /** Only unwind the current claim. The snapshot, release state and any newer lease stay untouched. */
    public boolean pause(UUID id,UUID lease){
        return db.update("""
            UPDATE synthetic_reports SET lease=NULL,expires=NULL,attempts=attempts-1
            WHERE id=? AND lease=? AND state='PENDING' AND attempts>0
              AND actor=current_setting('lab.actor')::uuid
            """,id,lease)==1;
    }
    public boolean expire(UUID id){
        return db.update("""
          UPDATE synthetic_reports SET state='FAILED',lease=NULL,expires=NULL
          WHERE id=? AND state='PENDING' AND attempts>=3 AND expires<clock_timestamp()
          """,id)==1;
    }
    public boolean claim(UUID id,UUID lease){
        return db.update("""
          UPDATE synthetic_reports SET lease=?,expires=clock_timestamp()+interval '2 minutes',attempts=attempts+1
          WHERE id=? AND state='PENDING' AND attempts<3 AND (lease IS NULL OR expires<clock_timestamp())
          """,lease,id)==1;
    }
    public boolean finish(UUID id,UUID lease,String digest,int size){
        return db.update("""
            UPDATE synthetic_reports SET state='RELEASED',sha256=?,bytes=?,released_at=clock_timestamp()
            WHERE id=? AND lease=? AND expires>clock_timestamp() AND state='PENDING'
            """,digest,size,id,lease)==1;
    }
    public void fail(UUID id,UUID lease,boolean stale){
        db.update("""
            UPDATE synthetic_reports SET lease=NULL,expires=NULL,
            state=CASE WHEN attempts>=3 OR ? THEN 'FAILED' ELSE 'PENDING' END
            WHERE id=? AND lease=? AND state='PENDING'
            """,stale,id,lease);
    }
}
