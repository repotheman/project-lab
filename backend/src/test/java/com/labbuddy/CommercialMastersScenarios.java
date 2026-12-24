package com.labbuddy;

import com.labbuddy.billing.dto.DiscountMasterData.*;
import com.labbuddy.billing.exception.BillingConflict;
import com.labbuddy.billing.repository.DiscountMasterStagingRepository;
import com.labbuddy.catalog.dto.PackageMasterData.*;
import com.labbuddy.catalog.dto.PriceMasterData.*;
import com.labbuddy.catalog.exception.CatalogConflict;
import com.labbuddy.catalog.repository.PackageMasterStagingRepository;
import com.labbuddy.catalog.repository.PriceMasterStagingRepository;
import com.labbuddy.shared.domain.OperationalPolicy;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.LockSupport;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import static org.junit.jupiter.api.Assertions.*;

/**
 * End-to-end PostgreSQL 18 integration, isolation, rollback, replay, audit, and concurrency suite
 * for V32 private Price, Discount, and Package Draft Masters.
 */
final class CommercialMastersScenarios {
    private CommercialMastersScenarios() {}

    static final List<String> V32_PRIVATE_TABLES = List.of(
        "commercial_staging_receipts"
    );

    static final List<String> V32_RUNTIME_DRAFT_TABLES = List.of(
        "price_draft_categories",
        "price_draft_list_meta",
        "discount_draft_definitions",
        "discount_draft_revisions",
        "discount_draft_eligible_branches",
        "discount_draft_restrictions",
        "discount_draft_restriction_revocations",
        "composition_draft_identities"
    );

    static void verify(JdbcTemplate db, JdbcTemplate fixtureOwner, UUID orgA) throws Exception {
        var ds = db.getDataSource();
        var priceRepo = new PriceMasterStagingRepository(ds);
        var pkgRepo = new PackageMasterStagingRepository(ds);
        var discRepo = new DiscountMasterStagingRepository(ds);

        // commercial_staging_receipts remains strictly lab_migrator-only.
        for (String table : V32_PRIVATE_TABLES) {
            for (String role : List.of("lab_runtime", "lab_identity", "lab_resolver")) {
                for (String priv : List.of("SELECT", "INSERT", "UPDATE", "DELETE")) {
                    assertFalse(Boolean.TRUE.equals(db.queryForObject(
                        "select has_table_privilege(?,?,?)", Boolean.class, role, table, priv)),
                        role + " must not have " + priv + " on " + table);
                }
            }
        }
        // V33 exposes draft tables to lab_runtime under forced ticket-bound RLS only (zero DELETE, zero identity/resolver).
        for (String table : V32_RUNTIME_DRAFT_TABLES) {
            assertFalse(Boolean.TRUE.equals(db.queryForObject(
                "select has_table_privilege('lab_runtime',?,'DELETE')", Boolean.class, table)),
                "lab_runtime must not have DELETE on " + table);
            for (String role : List.of("lab_identity", "lab_resolver")) {
                for (String priv : List.of("SELECT", "INSERT", "UPDATE", "DELETE")) {
                    assertFalse(Boolean.TRUE.equals(db.queryForObject(
                        "select has_table_privilege(?,?,?)", Boolean.class, role, table, priv)),
                        role + " must not have " + priv + " on " + table);
                }
            }
        }
        // History and restriction tables must never allow UPDATE by lab_runtime.
        for (String table : List.of("discount_draft_definitions", "discount_draft_revisions",
                "discount_draft_eligible_branches", "discount_draft_restrictions",
                "discount_draft_restriction_revocations")) {
            assertFalse(Boolean.TRUE.equals(db.queryForObject(
                "select has_table_privilege('lab_runtime',?,'UPDATE')", Boolean.class, table)),
                "lab_runtime must not have UPDATE on immutable table " + table);
        }

        UUID userA = db.queryForObject("select user_id from memberships where organization_id=? limit 1", UUID.class, orgA);
        UUID memberA = db.queryForObject("select id from memberships where organization_id=? limit 1", UUID.class, orgA);
        UUID branchA1 = db.queryForObject("select id from branches where organization_id=? limit 1", UUID.class, orgA);
        UUID branchA2 = db.queryForObject(
            "insert into branches(organization_id,name) values(?,'Synthetic South') returning id", UUID.class, orgA);
        db.update("insert into branch_memberships(organization_id,branch_id,membership_id) values(?,?,?)",
            orgA, branchA2, memberA);

        // Second isolated tenant with colliding codes.
        UUID orgB = db.queryForObject(
            "insert into organizations(name,hostname) values('Foreign Lab','foreign.invalid') returning id", UUID.class);
        UUID userB = db.queryForObject(
            "insert into users(password_hash) values('unused') returning id", UUID.class);
        UUID memberB = db.queryForObject(
            "insert into memberships(organization_id,user_id,login,display_name) values(?,?,'foreign','Foreign') returning id",
            UUID.class, orgB, userB);
        UUID branchB = db.queryForObject(
            "insert into branches(organization_id,name) values(?,'Foreign Site') returning id", UUID.class, orgB);
        db.update("insert into branch_memberships(organization_id,branch_id,membership_id) values(?,?,?)",
            orgB, branchB, memberB);

        // Seed synthetic inactive tests & clinical draft revisions in org A and org B.
        UUID deptA = db.queryForObject(
            "insert into departments(id,organization_id,code,name,created_by) values(gen_random_uuid(),?,'HEM','Synthetic Hem',?) returning id",
            UUID.class, orgA, userA);
        UUID testA1 = seedTest(db, orgA, deptA, "SYN_T1", "Synthetic Assay 1", userA);
        UUID testA2 = seedTest(db, orgA, deptA, "SYN_T2", "Synthetic Assay 2", userA);
        UUID testA3 = seedTest(db, orgA, deptA, "SYN_T3", "Synthetic Assay 3", userA);
        UUID revA1v1 = seedClinicalDraft(fixtureOwner, orgA, testA1, deptA, 1, "Synthetic Assay 1", userA);
        UUID revA1v2 = seedClinicalDraft(fixtureOwner, orgA, testA1, deptA, 2, "Synthetic Assay 1", userA);
        UUID revA2v1 = seedClinicalDraft(fixtureOwner, orgA, testA2, deptA, 1, "Synthetic Assay 2", userA);
        UUID revA3v1 = seedClinicalDraft(fixtureOwner, orgA, testA3, deptA, 1, "Synthetic Assay 3", userA);

        UUID deptB = db.queryForObject(
            "insert into departments(id,organization_id,code,name,created_by) values(gen_random_uuid(),?,'HEM','Foreign Hem',?) returning id",
            UUID.class, orgB, userB);
        UUID testB1 = seedTest(db, orgB, deptB, "SYN_T1", "Foreign Assay 1", userB);
        UUID revB1v1 = seedClinicalDraft(fixtureOwner, orgB, testB1, deptB, 1, "Foreign Assay 1", userB);

        // =========================================================================
        // 1. Package Master scenarios
        // =========================================================================
        UUID pkgCreateKey = UUID.randomUUID();
        var pkgInput = new CreatePackageInput(null, "PACKAGE", "syn_pkg", "Synthetic Bundle",
            "Fixture package", "Initial package draft", List.of(revA1v1, revA2v1));
        UUID pkgRev1 = pkgRepo.createPackage(orgA, userA, pkgCreateKey, pkgInput);
        // Exact replay returns same revision without duplicate row or audit.
        assertEquals(pkgRev1, pkgRepo.createPackage(orgA, userA, pkgCreateKey, pkgInput));
        // Reused key with different payload fails closed.
        assertThrows(CatalogConflict.class, () -> pkgRepo.createPackage(orgA, userA, pkgCreateKey,
            new CreatePackageInput(null, "PACKAGE", "SYN_OTHER", "Changed", null, "Changed", List.of(revA1v1))));
        // Duplicate code inside same org rejected.
        assertThrows(CatalogConflict.class, () -> pkgRepo.createPackage(orgA, userA, UUID.randomUUID(),
            new CreatePackageInput(null, "PACKAGE", "SYN_PKG", "Dup code", null, "Dup", List.of(revA3v1))));
        // Same code allowed in foreign org (tenant isolation).
        UUID foreignPkgRev1 = pkgRepo.createPackage(orgB, userB, UUID.randomUUID(),
            new CreatePackageInput(null, "PACKAGE", "SYN_PKG", "Foreign Bundle", null, "Foreign", List.of(revB1v1)));
        assertNotEquals(pkgRev1, foreignPkgRev1);

        // Duplicate test identity across two DIFFERENT clinical revisions rejected by app AND DB trigger!
        assertThrows(CatalogConflict.class, () -> pkgRepo.createPackage(orgA, userA, UUID.randomUUID(),
            new CreatePackageInput(null, "PACKAGE", "DUP_TEST", "Dup test rev", null, "Dup", List.of(revA1v1, revA1v2))));
        // Foreign clinical revision rejected.
        assertThrows(CatalogConflict.class, () -> pkgRepo.createPackage(orgA, userA, UUID.randomUUID(),
            new CreatePackageInput(null, "PACKAGE", "FOREIGN_MEM", "Bad", null, "Bad", List.of(revB1v1))));
        // DB trigger blocks duplicate test_id even on direct SQL insert inside a fresh revision tx.
        var tx = new TransactionTemplate(new DataSourceTransactionManager(ds));
        assertThrows(DuplicateKeyException.class, () -> tx.executeWithoutResult(status -> {
            UUID rawRev = db.queryForObject("""
                insert into composition_draft_revisions(organization_id,group_id,revision,kind,name,reason,created_by)
                values(?,gen_random_uuid(),1,'PACKAGE','Raw','Trigger check',?) returning id
                """, UUID.class, orgA, userA);
            db.update("insert into composition_draft_members values(?,?,0,?)", orgA, rawRev, revA1v1);
            db.update("insert into composition_draft_members values(?,?,1,?)", orgA, rawRev, revA1v2);
        }));

        // Revise package, verify history, diff, and overlap warnings.
        UUID pkgGroupId = db.queryForObject(
            "select group_id from composition_draft_revisions where id=?", UUID.class, pkgRev1);
        UUID pkgRev2 = pkgRepo.revisePackage(orgA, userA, UUID.randomUUID(), pkgGroupId,
            new RevisePackageInput(1, "Synthetic Bundle v2", "Upgrade T1 and swap T2->T3", List.of(revA1v2, revA3v1)));
        assertThrows(CatalogConflict.class, () -> pkgRepo.revisePackage(orgA, userA, UUID.randomUUID(), pkgGroupId,
            new RevisePackageInput(1, "Stale", "Should fail", List.of(revA3v1))));

        var pkgHistory = pkgRepo.history(orgA, pkgGroupId, 0, 10);
        assertEquals(2L, pkgHistory.total());
        assertEquals(pkgRev2, pkgHistory.items().getFirst().revisionId());
        assertEquals(pkgRev1, pkgHistory.items().getLast().revisionId());

        var pkgDiff = pkgRepo.diff(orgA, pkgGroupId, 1, 2);
        var diffByCode = new HashMap<String, String>();
        pkgDiff.forEach(d -> diffByCode.put(d.testCode(), d.change()));
        assertEquals("REVISION_CHANGED", diffByCode.get("SYN_T1"));
        assertEquals("ADDED", diffByCode.get("SYN_T3"));
        assertEquals("REMOVED", diffByCode.get("SYN_T2"));

        // Second overlapping package sharing SYN_T1 -> preview surfaces PACKAGE_OVERLAP & STANDALONE_OVERLAP.
        pkgRepo.createPackage(orgA, userA, UUID.randomUUID(),
            new CreatePackageInput(null, "PACKAGE", "SYN_PKG_2", "Overlap Bundle", null, "Overlap", List.of(revA1v2)));
        var pkgPreview = pkgRepo.preview(orgA, pkgRev2, List.of(revA3v1));
        assertTrue(pkgPreview.overlapFindings().stream().anyMatch(f ->
            "SYN_T1".equals(f.testCode()) && f.issues().contains("PACKAGE_OVERLAP")));
        assertTrue(pkgPreview.overlapFindings().stream().anyMatch(f ->
            "SYN_T3".equals(f.testCode()) && f.issues().contains("STANDALONE_OVERLAP")));
        // Foreign standalone test UUID must fail closed.
        assertThrows(CatalogConflict.class, () -> pkgRepo.preview(orgA, pkgRev2, List.of(revB1v1)));
        // Foreign org cannot read org A's package.
        assertEquals(0L, pkgRepo.search(orgB, "PACKAGE", true, "SYN_PKG_2", 0, 10, "-createdAt").total());

        // =========================================================================
        // 2. Price Master scenarios
        // =========================================================================
        Instant t0 = Instant.parse("2027-01-01T00:00:00Z");
        Instant t1 = Instant.parse("2027-03-01T00:00:00Z");
        Instant t2 = Instant.parse("2027-06-01T00:00:00Z");
        UUID catKey = UUID.randomUUID();
        UUID catA = priceRepo.createCategory(orgA, userA, catKey, new CategoryInput("CUSTOMER", "walk_in", "Synthetic Walk-in"));
        assertEquals(catA, priceRepo.createCategory(orgA, userA, catKey, new CategoryInput("CUSTOMER", "WALK_IN", "Synthetic Walk-in")));
        assertThrows(CatalogConflict.class, () -> priceRepo.createCategory(orgA, userA, UUID.randomUUID(),
            new CategoryInput("CUSTOMER", "WALK_IN", "Dup")));
        UUID catB = priceRepo.createCategory(orgB, userB, UUID.randomUUID(),
            new CategoryInput("CUSTOMER", "WALK_IN", "Foreign Walk-in"));
        assertNotEquals(catA, catB);

        UUID orgList = priceRepo.createSchedule(orgA, userA, UUID.randomUUID(),
            new ScheduleInput(null, "base_syn", "Synthetic Org Schedule", "Org baseline", null, "CUSTOMER", catA, "SYN"));
        UUID branchList = priceRepo.createSchedule(orgA, userA, UUID.randomUUID(),
            new ScheduleInput(null, "br1_syn", "Synthetic Branch 1 Override", "Branch 1", branchA1, "CUSTOMER", catA, "SYN"));
        UUID overlapList = priceRepo.createSchedule(orgA, userA, UUID.randomUUID(),
            new ScheduleInput(null, "dup_syn", "Overlapping Org Schedule", null, null, "CUSTOMER", catA, "SYN"));

        // Dry-run bulk preview before saving.
        var bulkInput1 = new BulkRevisionInput(0, "SYN", t0, t2, "Initial synthetic tariff",
            "CUSTOMER", catA, null, Set.of(branchA1),
            List.of(new TestAmount(revA1v2, "100.0050"), new TestAmount(revA2v1, "200.0000")),
            List.of(new PackageAmount(pkgRev2, "250.0000")));
        var preview = priceRepo.previewBulkRevision(orgA, orgList, bulkInput1);
        assertEquals(1L, preview.nextRevision());
        assertFalse(preview.overlapDetected());
        assertTrue(preview.rows().stream().allMatch(r -> "ADDED".equals(r.action())));

        UUID bulkKey1 = UUID.randomUUID();
        UUID orgPriceRev1 = priceRepo.appendBulkRevision(orgA, userA, bulkKey1, orgList, bulkInput1);
        // Exact replay succeeds; altered payload conflicts.
        assertEquals(orgPriceRev1, priceRepo.appendBulkRevision(orgA, userA, bulkKey1, orgList, bulkInput1));
        assertThrows(CatalogConflict.class, () -> priceRepo.appendBulkRevision(orgA, userA, bulkKey1, orgList,
            new BulkRevisionInput(0, "SYN", t0, t2, "Mutated", "CUSTOMER", catA, null, Set.of(branchA1),
                List.of(new TestAmount(revA1v2, "101.00")), List.of())));

        // Overlapping distinct org schedule rejected!
        assertThrows(CatalogConflict.class, () -> priceRepo.appendBulkRevision(orgA, userA, UUID.randomUUID(), overlapList,
            new BulkRevisionInput(0, "SYN", t1, null, "Overlaps orgList", "CUSTOMER", catA, null, Set.of(),
                List.of(new TestAmount(revA1v2, "99.00")), List.of())));

        // Atomic bulk rollback: valid item + foreign item -> zero rows added, zero audit, zero receipt!
        UUID rollbackKey = UUID.randomUUID();
        assertThrows(DataIntegrityViolationException.class, () -> priceRepo.appendBulkRevision(
            orgA, userA, rollbackKey, orgList,
            new BulkRevisionInput(1, "SYN", t0, t2, "Should rollback entirely", "CUSTOMER", catA, null, Set.of(branchA1),
                List.of(new TestAmount(revA1v2, "111.00"), new TestAmount(revB1v1, "222.00")), List.of())));
        assertEquals(1L, db.queryForObject("select max(revision) from price_draft_revisions where list_id=?", Long.class, orgList));
        assertEquals(0, db.queryForObject("select count(*) from commercial_staging_receipts where request_key=?", Integer.class, rollbackKey));

        // Branch override for eligible branch A1 (overrides T1 and package, inherits T2).
        UUID branchPriceRev1 = priceRepo.appendBulkRevision(orgA, userA, UUID.randomUUID(), branchList,
            new BulkRevisionInput(0, "SYN", t1, t2, "Site 1 synthetic override", "CUSTOMER", catA, orgPriceRev1, Set.of(),
                List.of(new TestAmount(revA1v2, "90.0025")),
                List.of(new PackageAmount(pkgRev2, "230.0000"))));

        // Inherited vs overridden projection check.
        var projection = priceRepo.inspectInheritedAndOverridden(orgA, branchA1, orgPriceRev1, branchPriceRev1, null, null);
        var byCode = new HashMap<String, InheritedEntryRow>();
        projection.forEach(r -> byCode.put(r.itemCode(), r));
        assertEquals("OVERRIDDEN", byCode.get("SYN_T1").inheritanceStatus());
        assertEquals(0, new BigDecimal("100.0050").compareTo(byCode.get("SYN_T1").organizationAmount()));
        assertEquals(0, new BigDecimal("90.0025").compareTo(byCode.get("SYN_T1").branchAmount()));
        assertEquals("INHERITED", byCode.get("SYN_T2").inheritanceStatus());
        assertNull(byCode.get("SYN_T2").branchAmount());
        assertEquals("OVERRIDDEN", byCode.get("SYN_PKG").inheritanceStatus());

        // Search filter by prefix works.
        assertEquals(1, priceRepo.inspectInheritedAndOverridden(orgA, branchA1, orgPriceRev1, branchPriceRev1, "SYN_T2", null).size());
        // Ineligible branch A2 rejected by DB trigger.
        UUID ineligibleList = priceRepo.createSchedule(orgA, userA, UUID.randomUUID(),
            new ScheduleInput(null, "br2_syn", "Ineligible Branch 2", null, branchA2, "CUSTOMER", catA, "SYN"));
        assertThrows(DataIntegrityViolationException.class, () -> priceRepo.appendBulkRevision(
            orgA, userA, UUID.randomUUID(), ineligibleList,
            new BulkRevisionInput(0, "SYN", t1, t2, "Ineligible", "CUSTOMER", catA, orgPriceRev1, Set.of(),
                List.of(new TestAmount(revA1v2, "80.00")), List.of())));

        // Package preview now shows the linked proposed draft prices (isDraftOnly = true)!
        var pricedPreview = pkgRepo.preview(orgA, pkgRev2, List.of());
        assertEquals(2, pricedPreview.proposedPrices().size());
        assertTrue(pricedPreview.proposedPrices().stream().allMatch(ProposedDraftPrice::isDraftOnly));

        // Foreign tenant sees zero org A schedules.
        assertEquals(0L, priceRepo.searchSchedules(orgB, null, false, null, null, null, null, null, 0, 10, "-createdAt").total());

        // =========================================================================
        // 3. Discount Master scenarios
        // =========================================================================
        UUID discCreateKey = UUID.randomUUID();
        UUID discDefId = UUID.randomUUID();
        UUID discOrgRev1 = discRepo.createDiscount(orgA, userA, discCreateKey, new CreateDiscountInput(
            discDefId, "syn_pct", "PERCENTAGE", "Synthetic Percent Discount", true,
            "20.00", "PERCENT", "TIGHTEN_ONLY", true, false, true,
            t0, t2, Set.of(branchA1), "Initial synthetic limit"));
        assertEquals(discOrgRev1, discRepo.createDiscount(orgA, userA, discCreateKey, new CreateDiscountInput(
            discDefId, "SYN_PCT", "PERCENTAGE", "Synthetic Percent Discount", true,
            "20.00", "PERCENT", "TIGHTEN_ONLY", true, false, true,
            t0, t2, Set.of(branchA1), "Initial synthetic limit")));
        // Locked fixed-amount discount rejects branch overrides.
        UUID lockedDef = UUID.randomUUID();
        UUID lockedRev = discRepo.createDiscount(orgA, userA, UUID.randomUUID(), new CreateDiscountInput(
            lockedDef, "SYN_LOCK", "FIXED_AMOUNT", "Synthetic Locked", true,
            "50.00", "SYN", "LOCKED", true, true, false,
            t0, null, Set.of(), "Locked policy"));
        assertThrows(BillingConflict.class, () -> discRepo.appendRevision(orgA, userA, UUID.randomUUID(), lockedDef,
            new ReviseDiscountInput(0, branchA1, lockedRev, "Illegal", true, "10.00", "SYN",
                "LOCKED", true, true, false, t0, null, Set.of(), "Should fail")));

        // Loosening under TIGHTEN_ONLY fails; tightening succeeds.
        assertThrows(BillingConflict.class, () -> discRepo.appendRevision(orgA, userA, UUID.randomUUID(), discDefId,
            new ReviseDiscountInput(0, branchA1, discOrgRev1, "Loosen", true, "25.00", "PERCENT",
                "LOCKED", true, false, true, t1, t2, Set.of(), "Too high")));
        UUID discBranchRev1 = discRepo.appendRevision(orgA, userA, UUID.randomUUID(), discDefId,
            new ReviseDiscountInput(0, branchA1, discOrgRev1, "Tighter Site 1", true, "12.50", "PERCENT",
                "LOCKED", true, true, true, t1, t2, Set.of(), "Tighter branch rule"));
        // Ineligible branch A2 fails.
        assertThrows(BillingConflict.class, () -> discRepo.appendRevision(orgA, userA, UUID.randomUUID(), discDefId,
            new ReviseDiscountInput(0, branchA2, discOrgRev1, "Ineligible", true, "10.00", "PERCENT",
                "LOCKED", true, true, true, t1, t2, Set.of(), "Ineligible")));

        // V33 BOUNDED_REPLACEMENT configurable org max_override_value ceiling (DB trigger defense-in-depth).
        UUID boundedDef = db.queryForObject("""
            insert into discount_draft_definitions(organization_id, code, kind, created_by)
            values(?, 'SYN_BOUND', 'FIXED_AMOUNT', ?) returning id
            """, UUID.class, orgA, userA);
        // Invalid ceiling below org max_value rejected by CHECK constraint.
        assertThrows(DataIntegrityViolationException.class, () -> db.update("""
            insert into discount_draft_revisions(organization_id, definition_id, kind, branch_id, revision,
                name, active, parent_revision, max_value, max_override_value, unit, override_mode,
                requires_reason, requires_approval_ref, allow_manual_entry, effective_from, effective_until,
                reason, created_by)
            values(?, ?, 'FIXED_AMOUNT', null, 1, 'Bad cap', true, null, 50.00, 40.00, 'SYN', 'BOUNDED_REPLACEMENT',
                true, false, true, ?, ?, 'Bad ceiling', ?)
            """, orgA, boundedDef, java.sql.Timestamp.from(t0), java.sql.Timestamp.from(t2), userA));
        UUID boundedParent = tx.execute(status -> {
            UUID revId = db.queryForObject("""
                insert into discount_draft_revisions(organization_id, definition_id, kind, branch_id, revision,
                    name, active, parent_revision, max_value, max_override_value, unit, override_mode,
                    requires_reason, requires_approval_ref, allow_manual_entry, effective_from, effective_until,
                    reason, created_by)
                values(?, ?, 'FIXED_AMOUNT', null, 1, 'Bounded org', true, null, 50.00, 150.00, 'SYN', 'BOUNDED_REPLACEMENT',
                    true, false, true, ?, ?, 'Org bounded cap', ?) returning id
                """, UUID.class, orgA, boundedDef, java.sql.Timestamp.from(t0), java.sql.Timestamp.from(t2), userA);
            db.update("insert into discount_draft_eligible_branches(organization_id, revision_id, branch_id) values(?,?,?)",
                orgA, revId, branchA1);
            return revId;
        });
        // Within ceiling (120 <= 150) succeeds; above ceiling (150.01 > 150) rejected by trigger!
        assertDoesNotThrow(() -> db.update("""
            insert into discount_draft_revisions(organization_id, definition_id, kind, branch_id, revision,
                name, active, parent_revision, max_value, max_override_value, unit, override_mode,
                requires_reason, requires_approval_ref, allow_manual_entry, effective_from, effective_until,
                reason, created_by)
            values(?, ?, 'FIXED_AMOUNT', ?, 1, 'Branch ok', true, ?, 120.00, null, 'SYN', 'LOCKED',
                true, false, true, ?, ?, 'Allowed override', ?)
            """, orgA, boundedDef, branchA1, boundedParent, java.sql.Timestamp.from(t1), java.sql.Timestamp.from(t2), userA));
        assertThrows(DataIntegrityViolationException.class, () -> db.update("""
            insert into discount_draft_revisions(organization_id, definition_id, kind, branch_id, revision,
                name, active, parent_revision, max_value, max_override_value, unit, override_mode,
                requires_reason, requires_approval_ref, allow_manual_entry, effective_from, effective_until,
                reason, created_by)
            values(?, ?, 'FIXED_AMOUNT', ?, 2, 'Branch too high', true, ?, 150.01, null, 'SYN', 'LOCKED',
                true, false, true, ?, ?, 'Exceeds cap', ?)
            """, orgA, boundedDef, branchA1, boundedParent, java.sql.Timestamp.from(t1), java.sql.Timestamp.from(t2), userA));

        // Employee-level restrictions (CEILING + incompatible unit rejection + revocation).
        assertThrows(IllegalArgumentException.class, () -> discRepo.addRestriction(orgA, userA, UUID.randomUUID(), discDefId,
            new AddRestrictionInput(memberA, branchA1, "discount.apply", "maxValue", "CEILING",
                "5.00", "SYN", null, t0, null, UUID.randomUUID(), "Bad unit")));
        UUID resId = discRepo.addRestriction(orgA, userA, UUID.randomUUID(), discDefId,
            new AddRestrictionInput(memberA, branchA1, "discount.apply", "maxValue", "CEILING",
                "5.00", "PERCENT", null, t0, null, UUID.randomUUID(), "Employee cap"));
        UUID futureResId = discRepo.addRestriction(orgA, userA, UUID.randomUUID(), discDefId,
            new AddRestrictionInput(memberA, null, "discount.apply", "requiredChecks", "ADD_CHECKS",
                null, null, Set.of("SUPERVISOR_REVIEW"), t2, null, UUID.randomUUID(), "Future check"));

        // Effective resolution at t1 (inside override window) -> min(12.50, 5.00) = 5.00 + nextRestrictionChange = t2!
        var effT1 = discRepo.previewEffective(orgA, discDefId, branchA1, discOrgRev1, discBranchRev1,
            memberA, "discount.apply", t1, t1);
        assertEquals("OVERRIDDEN", effT1.inheritanceStatus());
        assertEquals(0, new BigDecimal("5.00").compareTo(effT1.maxValue()));
        assertEquals(t2, effT1.nextRestrictionChange());
        assertEquals(1, effT1.appliedRestrictions().size());

        // Effective resolution at t0 (before override window) -> INHERITED from org, employee cap still applies!
        var effT0 = discRepo.previewEffective(orgA, discDefId, branchA1, discOrgRev1, discBranchRev1,
            memberA, "discount.apply", t0, t0);
        assertEquals("INHERITED", effT0.inheritanceStatus());
        assertEquals(0, new BigDecimal("5.00").compareTo(effT0.maxValue()));

        // Revoke ceiling restriction -> effective reverts to branch override (12.50)!
        Instant afterRevoke = Instant.now().plusSeconds(5);
        discRepo.revokeRestriction(orgA, userA, UUID.randomUUID(),
            new RevokeRestrictionInput(resId, UUID.randomUUID(), "Lifted synthetic cap"));
        assertThrows(BillingConflict.class, () -> discRepo.revokeRestriction(orgA, userA, UUID.randomUUID(),
            new RevokeRestrictionInput(resId, UUID.randomUUID(), "Already revoked")));
        var effRevoked = discRepo.previewEffective(orgA, discDefId, branchA1, discOrgRev1, discBranchRev1,
            memberA, "discount.apply", t1, afterRevoke);
        assertEquals(0, new BigDecimal("12.50").compareTo(effRevoked.maxValue()));
        assertTrue(effRevoked.appliedRestrictions().isEmpty());
        // Missing base outside org window fails closed.
        assertThrows(OperationalPolicy.Unavailable.class, () -> discRepo.previewEffective(
            orgA, discDefId, branchA1, discOrgRev1, discBranchRev1, memberA, "discount.apply", t2, t2));
        // Future restriction visible in listing (not deleted).
        assertTrue(discRepo.listRestrictions(orgA, discDefId, memberA).stream()
            .anyMatch(r -> r.id().equals(futureResId) && !r.revoked()));
        // Audit history present for org A and empty for foreign org B.
        assertTrue(discRepo.auditHistory(orgA, discDefId, 25).size() >= 4);
        assertTrue(discRepo.auditHistory(orgB, discDefId, 25).isEmpty());

        // =========================================================================
        // 4. Real PostgreSQL Concurrency Lock-Wait Check (two racing revisions)
        // =========================================================================
        var pid = new CompletableFuture<Integer>();
        try (var pool = Executors.newSingleThreadExecutor()) {
            var raceResult = tx.execute(status -> {
                db.queryForMap("select id from organizations where id=? for update", orgA);
                var waiter = pool.submit(() -> {
                    var innerTx = new TransactionTemplate(new DataSourceTransactionManager(ds));
                    return innerTx.execute(s -> {
                        db.execute("set local lock_timeout='10s'");
                        pid.complete(db.queryForObject("select pg_backend_pid()", Integer.class));
                        return pkgRepo.revisePackage(orgA, userA, UUID.randomUUID(), pkgGroupId,
                            new RevisePackageInput(2, "Waiter stale", "Should lose race", List.of(revA1v2)));
                    });
                });
                int waiterPid = pid.orTimeout(5, TimeUnit.SECONDS).join();
                long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
                while (!Boolean.TRUE.equals(db.queryForObject(
                        "select pg_backend_pid()=any(pg_blocking_pids(?))", Boolean.class, waiterPid))) {
                    assertTrue(System.nanoTime() < deadline && !waiter.isDone(),
                        "Concurrent package writer must block on organization row lock");
                    LockSupport.parkNanos(TimeUnit.MILLISECONDS.toNanos(10));
                }
                // Holder commits revision 3 while waiter is blocked.
                UUID winner = pkgRepo.revisePackage(orgA, userA, UUID.randomUUID(), pkgGroupId,
                    new RevisePackageInput(2, "Winner rev 3", "Wins lock", List.of(revA1v2, revA2v1)));
                assertNotNull(winner);
                return waiter;
            });
            var execEx = assertThrows(ExecutionException.class, () -> raceResult.get(10, TimeUnit.SECONDS));
            assertInstanceOf(CatalogConflict.class, execEx.getCause());
            assertEquals("COMPOSITION_STALE", ((CatalogConflict) execEx.getCause()).code());
        }
    }

    private static UUID seedTest(JdbcTemplate db, UUID org, UUID dept, String code, String name, UUID actor) {
        return db.queryForObject("""
            insert into tests(id,organization_id,code,name,department_id,active,created_by)
            values(gen_random_uuid(),?,?,?,?,false,?) returning id
            """, UUID.class, org, code, name, dept, actor);
    }

    private static UUID seedClinicalDraft(JdbcTemplate db, UUID org, UUID test, UUID dept,
                                          long rev, String name, UUID actor) {
        String def = String.format(
            "{\"name\":\"%s\",\"department\":\"%s\",\"parameters\":[],\"specimens\":[]}", name, dept);
        return db.queryForObject("""
            insert into clinical_draft_revisions(organization_id,test_id,revision,department_id,definition,reason,created_by)
            values(?,?,?,?,?::jsonb,'Synthetic fixture',?) returning id
            """, UUID.class, org, test, rev, dept, def, actor);
    }
}
