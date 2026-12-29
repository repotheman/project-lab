package com.labbuddy.laboratory.repository;

import com.labbuddy.laboratory.dto.ManualResults.*;
import com.labbuddy.shared.tenancy.TenantTransactions.Scope;
import java.time.LocalDate;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectReader;
import tools.jackson.databind.json.JsonMapper;

@Repository
public class ManualResultRepository {
    private final JdbcTemplate db;
    private final ObjectReader evidence;

    public ManualResultRepository(JdbcTemplate db, JsonMapper json) {
        this.db=db;
        this.evidence=json.readerFor(JsonNode.class).with(DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS);
    }

    public List<Task> worklist(UUID item, String search, UUID department, LocalDate from, LocalDate through,
                               Boolean urgent, int offset) {
        return db.query("""
            SELECT task.*,synthetic_result_due_at(task.item_id) AS due_at
            FROM synthetic_laboratory_worklist_with_requirements(?,?,?,?,?,?,?) task
            """,(row,index)->
            new Task(row.getObject("item_id",UUID.class),row.getObject("order_id",UUID.class),
                row.getObject("patient_id",UUID.class),row.getString("patient_no"),row.getString("patient_name"),
                row.getObject("test_revision",UUID.class),row.getString("test_code"),row.getString("test_name"),
                row.getObject("department_id",UUID.class),row.getString("department_name"),row.getBoolean("urgent"),
                row.getTimestamp("booked_at").toInstant(),Optional.ofNullable(row.getTimestamp("due_at"))
                    .map(java.sql.Timestamp::toInstant).orElse(null),row.getString("result_state"),
                List.of((String[])row.getArray("samples").getArray()),row.getBoolean("entry_allowed"),
                row.getBoolean("submit_allowed"),row.getBoolean("cancelled"),evidence.readTree(row.getString("requirements"))),item,search,department,from,through,urgent,offset);
    }

    public List<Specimen> specimens(Task task) {
        return db.query("SELECT * FROM synthetic_result_specimens(?,?) ORDER BY requirement",(row,index)->
            new Specimen(row.getObject("requirement",UUID.class),row.getObject("specimen",UUID.class),
                row.getString("state"),row.getString("sample_number"),row.getBoolean("entry_allowed"),
                row.getBoolean("submit_allowed")),task.order(),task.item());
    }

    public List<Department> departments() {
        return db.query("SELECT id,name FROM synthetic_worklist_departments()",(row,index)->
            new Department(row.getObject("id",UUID.class),row.getString("name")));
    }

    public JsonNode configuration(UUID item) {
        return evidence.readTree(db.queryForObject("SELECT synthetic_result_configuration(?)::text",String.class,item));
    }

    public void lock(Scope scope, UUID order) {
        db.queryForMap("SELECT pg_advisory_xact_lock(hashtextextended(?,660))",
            scope.organization()+"/"+scope.branch()+"/"+order);
    }

    public List<Revision> history(Scope scope, UUID item, int offset) {
        return db.query("""
            SELECT id,revision,state,actor,recorded_at,evidence FROM synthetic_result_revisions
            WHERE (organization_id,branch_id,item_id)=(?,?,?)
            ORDER BY revision DESC LIMIT 25 OFFSET ?
            """,(row,index)->new Revision(row.getObject("id",UUID.class),row.getInt("revision"),row.getString("state"),
                row.getObject("actor",UUID.class),row.getTimestamp("recorded_at").toInstant(),
                evidence.readTree(row.getString("evidence"))),scope.organization(),scope.branch(),item,offset);
    }

    public UUID append(Scope scope, Task task, int revision, String state, JsonNode evidence) {
        return db.queryForObject("""
            INSERT INTO synthetic_result_revisions
                (organization_id,branch_id,item_id,test_revision,revision,state,actor,evidence)
            VALUES (?,?,?,?,?,?,?,?::jsonb) RETURNING id
            """,UUID.class,scope.organization(),scope.branch(),task.item(),task.testRevision(),revision,state,
            scope.actor(),evidence.toString());
    }

    public Revision find(Scope scope, UUID item, UUID id) {
        return db.queryForObject("""
            SELECT id,revision,state,actor,recorded_at,evidence FROM synthetic_result_revisions
            WHERE (organization_id,branch_id,item_id,id)=(?,?,?,?)
            """,(row,index)->new Revision(row.getObject("id",UUID.class),row.getInt("revision"),row.getString("state"),
                row.getObject("actor",UUID.class),row.getTimestamp("recorded_at").toInstant(),
                evidence.readTree(row.getString("evidence"))),scope.organization(),scope.branch(),item,id);
    }
}
