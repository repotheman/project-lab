package com.labbuddy.order.repository;

import com.labbuddy.order.dto.BookingModels.Receipt;
import com.labbuddy.order.dto.BookingModels.Confirmation;
import com.labbuddy.order.dto.BookingModels.Cancellation;
import com.labbuddy.order.dto.BookingModels.Item;
import com.labbuddy.order.dto.BookingModels.Order;
import com.labbuddy.order.dto.BookingModels.Evidence;
import com.labbuddy.order.dto.BookingModels.Readiness;
import com.labbuddy.order.dto.BookingModels.Request;
import com.labbuddy.order.dto.BookingModels.Requirement;
import com.labbuddy.reception.dto.response.ReceptionSelection.Component;
import com.labbuddy.shared.tenancy.TenantTransactions.Scope;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class SyntheticBookingRepository {
    private final JdbcTemplate db;

    public SyntheticBookingRepository(JdbcTemplate db) {
        this.db=db;
    }
    public Optional<String> samplePrefix(Scope scope) {
        return db.queryForList("""
            SELECT sample_prefix FROM synthetic_booking_sites WHERE organization_id=? AND branch_id=?
            """,String.class,scope.organization(),scope.branch()).stream().findFirst();
    }

    public List<Requirement> requirements(Scope scope, UUID test) {
        return db.query("""
            SELECT id,test_revision,specimen_revision,container_revision,grouping_ref,quantity,unit
            FROM synthetic_booking_requirements
            WHERE organization_id=? AND branch_id=? AND test_revision=? ORDER BY id
            """,(rs,index)->new Requirement(rs.getObject(1,UUID.class),rs.getObject(2,UUID.class),
                rs.getObject(3,UUID.class),rs.getObject(4,UUID.class),rs.getObject(5,UUID.class),
                rs.getBigDecimal(6).toPlainString(),rs.getString(7)),scope.organization(),scope.branch(),test);
    }

    public boolean hasComposition(Scope scope, List<UUID> selections) {
        return Boolean.TRUE.equals(db.queryForObject("""
            SELECT EXISTS (SELECT FROM reception_fixture_groups WHERE organization_id=? AND branch_id=?
                AND configuration_revision=ANY(?))
            """,Boolean.class,scope.organization(),scope.branch(),selections.toArray(UUID[]::new)));
    }

    public void createOrder(Scope scope, UUID order, UUID visit, Request request, String digest) {
        db.update("""
            INSERT INTO synthetic_booked_visits(organization_id,branch_id,id,patient_id,created_by)
            VALUES (?,?,?,?,?)
            """,scope.organization(),scope.branch(),visit,request.patient(),scope.actor());
        db.update("""
            INSERT INTO synthetic_booked_orders(organization_id,branch_id,id,visit_id,patient_id,doctor_id,urgent,
                quote_digest,created_by) VALUES (?,?,?,?,?,?,?,?,?)
            """,scope.organization(),scope.branch(),order,visit,request.patient(),request.doctor(),request.urgent(),
            digest,scope.actor());
    }

    public void item(Scope scope, UUID order, UUID invoice, Component component, UUID group) {
        db.update("""
            INSERT INTO synthetic_booked_items(organization_id,branch_id,order_id,test_revision,invoice_id,
                group_revision,service_name) VALUES (?,?,?,?,?,?,?)
            """,scope.organization(),scope.branch(),order,component.revision(),invoice,group,component.name());
    }

    public void specimen(Scope scope, UUID order, UUID specimen, String number, Requirement requirement) {
        db.update("""
            INSERT INTO synthetic_booked_specimens(organization_id,branch_id,order_id,id,sample_number,
                specimen_revision,container_revision,grouping_ref,created_by)
            VALUES (?,?,?,?,?,?,?,?,?)
            """,scope.organization(),scope.branch(),order,specimen,number,requirement.specimen(),
            requirement.container(),requirement.group(),scope.actor());
    }

    public void link(Scope scope, UUID order, UUID specimen, Requirement requirement) {
        db.update("""
            INSERT INTO synthetic_booked_specimen_links(organization_id,branch_id,order_id,specimen_id,
                test_revision,requirement_id) VALUES (?,?,?,?,?,?)
            """,scope.organization(),scope.branch(),order,specimen,requirement.test(),requirement.id());
    }

    public Optional<Receipt> receipt(Scope scope, UUID order) {
        return db.query("""
            SELECT o.visit_id,o.id,i.id FROM synthetic_booked_orders o
            JOIN synthetic_invoices i ON (i.organization_id,i.branch_id,i.order_id)=(o.organization_id,o.branch_id,o.id)
            WHERE o.organization_id=? AND o.branch_id=? AND o.id=?
            """,(rs,index)->new Receipt(rs.getObject(1,UUID.class),rs.getObject(2,UUID.class),rs.getObject(3,UUID.class)),
            scope.organization(),scope.branch(),order).stream().findFirst();
    }

    public void convert(Scope scope, UUID order, Confirmation input) {
        var request=input.booking();
        db.update("""
            INSERT INTO synthetic_booking_conversions(organization_id,branch_id,estimate_id,estimate_revision,
                order_id,patient_id,accepted_expiry,accepted_changed_terms,created_by)
            VALUES (?,?,?,?,?,?,?,?,?)
            """,scope.organization(),scope.branch(),request.estimate().id(),request.estimate().revision(),order,
            request.patient(),input.acceptedExpiry(),input.acceptedChangedTerms(),scope.actor());
    }

    public UUID estimateRoot(Scope scope, UUID estimate) {
        return db.queryForObject("SELECT synthetic_estimate_root(?,?,?)",UUID.class,
            scope.organization(),scope.branch(),estimate);
    }

    public void linkEstimate(Scope scope, UUID estimate, UUID source) {
        db.update("""
            INSERT INTO synthetic_estimate_successors
              (organization_id,branch_id,estimate_id,source_estimate,created_by)
              VALUES (?,?,?,?,?)
            """,scope.organization(),scope.branch(),estimate,source,scope.actor());
    }

    public List<Order> orders(Scope scope, UUID patient, Boolean urgent, int page) {
        return db.query("""
            SELECT o.id,o.visit_id,o.patient_id,o.doctor_id,o.urgent,o.created_at,
                c.order_id IS NOT NULL AND c.item_id IS NULL,c.item_id FROM synthetic_booked_orders o
            LEFT JOIN synthetic_booking_cancellations c ON (c.organization_id,c.branch_id,c.order_id)=
                (o.organization_id,o.branch_id,o.id)
            WHERE o.organization_id=? AND o.branch_id=? AND (?::uuid IS NULL OR o.patient_id=?)
              AND (?::boolean IS NULL OR o.urgent=?)
            ORDER BY o.created_at DESC,o.id LIMIT 25 OFFSET ?
            """,SyntheticBookingRepository::order,scope.organization(),scope.branch(),
            patient,patient,urgent,urgent,page*25);
    }

    public Optional<Order> order(Scope scope, UUID id) {
        return db.query("""
            SELECT o.id,o.visit_id,o.patient_id,o.doctor_id,o.urgent,o.created_at,
                c.order_id IS NOT NULL AND c.item_id IS NULL,c.item_id FROM synthetic_booked_orders o
            LEFT JOIN synthetic_booking_cancellations c ON (c.organization_id,c.branch_id,c.order_id)=
                (o.organization_id,o.branch_id,o.id)
            WHERE o.organization_id=? AND o.branch_id=? AND o.id=?
            """,SyntheticBookingRepository::order,scope.organization(),scope.branch(),id).stream().findFirst();
    }

    public List<Item> items(Scope scope, UUID order) {
        return db.query("""
            SELECT id,test_revision,group_revision,service_name FROM synthetic_booked_items
            WHERE organization_id=? AND branch_id=? AND order_id=? ORDER BY service_name,id
            """,(rs,index)->new Item(rs.getObject(1,UUID.class),rs.getObject(2,UUID.class),rs.getObject(3,UUID.class),
                rs.getString(4)),scope.organization(),scope.branch(),order);
    }

    public void lockOrder(Scope scope, UUID order) {
        db.queryForMap("SELECT pg_advisory_xact_lock(hashtextextended(?,660))",
            scope.organization()+"/"+scope.branch()+"/"+order);
    }

    public boolean anySpecimenWork(UUID order, UUID item) {
        return Boolean.TRUE.equals(db.queryForObject("SELECT booking_has_specimen_work(?,?)",
            Boolean.class,order,item));
    }

    public void cancellation(Scope scope, UUID order, Cancellation input) {
        db.update("""
            INSERT INTO synthetic_booking_cancellations
                (organization_id,branch_id,order_id,item_id,approval,reason,actor_id) VALUES (?,?,?,?,?,?,?)
            """,scope.organization(),scope.branch(),order,input.item(),input.approval(),input.reason().strip(),scope.actor());
    }

    public UUID issueCancellationApproval(UUID order, UUID item, long version, BigDecimal amount, String submitter) {
        return db.queryForObject("SELECT issue_synthetic_booking_approval(?,?,?,?,?)",
            UUID.class,order,item,version,amount,submitter);
    }

    public boolean hasBoundCancellationApproval(Scope scope, UUID approval, UUID order, UUID item) {
        return Boolean.TRUE.equals(db.queryForObject("""
            SELECT EXISTS (SELECT FROM synthetic_financial_approvals
            WHERE (organization_id,branch_id,id,booking_order)=(?,?,?,?)
              AND booking_item IS NOT DISTINCT FROM ?::uuid)
            """,Boolean.class,scope.organization(),scope.branch(),approval,order,item));
    }

    public Optional<UUID> pendingCancellationApproval(Scope scope, UUID order, UUID item, UUID submitter, long version) {
        return db.queryForList("""
            SELECT id FROM synthetic_financial_approvals
            WHERE (organization_id,branch_id,booking_order)=(?,?,?) AND booking_item IS NOT DISTINCT FROM ?::uuid
              AND submitter_membership=? AND invoice_version=? AND expires_at>statement_timestamp()
            ORDER BY expires_at DESC,id LIMIT 1
            """,UUID.class,scope.organization(),scope.branch(),order,item,submitter,version).stream().findFirst();
    }

    public Optional<Readiness> readiness(UUID order, UUID item) {
        var rows=db.query("SELECT * FROM synthetic_order_item_readiness(?,?)",
            (rs,index)->new Readiness(rs.getObject(1,UUID.class),rs.getObject(2,UUID.class),order,item,
                rs.getObject(3,UUID.class),List.of((UUID[])rs.getArray(4).getArray()),List.of((UUID[])rs.getArray(5).getArray()),
                List.of(new Evidence(rs.getObject(6,UUID.class),rs.getObject(7,UUID.class),rs.getString(8),rs.getBoolean(9))),
                !rs.getBoolean(9)),order,item);
        if (rows.isEmpty()) return Optional.empty();
        var head=rows.getFirst();
        return Optional.of(new Readiness(head.patient(),head.visit(),head.order(),head.item(),head.configuration(),
            head.parameterRevisions(),head.referenceRevisions(),rows.stream().flatMap(row->row.specimens().stream()).toList(),
            rows.stream().allMatch(Readiness::ready)));
    }

    private static Order order(ResultSet rs, int index) throws SQLException {
        return new Order(rs.getObject(1,UUID.class),rs.getObject(2,UUID.class),rs.getObject(3,UUID.class),
            rs.getObject(4,UUID.class),rs.getBoolean(5),rs.getTimestamp(6).toInstant(),rs.getBoolean(7),
            rs.getObject(8,UUID.class));
    }
}
