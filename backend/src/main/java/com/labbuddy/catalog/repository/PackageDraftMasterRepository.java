package com.labbuddy.catalog.repository;

import com.labbuddy.catalog.domain.DraftComposition;
import com.labbuddy.catalog.domain.PackageMasterRules;
import com.labbuddy.catalog.dto.response.CatalogPageResponse;
import com.labbuddy.catalog.dto.response.PackageDraftResponse.*;
import com.labbuddy.catalog.exception.CatalogConflict;
import java.sql.Timestamp;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import tools.jackson.databind.json.JsonMapper;

/** Runtime ticket-bound RLS repository for draft-only Package and Profile Master workflows. */
@Repository
public class PackageDraftMasterRepository {
    private static final Set<String> ALLOWED_KINDS = Set.of("PACKAGE", "PROFILE");
    private static final Set<String> ALLOWED_SORTS = Set.of("createdAt", "-createdAt", "name", "-name", "code", "-code");

    private final JdbcTemplate db;
    private final JsonMapper json;

    PackageDraftMasterRepository(JdbcTemplate db, JsonMapper json) {
        this.db = db;
        this.json = json;
    }

    public void lockDomain(UUID org) {
        db.queryForObject("select pg_advisory_xact_lock(hashtextextended(?, 0))", Object.class, org + ":package-draft");
    }

    public List<AvailableTest> availableTests(UUID org) {
        return db.query("""
            select t.id as test_id, t.code as test_code, t.name as test_name,
                   head.department_id, dep.name as dept_name, head.id as def_rev, head.revision as clinical_rev,
                   jsonb_array_length(head.definition->'parameters') as param_count,
                   jsonb_array_length(head.definition->'specimens') as spec_count
              from tests t
              join lateral (
                  select id, revision, department_id, definition from clinical_draft_revisions r
                   where r.organization_id=t.organization_id and r.test_id=t.id
                   order by r.revision desc limit 1
              ) head on true
              join departments dep on (dep.organization_id, dep.id) = (t.organization_id, head.department_id)
             where t.organization_id=?
             order by t.code, t.id
            """, (rs, n) -> new AvailableTest(
                rs.getObject("test_id", UUID.class), rs.getString("test_code"), rs.getString("test_name"),
                rs.getObject("department_id", UUID.class), rs.getString("dept_name"),
                rs.getObject("def_rev", UUID.class), rs.getLong("clinical_rev"),
                rs.getInt("param_count"), rs.getInt("spec_count")), org);
    }

    public List<AvailableParameter> availableParameters(UUID org) {
        return db.query("""
            select p.id as parameter_id, p.code, r.definition->>'label' as label,
                   r.definition->>'kind' as kind, r.definition->'unit'->>'code' as unit_code,
                   r.id as param_rev, r.revision
              from parameter_drafts p
              join lateral (
                  select id, revision, definition from parameter_draft_revisions x
                   where x.organization_id = p.organization_id and x.parameter_id = p.id
                   order by x.revision desc limit 1
              ) r on true
             where p.organization_id = ?
             order by p.code, p.id
            """, (rs, n) -> new AvailableParameter(
                rs.getObject("parameter_id", UUID.class), rs.getString("code"),
                rs.getString("label"), rs.getString("kind"), rs.getString("unit_code"),
                rs.getObject("param_rev", UUID.class), rs.getLong("revision")), org);
    }

    public List<UUID> resolveAndCheckProfileParameters(UUID org, List<UUID> revisionIds) {
        if (revisionIds == null || revisionIds.isEmpty()) return List.of();
        var paramByRev = new HashMap<UUID, UUID>();
        db.query("""
            select parameter_id, id from parameter_draft_revisions
             where organization_id = ? and id = any(?::uuid[])
            """, rs -> {
                paramByRev.put(rs.getObject(2, UUID.class), rs.getObject(1, UUID.class));
            }, org, revisionIds.toArray(UUID[]::new));
        if (paramByRev.size() != new HashSet<>(revisionIds).size()) {
            throw new CatalogConflict("COMPOSITION_SCOPE");
        }
        var seenParams = new HashSet<UUID>();
        for (UUID revId : revisionIds) {
            if (!seenParams.add(paramByRev.get(revId))) {
                throw new CatalogConflict("COMPOSITION_DUPLICATE_PARAMETER");
            }
        }
        return List.copyOf(revisionIds);
    }

    public boolean codeExists(UUID org, String code) {
        return !db.queryForList("select 1 from composition_draft_identities where organization_id=? and code=?",
            org, code).isEmpty();
    }

    public List<DraftComposition.Component> resolveAndCheckDuplicates(UUID org, List<UUID> revisionIds) {
        var archive = new HashMap<UUID, DraftComposition.Component>();
        db.query("""
            select test_id, id from clinical_draft_revisions
             where organization_id=? and id=any(?::uuid[])
            """, rs -> {
                var comp = new DraftComposition.Component(org, rs.getObject(1, UUID.class), rs.getObject(2, UUID.class));
                archive.put(comp.revision(), comp);
            }, org, revisionIds.toArray(UUID[]::new));
        if (archive.size() != new HashSet<>(revisionIds).size()) {
            throw new CatalogConflict("COMPOSITION_SCOPE");
        }
        var ordered = revisionIds.stream().map(archive::get).toList();
        var seenTests = new HashSet<UUID>();
        for (var comp : ordered) {
            if (!seenTests.add(comp.test())) {
                throw new CatalogConflict("COMPOSITION_DUPLICATE_TEST");
            }
        }
        return ordered;
    }

    public UUID insertIdentityAndFirstRevision(UUID org, UUID actor, String kind, String code,
                                               String name, String description, String reason,
                                               List<DraftComposition.Component> components,
                                               List<UUID> parameterRevisions,
                                               Presentation presentation) {
        UUID groupId = UUID.randomUUID();
        db.update("""
            insert into composition_draft_identities(organization_id, group_id, kind, code, description, created_by)
            values(?,?,?,?,?,?)
            """, org, groupId, kind, code, description, actor);
        return insertRevision(org, actor, groupId, 1, kind, name, reason, components, parameterRevisions, presentation);
    }

    public record IdentityMeta(UUID groupId, String kind, String code, String description, boolean active, long version) {}

    public IdentityMeta lockIdentity(UUID org, UUID groupId) {
        return db.query("""
            select group_id, kind, code, description, active, version
              from composition_draft_identities where organization_id=? and group_id=? for update
            """, (rs, n) -> new IdentityMeta(rs.getObject("group_id", UUID.class),
                rs.getString("kind"), rs.getString("code"), rs.getString("description"),
                rs.getBoolean("active"), rs.getLong("version")), org, groupId)
            .stream().findFirst().orElseThrow(() -> new CatalogConflict("PACKAGE_NOT_FOUND"));
    }

    public long latestRevision(UUID org, UUID groupId) {
        return db.queryForObject("""
            select coalesce(max(revision),0) from composition_draft_revisions
             where organization_id=? and group_id=?
            """, Long.class, org, groupId);
    }

    public UUID insertRevision(UUID org, UUID actor, UUID groupId, long revision, String kind,
                               String name, String reason, List<DraftComposition.Component> components,
                               List<UUID> parameterRevisions, Presentation presentation) {
        String presJson = presentation == null ? null : json.writeValueAsString(presentation);
        UUID revId = db.queryForObject("""
            insert into composition_draft_revisions(organization_id, group_id, revision, kind, name, reason, created_by, presentation)
            values(?,?,?,?,?,?,?,?::jsonb) returning id
            """, UUID.class, org, groupId, revision, kind, name, reason, actor, presJson);
        int ordinal = 0;
        for (var comp : components) {
            db.update("""
                insert into composition_draft_members(organization_id, group_revision, ordinal, definition_revision)
                values(?,?,?,?)
                """, org, revId, ordinal++, comp.revision());
        }
        if ("PROFILE".equals(kind) && parameterRevisions != null && !parameterRevisions.isEmpty()) {
            int pOrd = 0;
            for (UUID pRev : parameterRevisions) {
                db.update("""
                    insert into profile_draft_parameter_pins(organization_id, group_revision, ordinal, parameter_revision)
                    values(?,?,?,?)
                    """, org, revId, pOrd++, pRev);
            }
        }
        return revId;
    }

    public void touchIdentity(UUID org, UUID groupId) {
        db.update("""
            update composition_draft_identities set updated_at=clock_timestamp()
             where organization_id=? and group_id=?
            """, org, groupId);
    }

    public void updateIdentity(UUID org, UUID groupId, String description, boolean active) {
        db.update("""
            update composition_draft_identities
               set description=?, active=?, version=version+1, updated_at=clock_timestamp()
             where organization_id=? and group_id=?
            """, description, active, org, groupId);
    }

    public CatalogPageResponse<Summary> search(UUID org, String kind, Boolean active, String q,
                                               int page, int size, String sort) {
        String order = sort == null || sort.isBlank() ? "-createdAt" : sort;
        if (!ALLOWED_SORTS.contains(order)) throw new IllegalArgumentException("Invalid sort");
        if (kind != null && !ALLOWED_KINDS.contains(kind)) throw new IllegalArgumentException("Invalid kind");
        var where = new StringBuilder("i.organization_id=?");
        var params = new ArrayList<Object>();
        params.add(org);
        if (kind != null) { where.append(" and i.kind=?"); params.add(kind); }
        if (active != null) { where.append(" and i.active=?"); params.add(active); }
        if (q != null && !q.isBlank()) {
            String prefix = escapeLike(q.trim().toLowerCase(Locale.ROOT)) + "%";
            where.append(" and (lower(i.code) like ? escape '\\' or exists (select 1 from composition_draft_revisions rx where rx.organization_id=i.organization_id and rx.group_id=i.group_id and lower(rx.name) like ? escape '\\'))");
            params.add(prefix);
            params.add(prefix);
        }
        String orderSql = switch (order) {
            case "createdAt" -> "i.created_at asc, i.group_id asc";
            case "name" -> "lower(coalesce(head.name,'')) asc, i.group_id asc";
            case "-name" -> "lower(coalesce(head.name,'')) desc, i.group_id desc";
            case "code" -> "i.code asc, i.group_id asc";
            case "-code" -> "i.code desc, i.group_id desc";
            default -> "i.created_at desc, i.group_id desc";
        };
        long total = db.queryForObject("select count(*) from composition_draft_identities i where " + where,
            Long.class, params.toArray());
        var pageParams = new ArrayList<>(params);
        pageParams.add(size);
        pageParams.add((long) page * size);
        var items = db.query("""
            select i.group_id, i.kind, i.code, head.name, i.description, i.active, i.version,
                   coalesce(head.revision,0) as latest_revision, head.id as latest_rev_id,
                   ((select count(*)::int from composition_draft_members m
                      where m.organization_id=i.organization_id and m.group_revision=head.id)
                    + (select count(*)::int from profile_draft_parameter_pins pm
                        where pm.organization_id=i.organization_id and pm.group_revision=head.id)) as member_count,
                   i.updated_at
              from composition_draft_identities i
              left join lateral (
                  select id, revision, name from composition_draft_revisions r
                   where r.organization_id=i.organization_id and r.group_id=i.group_id
                   order by r.revision desc limit 1
              ) head on true
             where """ + " " + where + " order by " + orderSql + " limit ? offset ?",
            (rs, n) -> new Summary(rs.getObject("group_id", UUID.class), rs.getString("kind"),
                rs.getString("code"), rs.getString("name"), rs.getString("description"),
                rs.getBoolean("active"), rs.getLong("version"), rs.getLong("latest_revision"),
                rs.getInt("member_count"), rs.getObject("latest_rev_id", UUID.class),
                rs.getTimestamp("updated_at").toInstant()), pageParams.toArray());
        return new CatalogPageResponse<>(items, page, size, total);
    }

    public CatalogPageResponse<RevisionDetail> history(UUID org, UUID groupId, int page, int size, boolean includePrices) {
        if (db.queryForList("select 1 from composition_draft_identities where organization_id=? and group_id=?",
                org, groupId).isEmpty()) {
            throw new CatalogConflict("PACKAGE_NOT_FOUND");
        }
        long total = latestRevision(org, groupId);
        var revIds = db.queryForList("""
            select id from composition_draft_revisions
             where organization_id=? and group_id=?
             order by revision desc limit ? offset ?
            """, UUID.class, org, groupId, size, (long) page * size);
        var items = revIds.stream().map(revId -> preview(org, revId, List.of(), includePrices)).toList();
        return new CatalogPageResponse<>(items, page, size, total);
    }

    public RevisionDetail readRevisionSummary(UUID org, UUID revisionId, boolean includePrices) {
        return preview(org, revisionId, List.of(), includePrices);
    }

    public RevisionDetail preview(UUID org, UUID revisionId, List<UUID> standaloneTestRevs, boolean includePrices) {
        var rows = db.queryForList("""
            select r.id, r.group_id, r.kind, r.name, r.revision, r.reason, r.created_by, r.created_at,
                   r.presentation, coalesce(i.code,'') as code, i.description, coalesce(i.active, true) as active
              from composition_draft_revisions r
              left join composition_draft_identities i on (i.organization_id, i.group_id) = (r.organization_id, r.group_id)
             where r.organization_id=? and r.id=?
            """, org, revisionId);
        if (rows.isEmpty()) throw new CatalogConflict("PACKAGE_NOT_FOUND");
        var head = rows.getFirst();
        UUID groupId = (UUID) head.get("group_id");
        String kind = (String) head.get("kind");

        var components = db.query("""
            select m.ordinal, d.test_id, t.code as test_code, t.name as test_name,
                   d.department_id, dep.name as dept_name, m.definition_revision, d.revision as clinical_rev,
                   jsonb_array_length(d.definition->'parameters') as param_count,
                   jsonb_array_length(d.definition->'specimens') as spec_count,
                   latest.id as latest_def_rev, latest.revision as latest_clinical_rev
              from composition_draft_members m
              join clinical_draft_revisions d on (d.organization_id, d.id) = (m.organization_id, m.definition_revision)
              join lateral (
                  select id, revision from clinical_draft_revisions x
                   where x.organization_id = d.organization_id and x.test_id = d.test_id
                   order by x.revision desc limit 1
              ) latest on true
              join tests t on (t.organization_id, t.id) = (d.organization_id, d.test_id)
              join departments dep on (dep.organization_id, dep.id) = (d.organization_id, d.department_id)
             where m.organization_id=? and m.group_revision=?
             order by m.ordinal
            """, (rs, n) -> {
                long clinicalRev = rs.getLong("clinical_rev");
                long latestRev = rs.getLong("latest_clinical_rev");
                return new Component(
                    rs.getInt("ordinal"), rs.getObject("test_id", UUID.class),
                    rs.getString("test_code"), rs.getString("test_name"),
                    rs.getObject("department_id", UUID.class), rs.getString("dept_name"),
                    rs.getObject("definition_revision", UUID.class), clinicalRev,
                    rs.getInt("param_count"), rs.getInt("spec_count"),
                    rs.getObject("latest_def_rev", UUID.class), latestRev, clinicalRev < latestRev);
            }, org, revisionId);

        List<ProfileParameter> independentParams = List.of();
        Presentation presentation = null;
        if ("PROFILE".equals(kind)) {
            independentParams = db.query("""
                select pm.ordinal, pr.parameter_id, pd.code, pr.definition->>'label' as label,
                       pr.definition->>'kind' as kind, pr.definition->'unit'->>'code' as unit_code,
                       pm.parameter_revision, pr.revision,
                       latest.id as latest_rev_id, latest.revision as latest_rev
                  from profile_draft_parameter_pins pm
                  join parameter_draft_revisions pr on (pr.organization_id, pr.id) = (pm.organization_id, pm.parameter_revision)
                  join parameter_drafts pd on (pd.organization_id, pd.id) = (pr.organization_id, pr.parameter_id)
                  join lateral (
                      select id, revision from parameter_draft_revisions x
                       where x.organization_id = pr.organization_id and x.parameter_id = pr.parameter_id
                       order by x.revision desc limit 1
                  ) latest on true
                 where pm.organization_id=? and pm.group_revision=?
                 order by pm.ordinal
                """, (rs, n) -> {
                    long pinned = rs.getLong("revision");
                    long latest = rs.getLong("latest_rev");
                    return new ProfileParameter(
                        rs.getInt("ordinal"), rs.getObject("parameter_id", UUID.class),
                        rs.getString("code"), rs.getString("label"),
                        rs.getString("kind"), rs.getString("unit_code"),
                        rs.getObject("parameter_revision", UUID.class), pinned,
                        rs.getObject("latest_rev_id", UUID.class), latest, pinned < latest);
                }, org, revisionId);
            Object rawPres = head.get("presentation");
            if (rawPres != null) {
                presentation = json.readValue(rawPres.toString(), Presentation.class);
            }
        }

        // Enforce independent price.read separation: never query or return price rows unless caller holds price.read.
        List<ProposedPrice> proposedPrices = List.of();
        if (includePrices) {
            proposedPrices = db.query("""
                select p.revision_id, r.list_id, coalesce(m.code,'') as list_code,
                       coalesce(m.name,'Unlabeled list') as list_name,
                       l.branch_id, r.category_kind, r.category_id, r.currency, p.amount,
                       r.effective_from, r.effective_until
                  from price_draft_packages p
                  join price_draft_revisions r on (r.organization_id, r.id) = (p.organization_id, p.revision_id)
                  join price_draft_lists l on (l.organization_id, l.id) = (r.organization_id, r.list_id)
                  left join price_draft_list_meta m on (m.organization_id, m.list_id) = (r.organization_id, r.list_id)
                 where p.organization_id=? and p.package_revision=?
                 order by r.effective_from desc, r.revision desc
                """, (rs, n) -> {
                    Timestamp until = rs.getTimestamp("effective_until");
                    return new ProposedPrice(
                        rs.getObject("revision_id", UUID.class), rs.getObject("list_id", UUID.class),
                        rs.getString("list_code"), rs.getString("list_name"),
                        rs.getObject("branch_id", UUID.class), rs.getString("category_kind"),
                        rs.getObject("category_id", UUID.class), rs.getString("currency"),
                        plain(rs.getBigDecimal("amount")), rs.getTimestamp("effective_from").toInstant(),
                        until == null ? null : until.toInstant(), true);
                }, org, revisionId);
        }

        var overlaps = new ArrayList<Overlap>();
        if ("PACKAGE".equals(kind)) {
            var archive = new HashSet<DraftComposition.Component>();
            var testCodes = new HashMap<UUID, String>();
            var thisMembers = new ArrayList<DraftComposition.Component>();
            for (var c : components) {
                var comp = new DraftComposition.Component(org, c.testId(), c.definitionRevision());
                thisMembers.add(comp);
                archive.add(comp);
                testCodes.put(c.testId(), c.testCode());
            }
            var groups = new ArrayList<DraftComposition.Group>();
            groups.add(new DraftComposition.Group(org, DraftComposition.Kind.PACKAGE, revisionId, thisMembers));
            var otherRevIds = db.queryForList("""
                select head.id from composition_draft_identities i
                  join lateral (
                      select id from composition_draft_revisions r
                       where r.organization_id=i.organization_id and r.group_id=i.group_id
                       order by r.revision desc limit 1
                  ) head on true
                 where i.organization_id=? and i.kind='PACKAGE' and i.active and i.group_id<>?
                """, UUID.class, org, groupId);
            for (UUID otherRev : otherRevIds) {
                var members = db.query("""
                    select d.test_id, d.id, t.code from composition_draft_members m
                      join clinical_draft_revisions d on (d.organization_id, d.id) = (m.organization_id, m.definition_revision)
                      join tests t on (t.organization_id, t.id) = (d.organization_id, d.test_id)
                     where m.organization_id=? and m.group_revision=? order by m.ordinal
                    """, (rs, n) -> {
                        var comp = new DraftComposition.Component(org, rs.getObject(1, UUID.class), rs.getObject(2, UUID.class));
                        testCodes.put(comp.test(), rs.getString(3));
                        archive.add(comp);
                        return comp;
                    }, org, otherRev);
                if (!members.isEmpty()) {
                    groups.add(new DraftComposition.Group(org, DraftComposition.Kind.PACKAGE, otherRev, members));
                }
            }
            var standalone = new ArrayList<DraftComposition.Component>();
            if (!standaloneTestRevs.isEmpty()) {
                db.query("""
                    select d.test_id, d.id, t.code from clinical_draft_revisions d
                      join tests t on (t.organization_id, t.id) = (d.organization_id, d.test_id)
                     where d.organization_id=? and d.id=any(?::uuid[])
                    """, rs -> {
                        var comp = new DraftComposition.Component(org, rs.getObject(1, UUID.class), rs.getObject(2, UUID.class));
                        testCodes.put(comp.test(), rs.getString(3));
                        archive.add(comp);
                        standalone.add(comp);
                    }, org, standaloneTestRevs.toArray(UUID[]::new));
                if (standalone.size() != new HashSet<>(standaloneTestRevs).size()) {
                    throw new CatalogConflict("COMPOSITION_SCOPE");
                }
            }
            var findings = DraftComposition.inspect(org, archive, groups, standalone);
            var thisTestIds = components.stream().map(Component::testId).collect(java.util.stream.Collectors.toSet());
            for (var entry : findings.entrySet()) {
                if (!thisTestIds.contains(entry.getKey())) continue;
                var labels = new TreeSet<String>();
                entry.getValue().forEach(issue -> labels.add(issue.name()));
                overlaps.add(new Overlap(entry.getKey(), testCodes.getOrDefault(entry.getKey(), ""), Set.copyOf(labels)));
            }
        }

        return new RevisionDetail(
            revisionId, groupId, kind, (String) head.get("code"), (String) head.get("name"),
            (String) head.get("description"), (Boolean) head.get("active"),
            ((Number) head.get("revision")).longValue(), (String) head.get("reason"),
            (UUID) head.get("created_by"), ((Timestamp) head.get("created_at")).toInstant(),
            List.copyOf(components), includePrices, List.copyOf(proposedPrices), List.copyOf(overlaps),
            "PROFILE".equals(kind) ? List.copyOf(independentParams) : null,
            "PROFILE".equals(kind) ? presentation : null);
    }

    public ProfileDiff profileDiff(UUID org, UUID groupId, long fromRevision, long toRevision) {
        var tests = diff(org, groupId, fromRevision, toRevision);
        var fromRevId = db.queryForList("""
            select id, presentation::text as pres from composition_draft_revisions
             where organization_id=? and group_id=? and revision=?
            """, org, groupId, fromRevision);
        var toRevId = db.queryForList("""
            select id, presentation::text as pres from composition_draft_revisions
             where organization_id=? and group_id=? and revision=?
            """, org, groupId, toRevision);
        if (fromRevId.isEmpty() || toRevId.isEmpty()) throw new CatalogConflict("PACKAGE_REVISION_NOT_FOUND");
        UUID prevId = (UUID) fromRevId.getFirst().get("id");
        UUID nextId = (UUID) toRevId.getFirst().get("id");
        boolean presChanged = !Objects.equals(fromRevId.getFirst().get("pres"), toRevId.getFirst().get("pres"));

        record ParamRow(UUID parameterId, String code, String label, UUID revId, int ordinal) {}
        var prevParams = new LinkedHashMap<UUID, ParamRow>();
        db.query("""
            select pr.parameter_id, pd.code, pr.definition->>'label' as label, pm.parameter_revision, pm.ordinal
              from profile_draft_parameter_pins pm
              join parameter_draft_revisions pr on (pr.organization_id, pr.id) = (pm.organization_id, pm.parameter_revision)
              join parameter_drafts pd on (pd.organization_id, pd.id) = (pr.organization_id, pr.parameter_id)
             where pm.organization_id=? and pm.group_revision=? order by pm.ordinal
            """, rs -> {
                var r = new ParamRow(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3),
                    rs.getObject(4, UUID.class), rs.getInt(5));
                prevParams.put(r.parameterId(), r);
            }, org, prevId);
        var nextParams = new LinkedHashMap<UUID, ParamRow>();
        db.query("""
            select pr.parameter_id, pd.code, pr.definition->>'label' as label, pm.parameter_revision, pm.ordinal
              from profile_draft_parameter_pins pm
              join parameter_draft_revisions pr on (pr.organization_id, pr.id) = (pm.organization_id, pm.parameter_revision)
              join parameter_drafts pd on (pd.organization_id, pd.id) = (pr.organization_id, pr.parameter_id)
             where pm.organization_id=? and pm.group_revision=? order by pm.ordinal
            """, rs -> {
                var r = new ParamRow(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3),
                    rs.getObject(4, UUID.class), rs.getInt(5));
                nextParams.put(r.parameterId(), r);
            }, org, nextId);
        var keys = new LinkedHashSet<UUID>();
        keys.addAll(nextParams.keySet());
        keys.addAll(prevParams.keySet());
        var paramDiffs = new ArrayList<ParameterDiff>();
        for (UUID pid : keys) {
            var before = prevParams.get(pid);
            var after = nextParams.get(pid);
            if (before == null) {
                paramDiffs.add(new ParameterDiff(pid, after.code(), after.label(), null, after.revId(), null, after.ordinal(), "ADDED"));
            } else if (after == null) {
                paramDiffs.add(new ParameterDiff(pid, before.code(), before.label(), before.revId(), null, before.ordinal(), null, "REMOVED"));
            } else if (!before.revId().equals(after.revId())) {
                paramDiffs.add(new ParameterDiff(pid, after.code(), after.label(), before.revId(), after.revId(), before.ordinal(), after.ordinal(), "REVISION_CHANGED"));
            } else if (before.ordinal() != after.ordinal()) {
                paramDiffs.add(new ParameterDiff(pid, after.code(), after.label(), before.revId(), after.revId(), before.ordinal(), after.ordinal(), "REORDERED"));
            } else {
                paramDiffs.add(new ParameterDiff(pid, after.code(), after.label(), before.revId(), after.revId(), before.ordinal(), after.ordinal(), "UNCHANGED"));
            }
        }
        return new ProfileDiff(tests, paramDiffs, presChanged);
    }

    public List<ComponentDiff> diff(UUID org, UUID groupId, long fromRevision, long toRevision) {
        var prev = loadMemberSnapshots(org, groupId, fromRevision);
        var next = loadMemberSnapshots(org, groupId, toRevision);
        var testIds = new LinkedHashSet<UUID>();
        prev.forEach(m -> testIds.add(m.testId()));
        next.forEach(m -> testIds.add(m.testId()));
        var meta = new HashMap<UUID, String[]>();
        if (!testIds.isEmpty()) {
            db.query("select id, code, name from tests where organization_id=? and id=any(?::uuid[])",
                rs -> { meta.put(rs.getObject(1, UUID.class), new String[]{rs.getString(2), rs.getString(3)}); },
                org, testIds.toArray(UUID[]::new));
        }
        var out = new ArrayList<ComponentDiff>();
        for (var d : PackageMasterRules.diffMembers(prev, next)) {
            var lbl = meta.getOrDefault(d.testId(), new String[]{"", ""});
            out.add(new ComponentDiff(d.testId(), lbl[0], lbl[1], d.previousRevision(),
                d.nextRevision(), d.previousOrdinal(), d.nextOrdinal(), d.change().name()));
        }
        return List.copyOf(out);
    }

    private List<PackageMasterRules.MemberSnapshot> loadMemberSnapshots(UUID org, UUID groupId, long revision) {
        var revIds = db.queryForList("""
            select id from composition_draft_revisions where organization_id=? and group_id=? and revision=?
            """, UUID.class, org, groupId, revision);
        if (revIds.isEmpty()) throw new CatalogConflict("PACKAGE_REVISION_NOT_FOUND");
        return db.query("""
            select d.test_id, m.definition_revision, m.ordinal
              from composition_draft_members m
              join clinical_draft_revisions d on (d.organization_id, d.id) = (m.organization_id, m.definition_revision)
             where m.organization_id=? and m.group_revision=? order by m.ordinal
            """, (rs, n) -> new PackageMasterRules.MemberSnapshot(
                rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getInt(3)),
            org, revIds.getFirst());
    }

    private static String plain(java.math.BigDecimal value) {
        return value == null ? null : value.toPlainString();
    }

    private static String escapeLike(String raw) {
        return raw.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
    }
}
