package com.labbuddy.billing.repository;

import com.labbuddy.billing.dto.FinancialModels.Document;
import com.labbuddy.billing.dto.FinancialModels.Event;
import com.labbuddy.billing.dto.FinancialModels.Line;
import com.labbuddy.billing.dto.FinancialModels.SyntheticOrder;
import com.labbuddy.shared.tenancy.TenantTransactions.Scope;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Repository
public class FinancialRepository {
    public boolean belongsToBooking(UUID invoice) {
        return Boolean.TRUE.equals(db.queryForObject("SELECT synthetic_booking_owns_invoice(?)",Boolean.class,invoice));
    }

    public boolean convertedEstimate(Scope scope, UUID estimate) {
        return Boolean.TRUE.equals(db.queryForObject("""
            SELECT EXISTS (SELECT FROM synthetic_booking_conversions
                WHERE organization_id=? AND branch_id=? AND coalesce(lineage_root,estimate_id)=
                    synthetic_estimate_root(?,?,?))
            """,Boolean.class,scope.organization(),scope.branch(),scope.organization(),scope.branch(),estimate));
    }
    private final JdbcTemplate db;
    private final JsonMapper json;

    public FinancialRepository(JdbcTemplate db, JsonMapper json) {
        this.db=db;
        this.json=json;
    }
    public record Policy(UUID id, String currency, int scale, RoundingMode rounding, BigDecimal tax,
                         boolean inclusive, int validity, List<String> methods, String prefix,
                         int width, boolean yearly, String terms, String laboratory, String branch, String zone) {}
    public record Issued(UUID id, long revision, Instant expiresAt) {}
    public record Totals(BigDecimal adjusted, BigDecimal paid, BigDecimal refunded, boolean cancelled) {}
    public record PeriodAmount(String currency, String kind, String method, BigDecimal amount,
                               BigDecimal discount, long count, boolean opening) {}

    public Optional<Policy> policy(Scope scope, UUID id) {
        return db.query("""
            SELECT p.*,o.name laboratory,b.name branch,coalesce(b.timezone,c.timezone,'UTC') zone
            FROM synthetic_billing_policies p JOIN branches b
                ON (p.organization_id,p.branch_id)=(b.organization_id,b.id)
            JOIN organizations o ON o.id=p.organization_id
            LEFT JOIN organization_config c ON c.organization_id=o.id
            WHERE p.organization_id=? AND p.branch_id=? AND (?::uuid IS NULL OR p.id=?)
            ORDER BY p.revision DESC LIMIT 1
            """,(rs,n)->new Policy(uuid(rs,"id"),rs.getString("currency"),rs.getInt("scale"),
                RoundingMode.valueOf(rs.getString("rounding")),rs.getBigDecimal("tax_rate"),
                "INCLUSIVE".equals(rs.getString("tax_mode")),rs.getInt("estimate_validity_minutes"),
                List.of((String[])rs.getArray("payment_methods").getArray()),rs.getString("prefix"),
                rs.getInt("number_width"),rs.getBoolean("yearly_series"),rs.getString("terms"),
                rs.getString("laboratory"),rs.getString("branch"),rs.getString("zone")),
            scope.organization(),scope.branch(),id,id).stream().findFirst();
    }

    public void lock(Scope scope, UUID id) {
        db.queryForObject("SELECT pg_advisory_xact_lock(hashtextextended(?,0))",Object.class,
            "synthetic-finance:"+scope.organization()+":"+scope.branch()+":"+id);
    }

    public long nextNumber(Scope scope, String kind, String period) {
        return db.queryForObject("""
            INSERT INTO synthetic_financial_counters(organization_id,branch_id,kind,period,last_number)
            VALUES (?,?,?,?,1)
            ON CONFLICT (organization_id,branch_id,kind,period) DO UPDATE
            SET last_number=synthetic_financial_counters.last_number+1 RETURNING last_number
            """,Long.class,scope.organization(),scope.branch(),kind,period);
    }

    public void document(Scope scope, Document doc) {
        db.update("""
            INSERT INTO synthetic_financial_documents(organization_id,branch_id,id,kind,number,currency,amount,
              posted_at,business_date,zone,actor_id,policy_id,snapshot)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?::jsonb)
            """,scope.organization(),scope.branch(),doc.id(),doc.kind(),doc.number(),doc.currency(),doc.amount(),
            doc.postedAt().atOffset(ZoneOffset.UTC),doc.businessDate(),doc.zone(),scope.actor(),doc.policy(),
            json.writeValueAsString(doc.snapshot()));
    }

    public void lines(Scope scope, Document doc, List<Line> lines) {
        db.batchUpdate("""
            INSERT INTO synthetic_financial_lines(organization_id,branch_id,document_id,kind,currency,position,
               price_revision,test_revision,group_revision,gross,discount,tax,total)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
            """,java.util.stream.IntStream.range(0,lines.size()).mapToObj(index->{
                var line=lines.get(index);
                boolean test=line.kind().equals("TEST");
                return new Object[]{scope.organization(),scope.branch(),doc.id(),doc.kind(),doc.currency(),index+1,
                    line.priceRevision(),test ? line.configuration() : null,test ? null : line.configuration(),
                    new BigDecimal(line.gross()),new BigDecimal(line.discount()),new BigDecimal(line.tax()),
                    new BigDecimal(line.total())};
            }).toList());
        db.batchUpdate("""
            INSERT INTO synthetic_financial_line_services(organization_id,branch_id,document_id,line_position,test_revision)
            VALUES (?,?,?,?,?)
            """,java.util.stream.IntStream.range(0,lines.size()).boxed().flatMap(index->lines.get(index).components().stream()
                .map(component->new Object[]{scope.organization(),scope.branch(),doc.id(),index+1,component})).toList());
    }

    public Optional<Document> document(Scope scope, UUID id) {
        return db.query("""
            SELECT * FROM synthetic_financial_documents WHERE organization_id=? AND branch_id=? AND id=?
            """,this::document,scope.organization(),scope.branch(),id).stream().findFirst();
    }

    public Optional<byte[]> file(Scope scope, UUID id) {
        return db.query("""
            SELECT body FROM synthetic_financial_files WHERE organization_id=? AND branch_id=? AND document_id=?
            """,(rs,n)->rs.getBytes("body"),scope.organization(),scope.branch(),id).stream().findFirst();
    }

    public void archive(Scope scope, UUID id, byte[] bytes) {
        db.update("""
            INSERT INTO synthetic_financial_files(organization_id,branch_id,document_id,body) VALUES (?,?,?,?)
            ON CONFLICT DO NOTHING
            """,scope.organization(),scope.branch(),id,bytes);
    }

    public void issueEstimate(Scope scope, UUID id, String currency, UUID estimate, long revision, Instant expires) {
        db.update("""
            INSERT INTO synthetic_issued_estimates(organization_id,branch_id,document_id,currency,estimate_id,
              draft_revision,expires_at) VALUES (?,?,?,?,?,?,?)
            """,scope.organization(),scope.branch(),id,currency,estimate,revision,expires.atOffset(ZoneOffset.UTC));
    }

    public Optional<Issued> issuedEstimate(Scope scope, UUID estimate) {
        return db.query("""
            SELECT document_id,draft_revision,expires_at FROM synthetic_issued_estimates
            WHERE organization_id=? AND branch_id=? AND estimate_id=?
            """,(rs,n)->new Issued(uuid(rs,"document_id"),rs.getLong("draft_revision"),instant(rs,"expires_at")),
            scope.organization(),scope.branch(),estimate).stream().findFirst();
    }

    public Optional<String> order(Scope scope, UUID id) {
        return db.queryForList("""
            SELECT billing_label FROM synthetic_invoice_orders WHERE organization_id=? AND branch_id=? AND id=?
            """,String.class,scope.organization(),scope.branch(),id).stream().findFirst();
    }

    public List<SyntheticOrder> availableOrders(Scope scope) {
        return db.query("""
            SELECT o.id,o.billing_label FROM synthetic_invoice_orders o
            WHERE o.organization_id=? AND o.branch_id=? AND NOT EXISTS (
                SELECT FROM synthetic_invoices i
                WHERE (i.organization_id,i.branch_id,i.order_id)=(o.organization_id,o.branch_id,o.id)
            ) ORDER BY o.billing_label,o.id LIMIT 50
            """,(rs,index)->new SyntheticOrder(uuid(rs,"id"),rs.getString("billing_label")),scope.organization(),scope.branch());
    }

    public boolean invoiced(Scope scope, UUID order) {
        return Boolean.TRUE.equals(db.queryForObject("""
            SELECT EXISTS (SELECT FROM synthetic_invoices WHERE organization_id=? AND branch_id=? AND order_id=?)
            """,Boolean.class,scope.organization(),scope.branch(),order));
    }

    public void invoice(Scope scope, UUID id, String currency, UUID order) {
        db.update("""
            INSERT INTO synthetic_invoices(organization_id,branch_id,id,currency,order_id) VALUES (?,?,?,?,?)
            """,scope.organization(),scope.branch(),id,currency,order);
    }

    public Optional<Long> version(Scope scope, UUID invoice) {
        return db.queryForList("""
            SELECT version FROM synthetic_invoices WHERE organization_id=? AND branch_id=? AND id=?
            """,Long.class,scope.organization(),scope.branch(),invoice).stream().findFirst();
    }

    public boolean advance(Scope scope, UUID invoice, long expected) {
        return db.update("""
            UPDATE synthetic_invoices SET version=version+1 WHERE organization_id=? AND branch_id=? AND id=? AND version=?
            """,scope.organization(),scope.branch(),invoice,expected)==1;
    }

    public List<Document> invoices(Scope scope, String number, int page) {
        return db.query("""
            SELECT d.* FROM synthetic_financial_documents d
            WHERE d.organization_id=? AND d.branch_id=? AND d.kind='INVOICE' AND (?='' OR d.number=?)
            ORDER BY d.posted_at DESC,d.id LIMIT 25 OFFSET ?
            """,this::document,scope.organization(),scope.branch(),number,number,page*25);
    }

    public Totals totals(Scope scope, UUID invoice) {
        return db.queryForObject("""
            SELECT coalesce(sum(amount) FILTER (WHERE kind IN ('ADJUSTMENT','CANCELLATION')),0) adjusted,
                   coalesce(sum(amount) FILTER (WHERE kind='RECEIPT'),0) paid,
                   coalesce(sum(amount) FILTER (WHERE kind='REFUND'),0) refunded,
                   coalesce(bool_or(kind='CANCELLATION'),false) cancelled
            FROM synthetic_invoice_events WHERE organization_id=? AND branch_id=? AND invoice_id=?
            """,(rs,n)->new Totals(rs.getBigDecimal("adjusted"),rs.getBigDecimal("paid"),
                rs.getBigDecimal("refunded"),rs.getBoolean("cancelled")),scope.organization(),scope.branch(),invoice);
    }

    public void post(Scope scope, UUID invoice, UUID command, String currency, Event event, UUID tender) {
        db.update("""
            INSERT INTO synthetic_invoice_events(organization_id,branch_id,invoice_id,document_id,command_id,
               currency,kind,amount,tender_id,method,reference,payment_id,line_position,reason,approval)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
            """,scope.organization(),scope.branch(),invoice,event.id(),command,currency,event.kind(),event.amount(),
            tender,event.method(),event.reference(),event.payment(),event.line(),event.reason(),event.approval());
    }

    public List<Event> events(Scope scope, UUID invoice, int page) {
        return db.query("""
            SELECT e.* FROM synthetic_invoice_events e JOIN synthetic_financial_documents d
            ON (d.organization_id,d.branch_id,d.id)=(e.organization_id,e.branch_id,e.document_id)
            WHERE e.organization_id=? AND e.branch_id=? AND e.invoice_id=?
            ORDER BY d.posted_at DESC,e.document_id LIMIT 50 OFFSET ?
            """,FinancialRepository::event,scope.organization(),scope.branch(),invoice,page*50);
    }

    public List<Event> command(Scope scope, UUID id) {
        return db.query("""
            SELECT * FROM synthetic_invoice_events WHERE organization_id=? AND branch_id=? AND command_id=?
            ORDER BY document_id
            """,FinancialRepository::event,scope.organization(),scope.branch(),id);
    }

    public Optional<Event> payment(Scope scope, UUID invoice, UUID payment) {
        return db.query("""
            SELECT * FROM synthetic_invoice_events
            WHERE organization_id=? AND branch_id=? AND invoice_id=? AND document_id=? AND kind='RECEIPT'
            """,FinancialRepository::event,scope.organization(),scope.branch(),invoice,payment).stream().findFirst();
    }

    public BigDecimal refunded(Scope scope, UUID invoice, UUID payment) {
        return db.queryForObject("""
            SELECT coalesce(sum(amount),0) FROM synthetic_invoice_events
            WHERE organization_id=? AND branch_id=? AND invoice_id=? AND payment_id=? AND kind='REFUND'
            """,BigDecimal.class,scope.organization(),scope.branch(),invoice,payment);
    }

    public BigDecimal lineAdjustments(Scope scope, UUID invoice, int line) {
        return db.queryForObject("""
            SELECT coalesce(sum(amount),0) FROM synthetic_invoice_events
            WHERE organization_id=? AND branch_id=? AND invoice_id=? AND line_position=? AND kind='ADJUSTMENT'
            """,BigDecimal.class,scope.organization(),scope.branch(),invoice,line);
    }

    public boolean approved(Scope scope, UUID approval, UUID invoice, String kind, long version,
                            BigDecimal amount, UUID payment, Integer line) {
        return Boolean.TRUE.equals(db.queryForObject("""
            SELECT EXISTS (SELECT FROM synthetic_financial_approvals a
            WHERE (organization_id,branch_id,id)=(?,?,?) AND invoice_id=? AND kind=?
              AND invoice_version=? AND amount=? AND expires_at>statement_timestamp()
              AND payment_id IS NOT DISTINCT FROM ?::uuid AND line_position IS NOT DISTINCT FROM ?::integer)
            """,Boolean.class,scope.organization(),scope.branch(),approval,invoice,kind,version,amount,payment,line));
    }

    public List<PeriodAmount> period(Scope scope, LocalDate from, LocalDate through, UUID employee,
                                     String method, String currency) {
        return db.query("""
            SELECT d.currency,d.kind,e.method,d.business_date<? opening,sum(d.amount) amount,
                   sum(coalesce((d.snapshot->>'discountTotal')::numeric,0)) discount,count(*) count
            FROM synthetic_financial_documents d
            LEFT JOIN synthetic_invoice_events e
                ON (d.organization_id,d.branch_id,d.id)=(e.organization_id,e.branch_id,e.document_id)
            WHERE d.organization_id=? AND d.branch_id=? AND d.business_date<=? AND d.kind<>'ESTIMATE'
                  AND (?::uuid IS NULL OR d.actor_id=?) AND (?='' OR e.method=?) AND (?='' OR d.currency=?)
            GROUP BY d.currency,d.kind,e.method,opening ORDER BY d.currency,d.kind,e.method,opening
            """,(rs,n)->new PeriodAmount(rs.getString("currency"),rs.getString("kind"),rs.getString("method"),
                rs.getBigDecimal("amount"),rs.getBigDecimal("discount"),rs.getLong("count"),rs.getBoolean("opening")),
            from,scope.organization(),scope.branch(),through,employee,employee,method,method,currency,currency);
    }

    private Document document(ResultSet rs, int row) throws SQLException {
        JsonNode snapshot=json.readTree(rs.getString("snapshot"));
        return new Document(uuid(rs,"id"),rs.getString("kind"),rs.getString("number"),rs.getString("currency"),
            rs.getBigDecimal("amount"),instant(rs,"posted_at"),rs.getObject("business_date",LocalDate.class),
            rs.getString("zone"),uuid(rs,"actor_id"),uuid(rs,"policy_id"),snapshot);
    }

    private static Event event(ResultSet rs, int row) throws SQLException {
        return new Event(uuid(rs,"document_id"),rs.getString("kind"),rs.getBigDecimal("amount"),uuid(rs,"payment_id"),
            rs.getString("method"),rs.getString("reference"),rs.getObject("line_position",Integer.class),
            rs.getString("reason"),uuid(rs,"approval"));
    }

    private static UUID uuid(ResultSet rs, String column) throws SQLException {
        return rs.getObject(column,UUID.class);
    }

    private static Instant instant(ResultSet rs, String column) throws SQLException {
        return rs.getObject(column,OffsetDateTime.class).toInstant();
    }
}
