package com.labbuddy.order.repository;

import com.labbuddy.order.dto.request.BookingPreviewRequest;
import com.labbuddy.order.dto.response.BookingPreviewResponse.Item;
import com.labbuddy.order.domain.OrderItemStatus;
import com.labbuddy.shared.tenancy.TenantTransactions.Scope;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

@Repository
public class BookingPreviewRepository {
    private final JdbcTemplate db;

    public BookingPreviewRepository(JdbcTemplate db) {
        this.db=db;
    }

    public UUID visit(Scope scope, UUID patient) {
        return db.queryForObject("""
            INSERT INTO patient_visits(organization_id,branch_id,patient_id,created_by)
            VALUES (?,?,?,?) RETURNING id
            """,UUID.class,scope.organization(),scope.branch(),patient,scope.actor());
    }

    public UUID order(Scope scope, UUID visit, BookingPreviewRequest request) {
        return db.queryForObject("""
            INSERT INTO laboratory_orders(organization_id,branch_id,visit_id,patient_id,doctor_id,urgent,created_by)
            VALUES (?,?,?,?,?,?,?) RETURNING id
            """,UUID.class,scope.organization(),scope.branch(),visit,request.patientId(),
            request.doctorId(),request.urgent(),scope.actor());
    }

    public java.util.Optional<Item> item(Scope scope, UUID order, int position, UUID revision, UUID composition, UUID price) {
        return db.query("""
            WITH fixture AS (
                SELECT organization_id,branch_id,configuration_revision,code,name FROM reception_fixture_tests
                WHERE organization_id=? AND branch_id=? AND configuration_revision=?
            ), inserted AS (
                INSERT INTO laboratory_order_items(organization_id,branch_id,order_id,position,configuration_revision,
                    composition_revision,fixture_price_id)
                SELECT organization_id,branch_id,?,?,configuration_revision,?,? FROM fixture
                RETURNING id,configuration_revision
            ), status AS (
                INSERT INTO laboratory_order_item_status(organization_id,branch_id,item_id,revision,created_by,reason)
                SELECT ?,?,id,1,?,'Synthetic booking preview' FROM inserted RETURNING state
            )
            SELECT inserted.id,configuration_revision,code,name,state
            FROM inserted JOIN fixture USING (configuration_revision) CROSS JOIN status
            """,(row,index)->new Item(row.getObject(1,UUID.class),row.getObject(2,UUID.class),
                row.getString(3),row.getString(4),row.getString(5)),
            scope.organization(),scope.branch(),revision,order,position,composition,price,
            scope.organization(),scope.branch(),scope.actor()).stream().findFirst();
    }

    /** Internal status append under the caller's rollback-only transaction. */
    public void advance(Scope scope, UUID order, UUID item, int expected, OrderItemStatus next, String reason) {
        if (reason==null || reason.isBlank() || reason.length()>500)
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY);
        db.queryForMap("select pg_advisory_xact_lock(hashtextextended(?,644))",
            scope.organization()+"/"+scope.branch()+"/"+item);
        var head=db.query("""
            SELECT s.revision,s.state FROM laboratory_order_item_status s
            JOIN laboratory_order_items i ON (i.organization_id,i.branch_id,i.id)=(s.organization_id,s.branch_id,s.item_id)
            WHERE i.organization_id=? AND i.branch_id=? AND i.order_id=? AND i.id=?
            ORDER BY s.revision DESC LIMIT 1
            """,(row,index)->new StatusHead(row.getInt(1),OrderItemStatus.valueOf(row.getString(2))),
            scope.organization(),scope.branch(),order,item).stream().findFirst()
            .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND));
        if (head.revision()!=expected) throw new ResponseStatusException(HttpStatus.CONFLICT);
        try {
            head.state().advanceTo(next);
        } catch (IllegalArgumentException invalid) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY);
        }
        db.update("""
            INSERT INTO laboratory_order_item_status(organization_id,branch_id,item_id,revision,created_by,reason)
            VALUES (?,?,?,?,?,?)
            """,scope.organization(),scope.branch(),item,expected+1,scope.actor(),reason.strip());
    }

    private record StatusHead(int revision, OrderItemStatus state) {}
}
