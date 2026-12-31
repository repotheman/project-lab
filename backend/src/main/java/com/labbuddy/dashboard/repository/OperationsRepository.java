package com.labbuddy.dashboard.repository;

import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Repository
public class OperationsRepository {
    private final JdbcTemplate db;
    private final JsonMapper json;
    public OperationsRepository(JdbcTemplate db,JsonMapper json){this.db=db;this.json=json;}

    public JsonNode day(LocalDate date){
        return json.readTree(db.queryForObject("SELECT operations_day(?)::text",String.class,date));
    }
    public List<JsonNode> monitor(String panel,Instant from,Instant to,UUID actor,String action,UUID entity,String state,int page){
        return db.query("SELECT * FROM operations_monitor(?,?::timestamptz,?::timestamptz,?,?,?,?,?)",
            (row,n)->json.readTree(row.getString(1)),panel,Objects.toString(from,null),Objects.toString(to,null),
            actor,action,entity,state,page*25);
    }
}
