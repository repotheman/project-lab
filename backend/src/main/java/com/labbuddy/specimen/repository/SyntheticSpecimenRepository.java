package com.labbuddy.specimen.repository;

import com.labbuddy.shared.tenancy.TenantTransactions.Scope;
import com.labbuddy.specimen.dto.SyntheticSpecimenModels.Event;
import com.labbuddy.specimen.dto.SyntheticSpecimenModels.LabelEvent;
import com.labbuddy.specimen.dto.SyntheticSpecimenModels.RejectionReason;
import com.labbuddy.specimen.dto.SyntheticSpecimenModels.Specimen;
import com.labbuddy.specimen.dto.SyntheticSpecimenModels.State;
import com.labbuddy.specimen.dto.SyntheticSpecimenModels.Booking;
import com.labbuddy.specimen.dto.SyntheticSpecimenModels.Sample;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class SyntheticSpecimenRepository {
    private final JdbcTemplate db;

    public SyntheticSpecimenRepository(JdbcTemplate db) {
        this.db=db;
    }
    private static final String SPECIMEN = """
        SELECT s.id,s.sample_number,s.order_id,o.visit_id,o.patient_id,o.urgent,
            s.specimen_revision,s.container_revision,e.state,e.version,s.created_at,
            s.replaces_id,s.replacement_reason,next.id,synthetic_specimen_cancelled(s.organization_id,s.branch_id,s.id)
        FROM synthetic_booked_specimens s
        JOIN synthetic_booked_orders o ON (o.organization_id,o.branch_id,o.id)=(s.organization_id,s.branch_id,s.order_id)
        JOIN LATERAL (
            SELECT state,version FROM synthetic_specimen_events h
            WHERE (h.organization_id,h.branch_id,h.specimen_id)=(s.organization_id,s.branch_id,s.id)
            ORDER BY version DESC LIMIT 1
        ) e ON true
        LEFT JOIN synthetic_booked_specimens next ON (next.organization_id,next.branch_id,next.replaces_id)=
            (s.organization_id,s.branch_id,s.id)
        WHERE s.organization_id=? AND s.branch_id=?
        """;

    // Filter whole bookings before pagination. Walk the original pinned test links through recollections.
    public List<Booking> bookings(Scope scope, UUID order, UUID patient, String query, Boolean urgent,
                                  State state, int page, boolean showLabels) {
        var rows=db.query("""
            WITH RECURSIVE lineage AS (
                SELECT s.organization_id,s.branch_id,s.order_id,s.id AS root,s.id
                FROM synthetic_booked_specimens s
                JOIN synthetic_booked_orders o ON (o.organization_id,o.branch_id,o.id)=(s.organization_id,s.branch_id,s.order_id)
                JOIN patients p ON (p.organization_id,p.id)=(o.organization_id,o.patient_id)
                WHERE s.organization_id=? AND s.branch_id=? AND s.replaces_id IS NULL
                  AND (?::uuid IS NULL OR s.order_id=?) AND (?::uuid IS NULL OR p.id=?)
                  AND (?::boolean IS NULL OR o.urgent=?)
                  AND (starts_with(lower(p.full_name),lower(?)) OR lower(p.patient_no)=lower(?))
                UNION ALL
                SELECT s.organization_id,s.branch_id,s.order_id,l.root,s.id
                FROM lineage l JOIN synthetic_booked_specimens s
                  ON (s.organization_id,s.branch_id,s.order_id,s.replaces_id)=(l.organization_id,l.branch_id,l.order_id,l.id)
            ), active AS (
                SELECT l.*,e.state,e.version
                FROM lineage l
                JOIN LATERAL (
                    SELECT state,version FROM synthetic_specimen_events h
                    WHERE (h.organization_id,h.branch_id,h.specimen_id)=(l.organization_id,l.branch_id,l.id)
                    ORDER BY version DESC LIMIT 1
                ) e ON true
                WHERE NOT EXISTS (SELECT FROM synthetic_booked_specimens n
                    WHERE (n.organization_id,n.branch_id,n.replaces_id)=(l.organization_id,l.branch_id,l.id))
                  AND NOT synthetic_specimen_cancelled(l.organization_id,l.branch_id,l.id)
            ), selected AS (
                SELECT o.* FROM synthetic_booked_orders o
                WHERE EXISTS (SELECT FROM active a
                    WHERE (a.organization_id,a.branch_id,a.order_id)=(o.organization_id,o.branch_id,o.id)
                      AND (?::text IS NULL OR a.state=?))
                ORDER BY o.urgent DESC,o.created_at DESC,o.id LIMIT 25 OFFSET ?
            )
            SELECT o.id,o.patient_id,p.patient_no,p.full_name,o.created_at,o.urgent,a.id,s.sample_number,
                   a.state,a.version,d.definition->>'material',
                   ARRAY(SELECT b.service_name FROM synthetic_booked_specimen_links l
                       JOIN synthetic_booked_items b USING (organization_id,branch_id,order_id,test_revision)
                       WHERE (l.organization_id,l.branch_id,l.order_id,l.specimen_id)=
                             (a.organization_id,a.branch_id,a.order_id,a.root)
                         AND NOT EXISTS (SELECT FROM synthetic_booking_cancellations c
                            WHERE (c.organization_id,c.branch_id,c.order_id)=(b.organization_id,b.branch_id,b.order_id)
                              AND (c.item_id IS NULL OR c.item_id=b.id))
                       ORDER BY b.service_name,b.id),
                   CASE WHEN ? THEN EXISTS(SELECT FROM synthetic_specimen_labels x
                       WHERE (x.organization_id,x.branch_id,x.specimen_id)=(a.organization_id,a.branch_id,a.id)) END,
                   t.collected,t.received,t.processed,container.definition->>'name'
            FROM selected o JOIN active a ON (a.organization_id,a.branch_id,a.order_id)=(o.organization_id,o.branch_id,o.id)
            JOIN patients p ON (p.organization_id,p.id)=(o.organization_id,o.patient_id)
            JOIN synthetic_booked_specimens s ON (s.organization_id,s.branch_id,s.id)=(a.organization_id,a.branch_id,a.id)
            LEFT JOIN container_draft_revisions container ON (container.organization_id,container.id)=(s.organization_id,s.container_revision)
            LEFT JOIN specimen_draft_revisions d ON (d.organization_id,d.id)=(s.organization_id,s.specimen_revision)
            CROSS JOIN LATERAL (
                SELECT max(recorded_at) FILTER (WHERE state='COLLECTED') collected,
                       max(recorded_at) FILTER (WHERE state='RECEIVED') received,
                       max(recorded_at) FILTER (WHERE state='PROCESSED') processed
                FROM synthetic_specimen_events h
                WHERE (h.organization_id,h.branch_id,h.specimen_id)=(a.organization_id,a.branch_id,a.id)
            ) t
            ORDER BY o.urgent DESC,o.created_at DESC,o.id,s.created_at,a.id
            """,(rs,i)->new Booking(rs.getObject(1,UUID.class),rs.getObject(2,UUID.class),rs.getString(3),
                rs.getString(4),rs.getTimestamp(5).toInstant(),rs.getBoolean(6),0,1,
                List.of(new Sample(rs.getObject(7,UUID.class),rs.getString(8),State.valueOf(rs.getString(9)),
                    rs.getInt(10),rs.getString(11),rs.getString(17),List.of((String[])rs.getArray(12).getArray()),
                    rs.getObject(13,Boolean.class),instant(rs,14),instant(rs,15),instant(rs,16)))),
            scope.organization(),scope.branch(),order,order,patient,patient,urgent,urgent,query,query,
            state==null?null:state.name(),state==null?null:state.name(),page*25,showLabels);
        var groups=new java.util.LinkedHashMap<UUID,List<Booking>>();
        for (Booking row:rows) groups.computeIfAbsent(row.order(),id->new java.util.ArrayList<>()).add(row);
        return groups.values().stream().map(group->{
            var head=group.getFirst();
            var samples=group.stream().map(row->row.specimens().getFirst()).toList();
            int collected=(int)samples.stream().filter(s->s.collectedAt()!=null && s.state()!=State.REJECTED).count();
            return new Booking(head.order(),head.patient(),head.patientNumber(),head.patientName(),head.bookedAt(),
                head.urgent(),collected,samples.size(),samples);
        }).toList();
    }

    private static Instant instant(ResultSet rs,int column) throws SQLException {
        var value=rs.getTimestamp(column);
        return value==null?null:value.toInstant();
    }


    public Optional<Specimen> find(Scope scope, UUID id) {
        return db.query(SPECIMEN+" AND s.id=?",SyntheticSpecimenRepository::specimen,
            scope.organization(),scope.branch(),id).stream().findFirst();
    }

    public List<Specimen> list(Scope scope, State state, String sample, UUID order, UUID patient, Boolean urgent,
                               Instant from, Instant before, int page) {
        Timestamp start=from==null ? null : Timestamp.from(from);
        Timestamp end=before==null ? null : Timestamp.from(before);
        return db.query(SPECIMEN+"""
            AND (?::text IS NULL OR e.state=?) AND (?::text IS NULL OR s.sample_number=?)
            AND (?::uuid IS NULL OR s.order_id=?) AND (?::uuid IS NULL OR o.patient_id=?)
            AND (?::boolean IS NULL OR o.urgent=?)
            AND (?::timestamptz IS NULL OR s.created_at>=?) AND (?::timestamptz IS NULL OR s.created_at<?)
            ORDER BY o.urgent DESC,s.created_at DESC,s.id LIMIT 25 OFFSET ?
            """,SyntheticSpecimenRepository::specimen,scope.organization(),scope.branch(),
            state==null ? null : state.name(),state==null ? null : state.name(),sample,sample,order,order,
            patient,patient,urgent,urgent,start,start,end,end,page*25);
    }

    public void lock(Scope scope, UUID id) {
        db.queryForMap("SELECT pg_advisory_xact_lock(hashtextextended(?,654))",
            scope.organization()+"/"+scope.branch()+"/"+id);
    }

    public void lockOrder(Scope scope, UUID order) {
        db.queryForMap("SELECT pg_advisory_xact_lock(hashtextextended(?,660))",
            scope.organization()+"/"+scope.branch()+"/"+order);
    }

    public void append(Scope scope, Specimen specimen, State state, String reason, String rejectionCode) {
        db.update("""
            INSERT INTO synthetic_specimen_events
                (organization_id,branch_id,order_id,specimen_id,version,state,reason,actor_id,rejection_code)
            VALUES (?,?,?,?,?,?,?,?,?)
            """,scope.organization(),scope.branch(),specimen.order(),specimen.id(),specimen.version()+1,
            state.name(),reason,scope.actor(),rejectionCode);
    }

    public List<Event> events(Scope scope, UUID specimen, Integer version, int page) {
        return db.query("""
            SELECT specimen_id,version,state,actor_id,recorded_at,reason,rejection_code FROM synthetic_specimen_events
            WHERE organization_id=? AND branch_id=? AND specimen_id=? AND (?::integer IS NULL OR version=?)
            ORDER BY version DESC LIMIT 25 OFFSET ?
            """,(rs,index)->new Event(rs.getObject(1,UUID.class),rs.getInt(2),State.valueOf(rs.getString(3)),
                rs.getObject(4,UUID.class),rs.getTimestamp(5).toInstant(),rs.getString(6),rs.getString(7)),
            scope.organization(),scope.branch(),specimen,version,version,page*25);
    }

    public UUID replace(UUID specimen, int version, String reason) {
        return db.queryForObject("SELECT replace_synthetic_specimen(?,?,?,?)",
            UUID.class,specimen,version,UUID.randomUUID(),reason);
    }

    public List<RejectionReason> reasons(Scope scope) {
        return db.query("""
            SELECT code,description FROM synthetic_specimen_rejection_reasons
            WHERE organization_id=? AND branch_id=? ORDER BY code
            """,(rs,index)->new RejectionReason(rs.getString(1),rs.getString(2)),scope.organization(),scope.branch());
    }

    public record Template(int revision, int width, int height, String brand) {}

    public Optional<Template> template(Scope scope) {
        return db.query("""
            SELECT revision,width_points,height_points,brand FROM synthetic_specimen_label_templates
            WHERE organization_id=? AND branch_id=? ORDER BY revision DESC LIMIT 1
            """,(rs,index)->new Template(rs.getInt(1),rs.getInt(2),rs.getInt(3),rs.getString(4)),
            scope.organization(),scope.branch()).stream().findFirst();
    }

    public Optional<byte[]> label(Scope scope, UUID specimen) {
        return db.query("""
            SELECT body FROM synthetic_specimen_labels WHERE organization_id=? AND branch_id=? AND specimen_id=?
            """,(rs,index)->rs.getBytes(1),scope.organization(),scope.branch(),specimen).stream().findFirst();
    }

    public void archiveLabel(Scope scope, UUID specimen, Template template, byte[] body) {
        db.update("""
            INSERT INTO synthetic_specimen_labels(organization_id,branch_id,specimen_id,template_revision,body)
            VALUES (?,?,?,?,?)
            """,scope.organization(),scope.branch(),specimen,template.revision(),body);
    }

    public UUID labelEvent(Scope scope, UUID specimen, boolean reprint, String reason) {
        UUID event=UUID.randomUUID();
        db.update("""
            INSERT INTO synthetic_specimen_label_events(organization_id,branch_id,id,specimen_id,kind,reason,actor_id)
            VALUES (?,?,?,?,?,?,?)
            """,scope.organization(),scope.branch(),event,specimen,reprint ? "REPRINTED" : "ISSUED",reason,scope.actor());
        return event;
    }

    public List<LabelEvent> labelHistory(Scope scope, UUID specimen, int page) {
        return db.query("""
            SELECT id,kind,reason,actor_id,recorded_at FROM synthetic_specimen_label_events
            WHERE organization_id=? AND branch_id=? AND specimen_id=?
            ORDER BY recorded_at DESC,id LIMIT 25 OFFSET ?
            """,(rs,index)->new LabelEvent(rs.getObject(1,UUID.class),rs.getString(2),rs.getString(3),
                rs.getObject(4,UUID.class),rs.getTimestamp(5).toInstant()),
            scope.organization(),scope.branch(),specimen,page*25);
    }

    private static Specimen specimen(ResultSet rs, int index) throws SQLException {
        return new Specimen(rs.getObject(1,UUID.class),rs.getString(2),rs.getObject(3,UUID.class),
            rs.getObject(4,UUID.class),rs.getObject(5,UUID.class),rs.getBoolean(6),rs.getObject(7,UUID.class),
            rs.getObject(8,UUID.class),State.valueOf(rs.getString(9)),rs.getInt(10),rs.getTimestamp(11).toInstant(),
            rs.getObject(12,UUID.class),rs.getString(13),rs.getObject(14,UUID.class),rs.getBoolean(15));
    }
}
