package com.labbuddy.laboratory.repository;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import com.labbuddy.laboratory.dto.ManualResults.Department;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Repository
public class ClinicalReviewRepository {
    private final JdbcTemplate db;
    private final JsonMapper json;

    public ClinicalReviewRepository(JdbcTemplate db, JsonMapper json) {
        this.db=db;
        this.json=json;
    }
    public List<JsonNode> queue(String query, UUID department, LocalDate from, LocalDate through,
                                Boolean urgent, String stage, int offset) {
        return db.query("SELECT task::text FROM synthetic_clinical_queue(?,?,?,?,?,?,?)",
            (row,index)->json.readTree(row.getString(1)),query,department,from,through,urgent,stage,offset);
    }

    public JsonNode settings(boolean edit) {
        return read("SELECT synthetic_clinical_settings(?)::text",edit);
    }

    public List<Department> departments() {
        return db.query("SELECT id,name FROM synthetic_clinical_departments()",
            (row,index)->new Department(row.getObject("id",UUID.class),row.getString("name")));
    }

    public UUID configure(boolean organizationDefault,long expected,String model,boolean allowVerifiedReturn,
                          boolean syntheticEligibility,String recipient,boolean requireAcknowledgment,String reason) {
        return db.queryForObject("SELECT write_synthetic_clinical_workflow(?,?,?,?,?,?,?,?)",UUID.class,
            organizationDefault,expected,model,allowVerifiedReturn,syntheticEligibility,recipient,requireAcknowledgment,reason);
    }

    public List<JsonNode> history(UUID item,int offset) {
        return db.query("""
            SELECT jsonb_build_object('id',id,'result',result_id,'action',action,'actor',actor,'person',person_id,
                'workflow',workflow_id,'qualificationEvidence',qualification_evidence,'verification',verification_id,
                'reason',reason,'parameter',parameter_code,'recipient',recipient,'recordedAt',recorded_at)::text
            FROM synthetic_clinical_decisions WHERE item_id=?
            ORDER BY recorded_at DESC,id DESC LIMIT 25 OFFSET ?
            """,(row,index)->json.readTree(row.getString(1)),item,offset);
    }

    public JsonNode preflight(UUID item,UUID result,UUID workflow,String action,String parameter,
                              boolean assurance,boolean transition) {
        return read("SELECT synthetic_clinical_preflight(?,?,?,?,?,?,?)::text",
            item,result,workflow,action,parameter,assurance,transition);
    }

    public JsonNode decide(UUID item,UUID result,UUID workflow,String action,String reason,String parameter,UUID correlation) {
        return read("SELECT record_synthetic_clinical_decision(?,?,?,?,?,?,?)::text",
            item,result,workflow,action,reason,parameter,correlation);
    }

    public boolean replayAllowed(UUID decision) {
        return Boolean.TRUE.equals(db.queryForObject("SELECT synthetic_clinical_replay_allowed(?)",Boolean.class,decision));
    }

    public JsonNode eligibility(UUID item,UUID result) {
        return read("SELECT synthetic_clinical_eligibility(?,?)::text",item,result);
    }

    private JsonNode read(String sql,Object... parameters) {
        var value=db.queryForObject(sql,String.class,parameters);
        return value==null?null:json.readTree(value);
    }
}
