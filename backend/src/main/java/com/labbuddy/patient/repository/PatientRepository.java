package com.labbuddy.patient.repository;

import com.labbuddy.patient.dto.request.*;
import com.labbuddy.patient.dto.request.PatientRequest.*;
import com.labbuddy.patient.dto.response.PatientResponse;
import com.labbuddy.patient.dto.response.PatientResponse.*;
import com.labbuddy.shared.tenancy.TenantTransactions.Scope;
import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import tools.jackson.databind.json.JsonMapper;
import static com.labbuddy.patient.domain.PatientRules.*;

@Repository
public class PatientRepository {
    private final JdbcTemplate db;
    private final JsonMapper json;

    PatientRepository(JdbcTemplate db, JsonMapper json) {
        this.db=db;
        this.json=json;
    }

    public boolean allowed(UUID ticket, UUID revision, String code) {
        return db.queryForObject("select exists(select 1 from verify_scope(?,?,?))",Boolean.class,ticket,revision,code);
    }

    public record Config(boolean required, LocalDate today, String prefix, String period) {}

    public Config lockDirectory(UUID org) {
        db.queryForMap("select pg_advisory_xact_lock(hashtextextended(?::text,41))",org);
        return db.queryForObject("""
            select coalesce(c.mobile_required,false), (now() at time zone coalesce(c.timezone,'UTC'))::date,
                   n->>'prefix',n->>'period'
            from organizations o left join organization_config c on c.organization_id=o.id
            left join lateral jsonb_array_elements(c.numbering) n on n->>'kind'='PATIENT'
            where o.id=?
            """,(r,i)->new Config(r.getBoolean(1),r.getObject(2,LocalDate.class),r.getString(3),r.getString(4)),org);
    }

    public long next(UUID org, String period) {
        return db.queryForObject("""
            insert into patient_counters as c values(?,?,1)
            on conflict (organization_id,period_key) do update set last_value=c.last_value+1 returning last_value
            """,Long.class,org,period);
    }

    private static final String MATCH = """
        select q.id,q.version from patients q where q.organization_id=p.organization_id and q.id<>p.id and
        ((lower(q.full_name)=lower(p.full_name) and (q.birth_date=p.birth_date or
          (q.age_value=p.age_value and q.age_unit=p.age_unit and q.observed_on=p.observed_on)))
         or exists(select 1 from patient_contacts a join patient_contacts b
          on a.organization_id=b.organization_id and a.normalized=b.normalized and a.kind=b.kind
          where a.organization_id=p.organization_id and a.patient_id=p.id and b.patient_id=q.id and a.kind='MOBILE'))
        """;

    public List<String> matches(UUID org,UUID id) {
        return db.query("select m.id,m.version from patients p cross join lateral ("+MATCH+
            ") m where p.organization_id=? and p.id=? order by m.id",
            (r,i)->r.getString(1)+":"+r.getLong(2),org,id);
    }

    public Page<Summary> search(UUID org, SearchRequest input, String phone, int page, int size) {
        var args = new ArrayList<Object>();
        args.add(org);
        String where=" from patients p where p.organization_id=?";
        if (!clean(input.name()).isEmpty()) {
            where+=" and starts_with(lower(p.full_name),lower(?))";
            args.add(clean(input.name()));
        }
        if (!clean(input.patientNo()).isEmpty()) {
            where+=" and p.patient_no=?";
            args.add(clean(input.patientNo()).toUpperCase(Locale.ROOT));
        }
        if (!phone.isEmpty()) {
            where+=" and exists(select 1 from patient_contacts c where c.organization_id=p.organization_id and c.patient_id=p.id and kind='MOBILE' and normalized=?)";
            args.add(phone);
        }
        String order=switch (Objects.toString(input.sort(),"")) {
            case "name" -> "lower(full_name)";
            case "createdAt" -> "created_at";
            default -> "created_at desc";
        };
        long total=db.queryForObject("select count(*)"+where,Long.class,args.toArray());
        args.add(size);
        args.add((long)page*size);
        var rows=db.query("""
            select p.id,p.patient_no,p.full_name,coalesce('DOB '||birth_date::text,age_value||' '||age_unit||' on '||observed_on),
            (select '••••'||right(normalized,4) from patient_contacts c where c.organization_id=p.organization_id
              and c.patient_id=p.id and kind='MOBILE' order by normalized limit 1),
            exists(
            """+MATCH+")"+where+" order by "+order+",p.id limit ? offset ?",
            (r,i)->new Summary(r.getObject(1,UUID.class),r.getString(2),r.getString(3),r.getString(4),r.getString(5),r.getBoolean(6)),args.toArray());
        return new Page<>(rows,page,size,total);
    }

    public Optional<PatientResponse> find(UUID org,UUID id,boolean notes) {
        return db.query("""
            select p.*, (select jsonb_agg(jsonb_build_object('kind',kind,'value',value) order by kind,normalized)
            from patient_contacts c where c.organization_id=p.organization_id and patient_id=p.id) contacts
            from patients p where organization_id=? and id=?
            """,(r,i)->new PatientResponse(id,r.getString("patient_no"),r.getLong("version"),r.getString("full_name"),
                r.getObject("birth_date",LocalDate.class),r.getString("age_unit")==null?null:
                new Age(r.getInt("age_value"),Unit.valueOf(r.getString("age_unit")),r.getObject("observed_on",LocalDate.class)),
                r.getString("sex"),List.of(json.readValue(Objects.toString(r.getString("contacts"),"[]"),Contact[].class)),
                r.getObject("doctor_id",UUID.class),notes?r.getString("restricted_notes"):null),org,id).stream().findFirst();
    }

    public boolean save(Scope scope,UUID id,String number,PatientRequest p,boolean notes) {
        var org=scope.organization();
        Age age=p.age();
        Integer value=age==null?null:age.value();
        String unit=age==null?null:age.unit().name();
        LocalDate date=age==null?null:age.observedOn();
        if (number!=null) {
            db.update("""
                insert into patients(id,organization_id,patient_no,created_by,full_name,birth_date,age_value,
                 age_unit,observed_on,sex,doctor_id,restricted_notes) values(?,?,?,?,?,?,?,?,?,?,?,?)
                """,id,org,number,scope.actor(),clean(p.fullName()),p.birthDate(),value,unit,date,p.sex(),p.doctorId(),p.restrictedNotes());
        } else {
            if (db.update("""
                update patients set full_name=?,birth_date=?,age_value=?,age_unit=?,observed_on=?,sex=?,doctor_id=?,
                 restricted_notes=case when ? then ? else restricted_notes end,version=version+1,updated_at=now()
                 where organization_id=? and id=? and version=?
                """,clean(p.fullName()),p.birthDate(),value,unit,date,p.sex(),p.doctorId(),notes,p.restrictedNotes(),org,id,p.expectedVersion())!=1) return false;
            db.update("delete from patient_contacts where organization_id=? and patient_id=?",org,id);
        }
        for (Contact c:p.contacts()) db.update("""
            insert into patient_contacts(organization_id,patient_id,kind,value,normalized) values(?,?,?,?,?)
            """,org,id,c.kind().name(),clean(c.value()),normalize(c));
        return true;
    }

    public UUID snapshot(Scope scope,UUID id,String reason) {
        UUID receipt=UUID.randomUUID();
        var p=find(scope.organization(),id,true).orElseThrow();
        db.update("""
            insert into patient_revisions(id,organization_id,patient_id,version,actor,duplicate_reason,snapshot)
            values(?,?,?,?,?,?,?::jsonb)
            """,receipt,scope.organization(),id,p.version(),scope.actor(),reason,json.writeValueAsString(p));
        return receipt;
    }

    public PatientResponse receipt(UUID org,UUID receipt,boolean notes) {
        return json.readValue(db.queryForObject("""
            select case when ? then snapshot else snapshot-'restrictedNotes' end
            from patient_revisions where organization_id=? and id=?
            """,String.class,notes,org,receipt),PatientResponse.class);
    }

    public UUID addDoctor(Scope s,DoctorRequest p) {
        UUID id=UUID.randomUUID();
        db.update("insert into doctors(id,organization_id,name,contact,created_by) values(?,?,?,?::jsonb,?)",
            id,s.organization(),clean(p.name()),json.writeValueAsString(p.contact()),s.actor());
        return id;
    }

    public Page<Doctor> doctors(UUID org,UUID id,String name,int page,int size) {
        String where=" from doctors where active and organization_id=? and starts_with(lower(name),lower(?)) and (?::uuid is null or id=?)";
        var rows=db.query("select id,name,contact"+where+" order by lower(name),id limit ? offset ?",
            (r,i)->new Doctor(r.getObject(1,UUID.class),r.getString(2),json.readValue(r.getString(3),DoctorRequest.Details.class)),
            org,clean(name),id,id,size,(long)page*size);
        return new Page<>(rows,page,size,db.queryForObject("select count(*)"+where,Long.class,org,clean(name),id,id));
    }
}
