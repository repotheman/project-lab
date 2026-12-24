package com.labbuddy.catalog.repository;

import com.labbuddy.catalog.domain.DraftComposition;
import com.labbuddy.catalog.domain.PackageMasterRules;
import com.labbuddy.catalog.dto.PackageMasterData.*;
import com.labbuddy.catalog.exception.CatalogConflict;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.Timestamp;
import java.util.*;
import javax.sql.DataSource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.json.JsonMapper;

/**
 * Private staging repository for self-service Package and Profile Master workflows (V30/V31/V32).
 * Deliberately NOT a Spring bean and inaccessible to lab_runtime, lab_identity, and lab_resolver.
 * Linked proposed draft prices are read-only snapshots, never billable rates or allocations.
 */
public final class PackageMasterStagingRepository {
    private static final Set<String> ALLOWED_KINDS = Set.of("PACKAGE", "PROFILE");
    private static final Set<String> ALLOWED_SORTS = Set.of("createdAt", "-createdAt", "name", "-name", "code", "-code");

    private final JdbcTemplate db;
    private final TransactionTemplate tx;
    private final JsonMapper json = JsonMapper.builder().build();

    public PackageMasterStagingRepository(DataSource staging) {
        this.db = new JdbcTemplate(staging);
        this.tx = new TransactionTemplate(new DataSourceTransactionManager(staging));
    }

    public UUID createPackage(UUID org, UUID actor, UUID requestKey, CreatePackageInput input) {
        UUID groupId = input.groupId() == null ? UUID.randomUUID() : input.groupId();
        String kind = requireKind(input.kind());
        String code = PackageMasterRules.normalizeCode(input.code());
        if (!PackageMasterRules.validCode(code)) throw new IllegalArgumentException("Invalid package code");
        String name = PackageMasterRules.normalizeRequiredText(input.name(), PackageMasterRules.MAX_NAME);
        String desc = PackageMasterRules.normalizeOptionalText(input.description(), PackageMasterRules.MAX_DESCRIPTION);
        String reason = PackageMasterRules.normalizeRequiredText(input.reason(), PackageMasterRules.MAX_REASON);
        PackageMasterRules.validateMemberList(input.definitionRevisions());

        Map<String, Object> canonical = new LinkedHashMap<>();
        canonical.put("groupId", input.groupId() == null ? "" : input.groupId().toString());
        canonical.put("kind", kind);
        canonical.put("code", code);
        canonical.put("name", name);
        canonical.put("description", desc);
        canonical.put("reason", reason);
        canonical.put("definitionRevisions", input.definitionRevisions());
        String digest = sha256(canonical);

        return tx.execute(status -> {
            lockOrganizationAndActor(org, actor);
            UUID prior = checkReplay(org, actor, "PACKAGE_CREATE", requestKey, digest);
            if (prior != null) return prior;
            if (exists("select 1 from composition_draft_identities where organization_id=? and (code=? or group_id=?)",
                    org, code, groupId)
                    || exists("select 1 from composition_draft_revisions where organization_id=? and group_id=?",
                    org, groupId)) {
                throw new CatalogConflict("PACKAGE_CODE_EXISTS");
            }
            var components = resolveAndCheckDuplicates(org, input.definitionRevisions());
            db.update("""
                insert into composition_draft_identities(organization_id,group_id,kind,code,description,created_by)
                values(?,?,?,?,?,?)
                """, org, groupId, kind, code, desc, actor);
            UUID revId = insertRevision(org, actor, groupId, 1, kind, name, reason, components);
            audit(org, actor, "PACKAGE_DRAFT_CREATED", "composition_draft", revId,
                Map.of("groupId", groupId, "code", code, "kind", kind, "revision", 1,
                    "componentCount", components.size()));
            saveReplay(org, actor, "PACKAGE_CREATE", requestKey, digest, revId);
            return revId;
        });
    }

    public UUID revisePackage(UUID org, UUID actor, UUID requestKey, UUID groupId, RevisePackageInput input) {
        if (input.expectedRevision() < 0) throw new IllegalArgumentException("expectedRevision must be >= 0");
        String name = PackageMasterRules.normalizeRequiredText(input.name(), PackageMasterRules.MAX_NAME);
        String reason = PackageMasterRules.normalizeRequiredText(input.reason(), PackageMasterRules.MAX_REASON);
        PackageMasterRules.validateMemberList(input.definitionRevisions());

        Map<String, Object> canonical = new LinkedHashMap<>();
        canonical.put("groupId", groupId);
        canonical.put("expectedRevision", input.expectedRevision());
        canonical.put("name", name);
        canonical.put("reason", reason);
        canonical.put("definitionRevisions", input.definitionRevisions());
        String digest = sha256(canonical);

        return tx.execute(status -> {
            lockOrganizationAndActor(org, actor);
            UUID prior = checkReplay(org, actor, "PACKAGE_REVISE", requestKey, digest);
            if (prior != null) return prior;
            var idRows = db.queryForList("""
                select kind,code from composition_draft_identities where organization_id=? and group_id=?
                """, org, groupId);
            if (idRows.isEmpty()) throw new CatalogConflict("PACKAGE_NOT_FOUND");
            String kind = (String) idRows.getFirst().get("kind");
            String code = (String) idRows.getFirst().get("code");
            long latest = db.queryForObject("""
                select coalesce(max(revision),0) from composition_draft_revisions
                 where organization_id=? and group_id=?
                """, Long.class, org, groupId);
            if (latest != input.expectedRevision()) throw new CatalogConflict("COMPOSITION_STALE");
            var components = resolveAndCheckDuplicates(org, input.definitionRevisions());
            UUID revId = insertRevision(org, actor, groupId, latest + 1, kind, name, reason, components);
            db.update("""
                update composition_draft_identities set updated_at=clock_timestamp()
                 where organization_id=? and group_id=?
                """, org, groupId);
            audit(org, actor, "PACKAGE_DRAFT_REVISED", "composition_draft", revId,
                Map.of("groupId", groupId, "code", code, "kind", kind, "revision", latest + 1,
                    "componentCount", components.size()));
            saveReplay(org, actor, "PACKAGE_REVISE", requestKey, digest, revId);
            return revId;
        });
    }

    public UUID updateIdentity(UUID org, UUID actor, UUID requestKey, UUID groupId, UpdateIdentityInput input) {
        if (input.description() == null && input.active() == null) {
            throw new IllegalArgumentException("At least one field must be supplied");
        }
        String nextDesc = input.description() == null ? null
            : PackageMasterRules.normalizeOptionalText(input.description(), PackageMasterRules.MAX_DESCRIPTION);
        Map<String, Object> canonical = new LinkedHashMap<>();
        canonical.put("groupId", groupId);
        canonical.put("expectedVersion", input.expectedVersion());
        canonical.put("description", nextDesc);
        canonical.put("active", input.active());
        String digest = sha256(canonical);
        return tx.execute(status -> {
            lockOrganizationAndActor(org, actor);
            UUID prior = checkReplay(org, actor, "PACKAGE_IDENTITY_UPDATE", requestKey, digest);
            if (prior != null) return prior;
            var rows = db.queryForList("""
                select version,description,active from composition_draft_identities
                 where organization_id=? and group_id=? for update
                """, org, groupId);
            if (rows.isEmpty()) throw new CatalogConflict("PACKAGE_NOT_FOUND");
            long version = ((Number) rows.getFirst().get("version")).longValue();
            if (version != input.expectedVersion()) throw new CatalogConflict("PACKAGE_IDENTITY_STALE");
            String finalDesc = input.description() != null ? nextDesc : (String) rows.getFirst().get("description");
            boolean finalActive = input.active() != null ? input.active() : (Boolean) rows.getFirst().get("active");
            db.update("""
                update composition_draft_identities
                   set description=?, active=?, version=version+1, updated_at=clock_timestamp()
                 where organization_id=? and group_id=?
                """, finalDesc, finalActive, org, groupId);
            audit(org, actor, "PACKAGE_IDENTITY_UPDATED", "composition_identity", groupId,
                Map.of("previousVersion", version, "newVersion", version + 1, "active", finalActive));
            saveReplay(org, actor, "PACKAGE_IDENTITY_UPDATE", requestKey, digest, groupId);
            return groupId;
        });
    }

    public PackagePage<PackageSummary> search(UUID org, String kind, Boolean active, String q,
                                              int page, int size, String sort) {
        if (page < 0 || size < 1 || size > 100) throw new IllegalArgumentException("Invalid pagination");
        String order = sort == null || sort.isBlank() ? "-createdAt" : sort;
        if (!ALLOWED_SORTS.contains(order)) throw new IllegalArgumentException("Invalid sort: " + order);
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
        return tx.execute(status -> {
            long total = db.queryForObject("select count(*) from composition_draft_identities i where " + where,
                Long.class, params.toArray());
            var pageParams = new ArrayList<>(params);
            pageParams.add(size);
            pageParams.add((long) page * size);
            var items = db.query("""
                select i.group_id,i.kind,i.code,head.name,i.description,i.active,i.version,
                       coalesce(head.revision,0) as latest_revision,
                       head.id as latest_rev_id,
                       (select count(*)::int from composition_draft_members m
                         where m.organization_id=i.organization_id and m.group_revision=head.id) as member_count,
                       i.updated_at
                  from composition_draft_identities i
                  left join lateral (
                      select id,revision,name from composition_draft_revisions r
                       where r.organization_id=i.organization_id and r.group_id=i.group_id
                       order by r.revision desc limit 1
                  ) head on true
                 where """ + " " + where + " order by " + orderSql + " limit ? offset ?",
                (rs, n) -> new PackageSummary(
                    rs.getObject("group_id", UUID.class), rs.getString("kind"), rs.getString("code"),
                    rs.getString("name"), rs.getString("description"), rs.getBoolean("active"),
                    rs.getLong("version"), rs.getLong("latest_revision"), rs.getInt("member_count"),
                    rs.getObject("latest_rev_id", UUID.class), rs.getTimestamp("updated_at").toInstant()),
                pageParams.toArray());
            return new PackagePage<>(items, page, size, total);
        });
    }

    public PackagePage<PackageRevisionDetail> history(UUID org, UUID groupId, int page, int size) {
        if (page < 0 || size < 1 || size > 25) throw new IllegalArgumentException("Invalid pagination");
        return tx.execute(status -> {
            var idRows = db.queryForList("""
                select kind,code,description,active from composition_draft_identities
                 where organization_id=? and group_id=?
                """, org, groupId);
            if (idRows.isEmpty()) throw new CatalogConflict("PACKAGE_NOT_FOUND");
            long total = db.queryForObject("""
                select coalesce(max(revision),0) from composition_draft_revisions
                 where organization_id=? and group_id=?
                """, Long.class, org, groupId);
            var revIds = db.queryForList("""
                select id from composition_draft_revisions
                 where organization_id=? and group_id=?
                 order by revision desc limit ? offset ?
                """, UUID.class, org, groupId, size, (long) page * size);
            var items = new ArrayList<PackageRevisionDetail>(revIds.size());
            for (UUID revId : revIds) {
                items.add(loadPreviewInTx(org, revId, List.of()));
            }
            return new PackagePage<>(List.copyOf(items), page, size, total);
        });
    }

    /** Full configuration preview including member metadata, structural overlap warnings, and proposed draft prices. */
    public PackageRevisionDetail preview(UUID org, UUID revisionId, List<UUID> standaloneTestRevisions) {
        List<UUID> standalone = standaloneTestRevisions == null ? List.of() : standaloneTestRevisions;
        return tx.execute(status -> loadPreviewInTx(org, revisionId, standalone));
    }

    public List<ComponentDiffRow> diff(UUID org, UUID groupId, long fromRevision, long toRevision) {
        return tx.execute(status -> {
            var prev = loadMemberSnapshots(org, groupId, fromRevision);
            var next = loadMemberSnapshots(org, groupId, toRevision);
            var testIds = new LinkedHashSet<UUID>();
            prev.forEach(m -> testIds.add(m.testId()));
            next.forEach(m -> testIds.add(m.testId()));
            var meta = new HashMap<UUID, String[]>();
            if (!testIds.isEmpty()) {
                db.query("select id,code,name from tests where organization_id=? and id=any(?::uuid[])",
                    rs -> { meta.put(rs.getObject(1, UUID.class), new String[]{rs.getString(2), rs.getString(3)}); },
                    org, testIds.toArray(UUID[]::new));
            }
            var out = new ArrayList<ComponentDiffRow>();
            for (var d : PackageMasterRules.diffMembers(prev, next)) {
                var label = meta.getOrDefault(d.testId(), new String[]{"", ""});
                out.add(new ComponentDiffRow(d.testId(), label[0], label[1], d.previousRevision(),
                    d.nextRevision(), d.previousOrdinal(), d.nextOrdinal(), d.change().name()));
            }
            return List.copyOf(out);
        });
    }

    // ---- Internal helpers ----

    private PackageRevisionDetail loadPreviewInTx(UUID org, UUID revisionId, List<UUID> standaloneTestRevs) {
        var rows = db.queryForList("""
            select r.id,r.group_id,r.kind,r.name,r.revision,r.reason,r.created_by,r.created_at,
                   coalesce(i.code,'') as code,i.description,coalesce(i.active,true) as active
              from composition_draft_revisions r
              left join composition_draft_identities i
                on (i.organization_id,i.group_id)=(r.organization_id,r.group_id)
             where r.organization_id=? and r.id=?
            """, org, revisionId);
        if (rows.isEmpty()) throw new CatalogConflict("PACKAGE_NOT_FOUND");
        var head = rows.getFirst();
        UUID groupId = (UUID) head.get("group_id");
        String kind = (String) head.get("kind");

        var components = db.query("""
            select m.ordinal,d.test_id,t.code as test_code,t.name as test_name,
                   d.department_id,dep.name as dept_name,m.definition_revision,d.revision as clinical_rev,
                   jsonb_array_length(d.definition->'parameters') as param_count,
                   jsonb_array_length(d.definition->'specimens') as spec_count
              from composition_draft_members m
              join clinical_draft_revisions d
                on (d.organization_id,d.id)=(m.organization_id,m.definition_revision)
              join tests t on (t.organization_id,t.id)=(d.organization_id,d.test_id)
              join departments dep on (dep.organization_id,dep.id)=(d.organization_id,d.department_id)
             where m.organization_id=? and m.group_revision=?
             order by m.ordinal
            """, (rs, n) -> new ComponentDetail(
                rs.getInt("ordinal"), rs.getObject("test_id", UUID.class),
                rs.getString("test_code"), rs.getString("test_name"),
                rs.getObject("department_id", UUID.class), rs.getString("dept_name"),
                rs.getObject("definition_revision", UUID.class), rs.getLong("clinical_rev"),
                rs.getInt("param_count"), rs.getInt("spec_count")),
            org, revisionId);

        var proposedPrices = db.query("""
            select p.revision_id,r.list_id,coalesce(m.code,'') as list_code,
                   coalesce(m.name,'Unlabeled list') as list_name,
                   l.branch_id,r.category_kind,r.category_id,r.currency,p.amount,
                   r.effective_from,r.effective_until
              from price_draft_packages p
              join price_draft_revisions r on (r.organization_id,r.id)=(p.organization_id,p.revision_id)
              join price_draft_lists l on (l.organization_id,l.id)=(r.organization_id,r.list_id)
              left join price_draft_list_meta m on (m.organization_id,m.list_id)=(r.organization_id,r.list_id)
             where p.organization_id=? and p.package_revision=?
             order by r.effective_from desc, r.revision desc
            """, (rs, n) -> {
                Timestamp until = rs.getTimestamp("effective_until");
                return new ProposedDraftPrice(
                    rs.getObject("revision_id", UUID.class), rs.getObject("list_id", UUID.class),
                    rs.getString("list_code"), rs.getString("list_name"),
                    rs.getObject("branch_id", UUID.class), rs.getString("category_kind"),
                    rs.getObject("category_id", UUID.class), rs.getString("currency"),
                    rs.getBigDecimal("amount"), rs.getTimestamp("effective_from").toInstant(),
                    until == null ? null : until.toInstant(), true);
            }, org, revisionId);

        // Compute structural overlap warnings against other active PACKAGE latest revisions & standalone items.
        var overlaps = new ArrayList<OverlapFinding>();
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
                    select d.test_id,d.id,t.code from composition_draft_members m
                      join clinical_draft_revisions d on (d.organization_id,d.id)=(m.organization_id,m.definition_revision)
                      join tests t on (t.organization_id,t.id)=(d.organization_id,d.test_id)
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
                    select d.test_id,d.id,t.code from clinical_draft_revisions d
                      join tests t on (t.organization_id,t.id)=(d.organization_id,d.test_id)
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
            var thisTestIds = components.stream().map(ComponentDetail::testId).collect(java.util.stream.Collectors.toSet());
            for (var entry : findings.entrySet()) {
                if (!thisTestIds.contains(entry.getKey())) continue;
                var labels = new TreeSet<String>();
                entry.getValue().forEach(issue -> labels.add(issue.name()));
                overlaps.add(new OverlapFinding(entry.getKey(), testCodes.getOrDefault(entry.getKey(), ""), Set.copyOf(labels)));
            }
        }

        return new PackageRevisionDetail(
            revisionId, groupId, kind, (String) head.get("code"), (String) head.get("name"),
            (String) head.get("description"), (Boolean) head.get("active"),
            ((Number) head.get("revision")).longValue(), (String) head.get("reason"),
            (UUID) head.get("created_by"), ((Timestamp) head.get("created_at")).toInstant(),
            List.copyOf(components), List.copyOf(proposedPrices), List.copyOf(overlaps));
    }

    private List<PackageMasterRules.MemberSnapshot> loadMemberSnapshots(UUID org, UUID groupId, long revision) {
        var revIds = db.queryForList("""
            select id from composition_draft_revisions
             where organization_id=? and group_id=? and revision=?
            """, UUID.class, org, groupId, revision);
        if (revIds.isEmpty()) throw new CatalogConflict("PACKAGE_REVISION_NOT_FOUND");
        return db.query("""
            select d.test_id,m.definition_revision,m.ordinal
              from composition_draft_members m
              join clinical_draft_revisions d on (d.organization_id,d.id)=(m.organization_id,m.definition_revision)
             where m.organization_id=? and m.group_revision=?
             order by m.ordinal
            """, (rs, n) -> new PackageMasterRules.MemberSnapshot(
                rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getInt(3)),
            org, revIds.getFirst());
    }

    private List<DraftComposition.Component> resolveAndCheckDuplicates(UUID org, List<UUID> revisionIds) {
        var archive = new HashMap<UUID, DraftComposition.Component>();
        db.query("""
            select test_id,id from clinical_draft_revisions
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

    private UUID insertRevision(UUID org, UUID actor, UUID groupId, long revision, String kind,
                                String name, String reason, List<DraftComposition.Component> components) {
        UUID revId = db.queryForObject("""
            insert into composition_draft_revisions(organization_id,group_id,revision,kind,name,reason,created_by)
            values(?,?,?,?,?,?,?) returning id
            """, UUID.class, org, groupId, revision, kind, name, reason, actor);
        int ordinal = 0;
        for (var comp : components) {
            db.update("""
                insert into composition_draft_members(organization_id,group_revision,ordinal,definition_revision)
                values(?,?,?,?)
                """, org, revId, ordinal++, comp.revision());
        }
        return revId;
    }

    private void lockOrganizationAndActor(UUID org, UUID actor) {
        if (db.queryForList("select id from organizations where id=? and active for update", org).isEmpty())
            throw new CatalogConflict("COMPOSITION_SCOPE");
        if (!exists("select 1 from memberships where organization_id=? and user_id=? and active", org, actor))
            throw new CatalogConflict("COMPOSITION_ACTOR");
    }

    private UUID checkReplay(UUID org, UUID actor, String op, UUID key, String digest) {
        Objects.requireNonNull(key, "requestKey is required");
        var rows = db.queryForList("""
            select digest,entity_id from commercial_staging_receipts
             where organization_id=? and actor_id=? and operation=? and request_key=?
            """, org, actor, op, key);
        if (rows.isEmpty()) return null;
        if (!digest.equals(rows.getFirst().get("digest"))) throw new CatalogConflict("STAGING_REPLAY_CONFLICT");
        return (UUID) rows.getFirst().get("entity_id");
    }

    private void saveReplay(UUID org, UUID actor, String op, UUID key, String digest, UUID entityId) {
        db.update("""
            insert into commercial_staging_receipts(organization_id,actor_id,operation,request_key,digest,entity_id)
            values(?,?,?,?,?,?)
            """, org, actor, op, key, digest, entityId);
    }

    private void audit(UUID org, UUID actor, String action, String entityType, UUID entityId,
                       Map<String, ?> changes) {
        db.update("""
            insert into audit_events(organization_id,actor_kind,target_scope,system_principal,
                subject_user_id,action,entity_type,entity_id,correlation_id,changes)
            values(?,'SYSTEM','ORGANIZATION','package-master-staging',?,?,?,?,?,?::jsonb)
            """, org, actor, action, entityType, entityId, UUID.randomUUID(), json.writeValueAsString(changes));
    }

    private boolean exists(String sql, Object... args) {
        return !db.queryForList(sql, args).isEmpty();
    }

    private static String requireKind(String kind) {
        if (kind == null || !ALLOWED_KINDS.contains(kind))
            throw new IllegalArgumentException("Kind must be PACKAGE or PROFILE");
        return kind;
    }

    private static String escapeLike(String raw) {
        return raw.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
    }

    private String sha256(Object value) {
        try {
            byte[] bytes = json.writeValueAsString(value).getBytes(StandardCharsets.UTF_8);
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }
}
