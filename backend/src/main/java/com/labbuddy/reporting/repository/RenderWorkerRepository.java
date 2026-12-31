package com.labbuddy.reporting.repository;

import com.labbuddy.shared.config.AuthPolicy;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.stereotype.Repository;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Repository
@ConditionalOnProperty(name={"labbuddy.reporting.synthetic-enabled","labbuddy.clinical.synthetic-enabled",
    "labbuddy.reporting.worker-enabled"},havingValue="true")
public class RenderWorkerRepository {
    public record Claim(UUID organization,UUID branch,UUID report,UUID lease) {}
    private final JdbcTemplate db;
    private final JsonMapper json;
    private final AuthPolicy policy;

    public RenderWorkerRepository(@Value("${spring.datasource.url}") String url,
            @Value("${REPORT_WORKER_PASSWORD}") String password,JsonMapper json,AuthPolicy policy){
        if(password.isBlank())throw new IllegalArgumentException("Missing reporting worker credentials");
        db=new JdbcTemplate(new DriverManagerDataSource(url,"lab_render_worker",password));
        db.setQueryTimeout(30);
        this.json=json;
        this.policy=policy;
        Boolean allowed=db.queryForObject("""
            SELECT current_user='lab_render_worker' AND NOT has_table_privilege('synthetic_reports','SELECT')
            AND has_function_privilege('claim_synthetic_render()','EXECUTE')
            """,Boolean.class);
        if(!Boolean.TRUE.equals(allowed))throw new IllegalStateException("Invalid report worker role");
    }

    public Claim claim(){
        return db.query("select * from claim_synthetic_render()",
            (rs,n)->new Claim(rs.getObject(1,UUID.class),rs.getObject(2,UUID.class),
                rs.getObject(3,UUID.class),rs.getObject(4,UUID.class))).stream().findFirst().orElse(null);
    }

    public JsonNode step(Claim claim,String action,String checksum,Integer length){
        String result=db.queryForObject("""
            select synthetic_render_step(?,?,?,?,?,?,?,?::text,?::integer)::text
            """,String.class,claim.organization(),claim.branch(),claim.report(),claim.lease(),
            action,policy.freshSeconds(),policy.lockSeconds(),checksum,length);
        return result==null?null:json.readTree(result);
    }

    public String disposition(UUID org,UUID branch,UUID job){
        return db.queryForObject("select synthetic_render_disposition(?,?,?)",String.class,org,branch,job);
    }
}
