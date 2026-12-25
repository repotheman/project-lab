package com.labbuddy.reception.repository;

import com.labbuddy.reception.dto.response.EstimateResponse;
import com.labbuddy.reception.dto.response.EstimateResponse.Item;
import com.labbuddy.reception.dto.response.ReceptionSelection;
import com.labbuddy.reception.dto.response.ReceptionSelection.*;
import com.labbuddy.shared.tenancy.TenantTransactions.Scope;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Repository;
import org.springframework.web.server.ResponseStatusException;

@Repository
public class EstimateDraftRepository {
    private final JdbcTemplate db;

    public EstimateDraftRepository(JdbcTemplate db) {
        this.db = db;
    }
    private static final String HEADS = """
        SELECT r.* FROM reception_estimates e
        CROSS JOIN LATERAL (
            SELECT * FROM reception_estimate_revisions r
            WHERE r.organization_id=e.organization_id AND r.branch_id=e.branch_id AND r.estimate_id=e.id
            ORDER BY r.revision DESC LIMIT 1
        ) r
        """;

    public boolean permits(String permission) {
        return Boolean.TRUE.equals(db.queryForObject("SELECT reception_permission(?)",Boolean.class,permission));
    }

    private static final String OPTIONS = """
        SELECT configuration_revision,code,name,'TEST' AS kind,search_alias,department_name,clinical_revision AS version
        FROM reception_fixture_tests
        WHERE organization_id=? AND branch_id=?
        UNION ALL
        SELECT r.id,i.code,r.name,r.kind,NULL,NULL,r.revision FROM reception_fixture_groups g
        JOIN composition_draft_revisions r ON (r.organization_id,r.id)=(g.organization_id,g.configuration_revision)
        JOIN composition_draft_identities i ON (i.organization_id,i.group_id)=(r.organization_id,r.group_id)
        WHERE g.organization_id=? AND g.branch_id=?
        """;

    public List<ReceptionSelection> catalog(Scope scope, String query, String department, int offset) {
        return db.query("SELECT * FROM ("+HEAD_OPTIONS+"""
            ) heads WHERE (strpos(lower(code),lower(?))>0 OR strpos(lower(name),lower(?))>0
                OR strpos(lower(search_alias),lower(?))>0)
                AND (?='' OR strpos(lower(department_name),lower(?))>0)
            ORDER BY code,configuration_revision OFFSET ? LIMIT 25
            """, (row,index)->selection(scope,row),scope.organization(),scope.branch(),scope.organization(),scope.branch(),
            query,query,query,department,department,offset).stream().filter(option->!option.components().isEmpty()).toList();
    }

    private static final String HEAD_OPTIONS =
        "SELECT DISTINCT ON (kind,code) * FROM ("+OPTIONS+") options ORDER BY kind,code,version DESC";

    public Optional<ReceptionSelection> selection(Scope scope, UUID id, boolean historical) {
        return db.query("SELECT * FROM ("+(historical ? OPTIONS : HEAD_OPTIONS)+") options WHERE configuration_revision=?",
            (row,index)->selection(scope,row),scope.organization(),scope.branch(),scope.organization(),scope.branch(),id)
            .stream().filter(option->!option.components().isEmpty()).findFirst();
    }

    private ReceptionSelection selection(Scope scope, java.sql.ResultSet row) throws java.sql.SQLException {
        UUID id=row.getObject(1,UUID.class);
        String code=row.getString(2);
        String name=row.getString(3);
        String kind=row.getString(4);
        List<Component> components="TEST".equals(kind) ? List.of(new Component(id,code,name)) : db.query("""
            SELECT m.definition_revision,f.code,f.name FROM composition_draft_members m
            LEFT JOIN reception_fixture_tests f ON f.organization_id=m.organization_id
                AND f.branch_id=? AND f.configuration_revision=m.definition_revision
            WHERE m.organization_id=? AND m.group_revision=? ORDER BY m.ordinal
            """,(member,index)->new Component(member.getObject(1,UUID.class),member.getString(2),member.getString(3)),
            scope.branch(),scope.organization(),id);
        if (components.stream().anyMatch(part->part.code()==null)) components=List.of();
        return new ReceptionSelection(id,code,name,kind,components,currentPrice(scope,id).map(Proposal::price).orElse(null));
    }

    private static final String PRICES = """
        SELECT p.id,r.id AS rate_revision,r.currency,
            CASE WHEN l.branch_id IS NULL THEN 'ORGANIZATION' ELSE 'BRANCH' END AS source,
            coalesce(m.code,'') AS rate,coalesce(t.amount,g.amount) AS amount
        FROM reception_fixture_prices p
        JOIN price_draft_revisions r ON (r.organization_id,r.id)=(p.organization_id,p.price_revision)
        JOIN price_draft_lists l ON (l.organization_id,l.id)=(r.organization_id,r.list_id)
        LEFT JOIN price_draft_list_meta m ON (m.organization_id,m.list_id)=(l.organization_id,l.id)
        LEFT JOIN price_draft_entries t ON (t.organization_id,t.revision_id,t.definition_revision)
            =(p.organization_id,p.price_revision,p.test_revision)
        LEFT JOIN price_draft_packages g ON (g.organization_id,g.revision_id,g.package_revision)
            =(p.organization_id,p.price_revision,p.group_revision)
        WHERE p.organization_id=? AND p.branch_id=?
          AND (l.branch_id=p.branch_id OR (l.branch_id IS NULL AND EXISTS (
            SELECT FROM price_draft_eligible_branches b WHERE b.organization_id=p.organization_id
            AND b.branch_id=p.branch_id AND b.revision_id=r.id)))
          AND coalesce(t.amount,g.amount) IS NOT NULL
        """;

    public record Proposal(UUID id, Price price) {}

    public Optional<Proposal> currentPrice(Scope scope, UUID selection) {
        return db.query(PRICES+"""
            AND p.id=(SELECT head.id FROM reception_fixture_prices head
                WHERE head.organization_id=p.organization_id AND head.branch_id=p.branch_id
                AND coalesce(head.test_revision,head.group_revision)=?
                ORDER BY head.generation DESC LIMIT 1)
            """,EstimateDraftRepository::proposal,scope.organization(),scope.branch(),selection).stream().findFirst();
    }

    private Optional<Proposal> savedPrice(Scope scope, UUID id) {
        if (id==null) return Optional.empty();
        return db.query(PRICES+" AND p.id=?",EstimateDraftRepository::proposal,scope.organization(),scope.branch(),id)
            .stream().findFirst();
    }

    private static Proposal proposal(java.sql.ResultSet row, int index) throws java.sql.SQLException {
        return new Proposal(row.getObject("id",UUID.class),new Price(row.getObject("rate_revision",UUID.class),
            row.getBigDecimal("amount").toPlainString(),row.getString("currency"),row.getString("source"),row.getString("rate")));
    }

    public List<EstimateResponse> list(Scope scope, UUID id, String state, int offset) {
        return db.query(HEADS+"""
            WHERE e.organization_id=? AND e.branch_id=? AND (?::uuid IS NULL OR e.id=?)
              AND (?='' OR r.state=?)
            ORDER BY e.created_at DESC,e.id OFFSET ? LIMIT 25
            """, (row,index)->read(scope,row),scope.organization(),scope.branch(),id,id,state,state,offset);
    }

    public List<EstimateResponse> history(Scope scope, UUID id, int offset) {
        return db.query("""
            SELECT * FROM reception_estimate_revisions
            WHERE organization_id=? AND branch_id=? AND estimate_id=? ORDER BY revision DESC OFFSET ? LIMIT 25
            """,(row,index)->read(scope,row),scope.organization(),scope.branch(),id,offset);
    }

    public EstimateResponse revision(Scope scope, UUID id) {
        return db.queryForObject("""
            SELECT * FROM reception_estimate_revisions
            WHERE organization_id=? AND branch_id=? AND id=?
            """,(row,index)->read(scope,row),scope.organization(),scope.branch(),id);
    }

    private EstimateResponse read(Scope scope, java.sql.ResultSet row) throws java.sql.SQLException {
        UUID id=row.getObject("id",UUID.class);
        var items=db.query("""
            SELECT t.configuration_revision,t.code,t.name,i.composition_revision,g.code,r.name,i.fixture_price_id,
                EXISTS(SELECT FROM reception_fixture_tests head WHERE head.organization_id=t.organization_id
                    AND head.branch_id=t.branch_id AND head.code=t.code AND head.clinical_revision>t.clinical_revision)
                AS test_changed
            FROM reception_estimate_items i
            JOIN reception_fixture_tests t USING (organization_id,branch_id,configuration_revision)
            LEFT JOIN composition_draft_revisions r ON (r.organization_id,r.id)=(i.organization_id,i.composition_revision)
            LEFT JOIN composition_draft_identities g ON (g.organization_id,g.group_id)=(r.organization_id,r.group_id)
            WHERE i.organization_id=? AND i.branch_id=? AND i.revision_id=? ORDER BY i.position
            """,(item,index)->{
                UUID test=item.getObject(1,UUID.class);
                UUID group=item.getObject(4,UUID.class);
                UUID pin=item.getObject(7,UUID.class);
                var saved=savedPrice(scope,pin);
                var current=currentPrice(scope,group==null ? test : group);
                return new Item(test,item.getString(2),item.getString(3),group,item.getString(5),item.getString(6),
                    saved.map(Proposal::price).orElse(null),
                    current.isPresent() && !current.get().id().equals(pin),item.getBoolean("test_changed"));
            },
            scope.organization(),scope.branch(),id);
        return new EstimateResponse(row.getObject("estimate_id",UUID.class),id,row.getLong("revision"),
            row.getString("state"),row.getString("reason"),row.getObject("created_by",UUID.class),
            row.getTimestamp("created_at").toInstant(),items);
    }

    public List<Pin> pins(Scope scope, UUID revision) {
        return db.query("""
            SELECT configuration_revision,composition_revision,fixture_price_id FROM reception_estimate_items
            WHERE organization_id=? AND branch_id=? AND revision_id=? ORDER BY position
            """,(row,index)->new Pin(row.getObject(1,UUID.class),row.getObject(2,UUID.class),row.getObject(3,UUID.class)),
            scope.organization(),scope.branch(),revision);
    }

    public UUID create(Scope scope) {
        return db.queryForObject("""
            INSERT INTO reception_estimates(organization_id,branch_id,created_by) VALUES (?,?,?) RETURNING id
            """,UUID.class,scope.organization(),scope.branch(),scope.actor());
    }

    public void serialize(Scope scope, UUID id) {
        db.queryForMap("SELECT pg_advisory_xact_lock(hashtextextended(?,643))",
            scope.organization()+"/"+scope.branch()+"/"+id);
    }

    public UUID append(Scope scope, UUID estimate, long revision, String state, String reason, List<Pin> selections) {
        UUID id=db.queryForObject("""
            INSERT INTO reception_estimate_revisions(organization_id,branch_id,estimate_id,revision,state,reason,created_by)
            VALUES (?,?,?,?,?,?,?) RETURNING id
            """,UUID.class,scope.organization(),scope.branch(),estimate,revision,state,reason,scope.actor());
        for (int index=0;index<selections.size();index++) {
            int inserted=db.update("""
                INSERT INTO reception_estimate_items(organization_id,branch_id,revision_id,position,configuration_revision,
                    composition_revision,fixture_price_id)
                SELECT organization_id,branch_id,?,?,configuration_revision,?,? FROM reception_fixture_tests
                WHERE organization_id=? AND branch_id=? AND configuration_revision=?
                """,id,index+1,selections.get(index).compositionRevision(),selections.get(index).fixturePriceId(),
                scope.organization(),scope.branch(),
                selections.get(index).revision());
            if (inserted!=1) throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                "RECEPTION_SELECTION_UNAVAILABLE");
        }
        return id;
    }
}
