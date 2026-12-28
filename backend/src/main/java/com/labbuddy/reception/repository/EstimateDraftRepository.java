package com.labbuddy.reception.repository;

import com.labbuddy.reception.dto.response.EstimateResponse;
import com.labbuddy.reception.dto.response.EstimateResponse.Item;
import com.labbuddy.reception.dto.response.ReceptionSelection;
import com.labbuddy.reception.dto.response.ReceptionSelection.*;
import com.labbuddy.shared.tenancy.TenantTransactions.Scope;
import java.sql.Timestamp;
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
        SELECT r.*,e.created_by AS creator,e.created_at AS estimate_created FROM reception_estimates e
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
        SELECT f.configuration_revision,f.code,f.name,'TEST' AS kind,f.search_alias,f.department_name,
               f.clinical_revision AS version,w.test_revision IS NULL AS available
        FROM reception_fixture_tests f
        LEFT JOIN reception_fixture_withdrawals w ON (w.organization_id,w.branch_id,w.test_revision)
            =(f.organization_id,f.branch_id,f.configuration_revision)
        WHERE f.organization_id=? AND f.branch_id=?
        UNION ALL
        SELECT r.id,i.code,r.name,r.kind,NULL,NULL,r.revision,i.active AND w.group_revision IS NULL
        FROM reception_fixture_groups g
        JOIN composition_draft_revisions r ON (r.organization_id,r.id)=(g.organization_id,g.configuration_revision)
        JOIN composition_draft_identities i ON (i.organization_id,i.group_id)=(r.organization_id,r.group_id)
        LEFT JOIN reception_fixture_withdrawals w ON (w.organization_id,w.branch_id,w.group_revision)
            =(g.organization_id,g.branch_id,g.configuration_revision)
        WHERE g.organization_id=? AND g.branch_id=?
        """;

    public List<ReceptionSelection> catalog(Scope scope, String query, String department, int offset) {
        return options(scope,db.query("SELECT * FROM ("+HEAD_OPTIONS+"""
            ) heads WHERE available AND (strpos(lower(code),lower(?))>0 OR strpos(lower(name),lower(?))>0
                OR strpos(lower(search_alias),lower(?))>0)
                AND (?='' OR strpos(lower(department_name),lower(?))>0)
            ORDER BY code,configuration_revision OFFSET ? LIMIT 25
            """, EstimateDraftRepository::option,scope.organization(),scope.branch(),scope.organization(),scope.branch(),
            query,query,query,department,department,offset),false);
    }

    private static final String HEAD_OPTIONS =
        "SELECT DISTINCT ON (kind,code) * FROM ("+OPTIONS+") options ORDER BY kind,code,version DESC";

    private record Option(UUID id,String code,String name,String kind) {}
    private record Member(UUID group, Component component, boolean withdrawn) {}

    private static Option option(java.sql.ResultSet row,int index) throws java.sql.SQLException {
        return new Option(row.getObject(1,UUID.class),row.getString(2),row.getString(3),row.getString(4));
    }

    public List<ReceptionSelection> selections(Scope scope, Collection<UUID> ids, boolean historical) {
        if (ids.isEmpty()) return List.of();
        return options(scope,db.query("SELECT * FROM ("+(historical ? OPTIONS : HEAD_OPTIONS)+
            ") options WHERE configuration_revision=ANY(?::uuid[])"+(historical ? "" : " AND available"),
            EstimateDraftRepository::option,scope.organization(),scope.branch(),scope.organization(),scope.branch(),
            uuidArray(ids)),historical);
    }

    public Set<UUID> effectiveFinancialRates(Scope scope, Collection<UUID> ids, java.time.Instant at) {
        if (ids.isEmpty()) return Set.of();
        return new HashSet<>(db.queryForList("""
            SELECT id FROM price_draft_revisions WHERE organization_id=? AND id=ANY(?::uuid[])
              AND effective_from<=? AND (effective_until IS NULL OR effective_until>?)
            """,UUID.class,scope.organization(),uuidArray(ids),Timestamp.from(at),Timestamp.from(at)));
    }

    public List<ReceptionSelection> successors(Scope scope, Collection<UUID> originals) {
        if (originals.isEmpty()) return List.of();
        return options(scope,db.query("WITH options AS ("+OPTIONS+"""
            ), heads AS (SELECT DISTINCT ON (kind,code) * FROM options ORDER BY kind,code,version DESC)
            SELECT heads.* FROM heads WHERE heads.available AND EXISTS (
                SELECT FROM options old WHERE old.kind=heads.kind AND old.code=heads.code
                AND old.configuration_revision=ANY(?::uuid[]))
            """,EstimateDraftRepository::option,scope.organization(),scope.branch(),scope.organization(),scope.branch(),
            uuidArray(originals)),false);
    }

    private List<ReceptionSelection> options(Scope scope, List<Option> options, boolean historical) {
        if (options.isEmpty()) return List.of();
        Map<UUID,List<Member>> members=new HashMap<>();
        var groups=options.stream().filter(o->!"TEST".equals(o.kind())).map(Option::id).toList();
        if (!groups.isEmpty()) db.query("""
            SELECT m.group_revision,m.definition_revision,f.code,f.name,w.test_revision IS NOT NULL
            FROM composition_draft_members m
            LEFT JOIN reception_fixture_tests f ON f.organization_id=m.organization_id
                AND f.branch_id=? AND f.configuration_revision=m.definition_revision
            LEFT JOIN reception_fixture_withdrawals w ON (w.organization_id,w.branch_id,w.test_revision)
                =(f.organization_id,f.branch_id,f.configuration_revision)
            WHERE m.organization_id=? AND m.group_revision=ANY(?::uuid[]) ORDER BY m.group_revision,m.ordinal
            """,(row,index)->new Member(row.getObject(1,UUID.class),
                new Component(row.getObject(2,UUID.class),row.getString(3),row.getString(4)),row.getBoolean(5)),
            scope.branch(),scope.organization(),uuidArray(groups))
            .forEach(m->members.computeIfAbsent(m.group(),unused->new ArrayList<>()).add(m));
        Map<UUID,Price> prices=new HashMap<>();
        if (permits("price.read"))
            currentPrices(scope,options.stream().map(Option::id).toList()).forEach(p->prices.put(p.subject(),p.price()));
        List<ReceptionSelection> result=new ArrayList<>();
        for (Option option:options) {
            var group=members.getOrDefault(option.id(),List.of());
            if (group.stream().anyMatch(member->member.component().code()==null || (!historical && member.withdrawn()))) continue;
            var components="TEST".equals(option.kind()) ? List.of(new Component(option.id(),option.code(),option.name()))
                : group.stream().map(Member::component).toList();
            if (!components.isEmpty()) result.add(new ReceptionSelection(option.id(),option.code(),option.name(),option.kind(),
                components,prices.get(option.id())));
        }
        return List.copyOf(result);
    }

    private static final String PRICES = """
        SELECT p.id,coalesce(p.test_revision,p.group_revision) AS subject,r.id AS rate_revision,r.currency,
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

    public record Proposal(UUID id, UUID subject, Price price) {}

    public Optional<Proposal> currentPrice(Scope scope, UUID selection) {
        return db.query(PRICES+"""
            AND p.id=(SELECT head.id FROM reception_fixture_prices head
                WHERE head.organization_id=p.organization_id AND head.branch_id=p.branch_id
                AND coalesce(head.test_revision,head.group_revision)=?
                ORDER BY head.generation DESC LIMIT 1)
            """,EstimateDraftRepository::proposal,scope.organization(),scope.branch(),selection).stream().findFirst();
    }

    private static Proposal proposal(java.sql.ResultSet row, int index) throws java.sql.SQLException {
        return new Proposal(row.getObject("id",UUID.class),row.getObject("subject",UUID.class),
            new Price(row.getObject("rate_revision",UUID.class),
            row.getBigDecimal("amount").toPlainString(),row.getString("currency"),row.getString("source"),row.getString("rate")));
    }

    public String timeZone(Scope scope) {
        return db.queryForObject("""
            SELECT coalesce(b.timezone,c.timezone,'UTC') FROM branches b
            LEFT JOIN organization_config c ON c.organization_id=b.organization_id
            WHERE b.organization_id=? AND b.id=?
            """,String.class,scope.organization(),scope.branch());
    }

    public List<EstimateResponse> list(Scope scope, UUID id, String state, UUID employee,
                                       Timestamp start, Timestamp end, int offset) {
        StringBuilder query=new StringBuilder(HEADS+" WHERE e.organization_id=? AND e.branch_id=?");
        List<Object> arguments=new ArrayList<>(List.of(scope.organization(),scope.branch()));
        if (id!=null) { query.append(" AND e.id=?"); arguments.add(id); }
        if (employee!=null) { query.append(" AND e.created_by=?"); arguments.add(employee); }
        if (start!=null) { query.append(" AND e.created_at>=?"); arguments.add(start); }
        if (end!=null) { query.append(" AND e.created_at<?"); arguments.add(end); }
        if (!state.isEmpty()) { query.append(" AND r.state=?"); arguments.add(state); }
        query.append(" ORDER BY e.created_at DESC,e.id OFFSET ? LIMIT 25");
        arguments.add(offset);
        return hydrate(scope,db.query(query.toString(),EstimateDraftRepository::header,arguments.toArray()));
    }

    public List<EstimateResponse> history(Scope scope, UUID id, int offset) {
        return hydrate(scope,db.query(REVISION_HEADERS+"""
            WHERE r.organization_id=? AND r.branch_id=? AND r.estimate_id=? ORDER BY r.revision DESC OFFSET ? LIMIT 25
            """,EstimateDraftRepository::header,scope.organization(),scope.branch(),id,offset));
    }

    private static final String REVISION_HEADERS = """
        SELECT r.*,e.created_by AS creator,e.created_at AS estimate_created FROM reception_estimate_revisions r
        JOIN reception_estimates e ON (e.organization_id,e.branch_id,e.id)=(r.organization_id,r.branch_id,r.estimate_id)
        """;

    public EstimateResponse revision(Scope scope, UUID id) {
        return hydrate(scope,db.query(REVISION_HEADERS+" WHERE r.organization_id=? AND r.branch_id=? AND r.id=?",
            EstimateDraftRepository::header,scope.organization(),scope.branch(),id)).getFirst();
    }

    public Optional<EstimateResponse> head(Scope scope, UUID id) {
        return db.query(HEADS+" WHERE e.organization_id=? AND e.branch_id=? AND e.id=?",
            EstimateDraftRepository::header,scope.organization(),scope.branch(),id).stream().findFirst();
    }

    private static EstimateResponse header(java.sql.ResultSet row, int index) throws java.sql.SQLException {
        return new EstimateResponse(row.getObject("estimate_id",UUID.class),row.getObject("id",UUID.class),
            row.getLong("revision"),row.getString("state"),row.getString("reason"),row.getObject("created_by",UUID.class),
            row.getTimestamp("created_at").toInstant(),row.getObject("creator",UUID.class),
            row.getTimestamp("estimate_created").toInstant(),List.of());
    }

    private record Line(UUID revision, UUID test, String code, String name, UUID group, String groupCode,
                        String groupName, UUID price, boolean testChanged) {}

    private List<EstimateResponse> hydrate(Scope scope, List<EstimateResponse> headers) {
        if (headers.isEmpty()) return List.of();
        var lines=db.query("""
            SELECT t.configuration_revision,t.code,t.name,i.composition_revision,g.code,r.name,i.fixture_price_id,
                EXISTS(SELECT FROM reception_fixture_tests head WHERE head.organization_id=t.organization_id
                    AND head.branch_id=t.branch_id AND head.code=t.code AND head.clinical_revision>t.clinical_revision)
                AS test_changed,i.revision_id
            FROM reception_estimate_items i
            JOIN reception_fixture_tests t USING (organization_id,branch_id,configuration_revision)
            LEFT JOIN composition_draft_revisions r ON (r.organization_id,r.id)=(i.organization_id,i.composition_revision)
            LEFT JOIN composition_draft_identities g ON (g.organization_id,g.group_id)=(r.organization_id,r.group_id)
            WHERE i.organization_id=? AND i.branch_id=? AND i.revision_id=ANY(?::uuid[])
            ORDER BY i.revision_id,i.position
            """,(r,n)->new Line(r.getObject(9,UUID.class),r.getObject(1,UUID.class),r.getString(2),r.getString(3),
                r.getObject(4,UUID.class),r.getString(5),r.getString(6),r.getObject(7,UUID.class),r.getBoolean(8)),
            scope.organization(),scope.branch(),uuidArray(headers.stream().map(EstimateResponse::id).toList()));
        Map<UUID,Proposal> saved=new HashMap<>();
        Map<UUID,Proposal> current=new HashMap<>();
        if (!lines.isEmpty() && permits("price.read")) {
            var savedIds=lines.stream().map(Line::price).filter(Objects::nonNull).distinct().toList();
            var selections=lines.stream().map(line->line.group()==null ? line.test() : line.group()).distinct().toList();
            db.query(PRICES+" AND p.id=ANY(?::uuid[])",EstimateDraftRepository::proposal,
                scope.organization(),scope.branch(),uuidArray(savedIds)).forEach(p->saved.put(p.id(),p));
            currentPrices(scope,selections).forEach(p->current.put(p.subject(),p));
        }
        Map<UUID,List<Item>> byRevision=new HashMap<>();
        for (Line line:lines) {
            Proposal before=saved.get(line.price());
            Proposal after=current.get(line.group()==null ? line.test() : line.group());
            byRevision.computeIfAbsent(line.revision(),ignore->new ArrayList<>()).add(
                new Item(line.test(),line.code(),line.name(),line.group(),line.groupCode(),line.groupName(),
                    before==null ? null : before.price(),after!=null && !after.id().equals(line.price()),line.testChanged()));
        }
        boolean canIdentify=permits("employee.manage");
        return headers.stream().map(h->new EstimateResponse(h.estimateId(),h.id(),h.revision(),h.state(),h.note(),
            canIdentify || scope.actor().equals(h.employee()) ? h.employee() : null,h.recordedAt(),
            canIdentify || scope.actor().equals(h.createdBy()) ? h.createdBy() : null,h.createdAt(),
            byRevision.getOrDefault(h.id(),List.of()))).toList();
    }

    public List<Proposal> currentPrices(Scope scope, Collection<UUID> selections) {
        if (selections.isEmpty()) return List.of();
        return db.query(PRICES+"""
            AND p.id IN (
                SELECT DISTINCT ON (coalesce(head.test_revision,head.group_revision)) head.id
                FROM reception_fixture_prices head
                WHERE head.organization_id=? AND head.branch_id=?
                  AND coalesce(head.test_revision,head.group_revision)=ANY(?::uuid[])
                ORDER BY coalesce(head.test_revision,head.group_revision),head.generation DESC
            )
            """,EstimateDraftRepository::proposal,scope.organization(),scope.branch(),scope.organization(),scope.branch(),
            uuidArray(selections));
    }

    public UUID priceRevision(Scope scope, UUID fixturePrice) {
        if (fixturePrice==null) return null;
        return db.query(PRICES+" AND p.id=?",EstimateDraftRepository::proposal,scope.organization(),scope.branch(),fixturePrice)
            .stream().findFirst().map(p->p.price().revision()).orElse(null);
    }

    private static String uuidArray(Collection<UUID> ids) {
        return "{"+String.join(",",ids.stream().map(UUID::toString).toList())+"}";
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

    public boolean converted(Scope scope, UUID id) {
        return Boolean.TRUE.equals(db.queryForObject("""
            SELECT EXISTS (SELECT FROM synthetic_booking_conversions
                WHERE organization_id=? AND branch_id=? AND coalesce(lineage_root,estimate_id)=
                    synthetic_estimate_root(?,?,?))
            """,Boolean.class,scope.organization(),scope.branch(),scope.organization(),scope.branch(),id));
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
