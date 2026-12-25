package com.labbuddy.catalog.service;

import com.labbuddy.audit.service.AuditService;
import com.labbuddy.catalog.domain.TurnaroundSettingsRules;
import com.labbuddy.catalog.dto.request.TurnaroundSettingsRequest.*;
import com.labbuddy.catalog.dto.response.TurnaroundSettingsResponse.*;
import com.labbuddy.catalog.exception.CatalogConflict;
import com.labbuddy.catalog.repository.TurnaroundSettingsRepository;
import com.labbuddy.shared.service.IdempotencyService;
import com.labbuddy.shared.tenancy.SessionAccess;
import com.labbuddy.shared.tenancy.TenantTransactions;
import java.util.*;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

/** Application service for draft-only Turnaround Settings (Decision B: turnaround.read / turnaround.manage). */
@Service
public class TurnaroundSettingsService {
    private static final List<String> READ_ANY = List.of("turnaround.read", "turnaround.manage");
    private static final List<String> ORG_MANAGE = List.of("turnaround.read", "turnaround.manage");

    private final TenantTransactions tx;
    private final TurnaroundSettingsRepository repository;
    private final IdempotencyService replay;
    private final AuditService audit;
    private final JsonMapper json;

    TurnaroundSettingsService(TenantTransactions tx, TurnaroundSettingsRepository repository,
                              IdempotencyService replay, AuditService audit, JsonMapper json) {
        this.tx = tx;
        this.repository = repository;
        this.replay = replay;
        this.audit = audit;
        this.json = json;
    }

    public Workspace workspace(SessionAccess user, UUID rev, UUID branchId) {
        return tx.executeReadOrOrganizationAny(user, rev, READ_ANY, s -> {
            UUID selectedBranch = branchId == null ? s.branch() : branchId;
            boolean hasOrg = hasOrgReadOrManage(user, rev);
            if (!hasOrg && !s.branch().equals(selectedBranch)) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            }
            var orgHistory = repository.history(s.organization(), null, 25);
            var branchHistory = selectedBranch == null ? List.<Revision>of()
                : repository.history(s.organization(), selectedBranch, 25);
            Revision orgHead = orgHistory.isEmpty() ? null : orgHistory.getFirst();
            Revision brHead = branchHistory.isEmpty() ? null : branchHistory.getFirst();
            var orgTarget = orgHead == null ? null : new TurnaroundSettingsRules.Target(
                orgHead.startEvent(), orgHead.endEvent(), orgHead.minutes(), orgHead.hours(), orgHead.note());
            boolean overrideAllowed = orgHead != null && Boolean.TRUE.equals(orgHead.branchOverrideAllowed());
            var brTarget = (brHead == null || brHead.inherited() || !overrideAllowed) ? null
                : new TurnaroundSettingsRules.Target(
                    brHead.startEvent(), brHead.endEvent(), brHead.minutes(), brHead.hours(), brHead.note());
            var resolved = TurnaroundSettingsRules.resolveForTest(
                orgTarget, overrideAllowed, brTarget, null, null, null, null, null);
            var effective = new Effective(resolved.source().name(), selectedBranch, overrideAllowed,
                resolved.startEvent(), resolved.endEvent(), resolved.minutes(), resolved.hours(),
                resolved.note(), orgHead, brHead);

            var targets = repository.testTargets().stream().map(t -> {
                var rt = TurnaroundSettingsRules.resolveForTest(orgTarget, overrideAllowed, brTarget,
                    t.startEvent(), t.endEvent(), t.minutes(), t.hours(), t.note());
                return new TestTarget(t.testId(), t.testCode(), t.testName(), t.departmentName(),
                    t.draftRevisionId(), t.draftRevision(), rt.source().name(),
                    rt.startEvent(), rt.endEvent(), rt.minutes(), rt.hours(), rt.note());
            }).toList();

            var branches = repository.activeBranches();
            var auditEntries = repository.auditHistory(hasOrg ? branchId : s.branch(), 50);
            return new Workspace(TurnaroundSettingsRules.SUPPORTED_EVENTS, branches, effective,
                orgHistory, branchHistory, targets, auditEntries);
        });
    }

    public Revision saveOrganization(SessionAccess user, UUID rev, UUID key, SaveOrganization input) {
        TurnaroundSettingsRules.Target target;
        String reason;
        try {
            target = new TurnaroundSettingsRules.Target(input.startEvent(), input.endEvent(),
                input.minutes(), input.hours(), input.note());
            reason = TurnaroundSettingsRules.normalizeRequired(input.reason(), TurnaroundSettingsRules.MAX_REASON);
        } catch (IllegalArgumentException bad) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT);
        }
        return tx.executeOrganizationAll(user, rev, ORG_MANAGE, s -> {
            var bytes = json.writeValueAsBytes(input);
            UUID saved = replay.onceOrganization(s, "POST /catalog/turnaround-settings/organization", key, bytes, () -> {
                repository.lockDomain(s.organization());
                long latest = repository.latestRevision(s.organization(), null);
                if (latest != input.expectedRevision()) throw new CatalogConflict("TURNAROUND_STALE");
                UUID id = repository.insertOrganization(s.organization(), s.actor(), latest + 1,
                    input.branchOverrideAllowed(), target.startEvent(), target.endEvent(),
                    target.minutes(), target.hours(), target.note(), reason);
                audit.append(s, "ORGANIZATION", "TURNAROUND_ORG_SAVED", "turnaround_settings", id,
                    json.writeValueAsString(Map.of(
                        "revision", latest + 1,
                        "branchOverrideAllowed", input.branchOverrideAllowed(),
                        "startEvent", target.startEvent(),
                        "endEvent", target.endEvent(),
                        "duration", target.displayDuration())));
                return id;
            });
            return repository.find(s.organization(), saved).orElseThrow();
        });
    }

    public Revision saveBranchOverride(SessionAccess user, UUID rev, UUID key, SaveBranchOverride input) {
        TurnaroundSettingsRules.Target target;
        String reason;
        try {
            target = new TurnaroundSettingsRules.Target(input.startEvent(), input.endEvent(),
                input.minutes(), input.hours(), input.note());
            reason = TurnaroundSettingsRules.normalizeRequired(input.reason(), TurnaroundSettingsRules.MAX_REASON);
        } catch (IllegalArgumentException bad) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT);
        }
        return tx.executeReadOrOrganizationAny(user, rev, READ_ANY, s -> {
            if (!s.branch().equals(input.branchId()) || !tx.hasPermission(user, rev, "turnaround.manage", false)) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            }
            var bytes = json.writeValueAsBytes(input);
            try {
                UUID saved = replay.once(s, "POST /catalog/turnaround-settings/branch", key, bytes, () -> {
                    repository.lockDomain(s.organization());
                    long latest = repository.latestRevision(s.organization(), input.branchId());
                    if (latest != input.expectedRevision()) throw new CatalogConflict("TURNAROUND_STALE");
                    var requested = repository.find(s.organization(), input.parentRevisionId())
                        .orElseThrow(() -> new CatalogConflict("TURNAROUND_PARENT_NOT_FOUND"));
                    if (requested.branchId() != null) {
                        throw new CatalogConflict("TURNAROUND_PARENT_INVALID");
                    }
                    var currentOrg = repository.history(s.organization(), null, 1).stream().findFirst()
                        .orElseThrow(() -> new CatalogConflict("TURNAROUND_PARENT_NOT_FOUND"));
                    if (!Boolean.TRUE.equals(currentOrg.branchOverrideAllowed())) {
                        throw new CatalogConflict("TURNAROUND_OVERRIDE_NOT_ALLOWED");
                    }
                    if (!currentOrg.id().equals(requested.id())) {
                        throw new CatalogConflict("TURNAROUND_PARENT_STALE");
                    }
                    UUID id = repository.insertBranchOverride(s.organization(), s.actor(), input.branchId(),
                        latest + 1, currentOrg.id(), target.startEvent(), target.endEvent(),
                        target.minutes(), target.hours(), target.note(), reason);
                    audit.append(s, "BRANCH", "TURNAROUND_BRANCH_OVERRIDE_SAVED", "turnaround_settings", id,
                        json.writeValueAsString(Map.of(
                            "branchId", input.branchId().toString(),
                            "revision", latest + 1,
                            "parentRevisionId", currentOrg.id().toString(),
                            "startEvent", target.startEvent(),
                            "endEvent", target.endEvent(),
                            "duration", target.displayDuration())));
                    return id;
                });
                return repository.find(s.organization(), saved).orElseThrow();
            } catch (DataIntegrityViolationException denied) {
                String msg = denied.getMostSpecificCause().getMessage();
                if (msg != null) {
                    if (msg.contains("TURNAROUND_PARENT_STALE")) throw new CatalogConflict("TURNAROUND_PARENT_STALE");
                    if (msg.contains("TURNAROUND_PARENT_NOT_FOUND")) throw new CatalogConflict("TURNAROUND_PARENT_NOT_FOUND");
                    if (msg.contains("TURNAROUND_PARENT_INVALID")) throw new CatalogConflict("TURNAROUND_PARENT_INVALID");
                    if (msg.contains("TURNAROUND_OVERRIDE_NOT_ALLOWED")) throw new CatalogConflict("TURNAROUND_OVERRIDE_NOT_ALLOWED");
                    if (msg.contains("TURNAROUND_BRANCH_INACTIVE")) throw new CatalogConflict("TURNAROUND_BRANCH_INACTIVE");
                }
                throw denied;
            }
        });
    }

    public Revision restoreInheritance(SessionAccess user, UUID rev, UUID key, RestoreInheritance input) {
        String reason;
        try {
            reason = TurnaroundSettingsRules.normalizeRequired(input.reason(), TurnaroundSettingsRules.MAX_REASON);
        } catch (IllegalArgumentException bad) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT);
        }
        return tx.executeReadOrOrganizationAny(user, rev, READ_ANY, s -> {
            if (!s.branch().equals(input.branchId()) || !tx.hasPermission(user, rev, "turnaround.manage", false)) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            }
            var bytes = json.writeValueAsBytes(input);
            UUID saved = replay.once(s, "POST /catalog/turnaround-settings/branch/restore", key, bytes, () -> {
                repository.lockDomain(s.organization());
                long latest = repository.latestRevision(s.organization(), input.branchId());
                if (latest != input.expectedRevision()) throw new CatalogConflict("TURNAROUND_STALE");
                UUID id = repository.insertRestoreInheritance(s.organization(), s.actor(), input.branchId(),
                    latest + 1, reason);
                audit.append(s, "BRANCH", "TURNAROUND_BRANCH_INHERITANCE_RESTORED", "turnaround_settings", id,
                    json.writeValueAsString(Map.of("branchId", input.branchId().toString(), "revision", latest + 1)));
                return id;
            });
            return repository.find(s.organization(), saved).orElseThrow();
        });
    }

    public Comparison compare(SessionAccess user, UUID rev, UUID branchId, long fromRev, long toRev) {
        if (fromRev < 1 || toRev < 1) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return tx.executeReadOrOrganizationAny(user, rev, READ_ANY, s -> {
            if (branchId != null && !hasOrgReadOrManage(user, rev) && !s.branch().equals(branchId)) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            }
            var prev = repository.findByRevision(s.organization(), branchId, fromRev)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
            var next = repository.findByRevision(s.organization(), branchId, toRev)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
            var diffs = TurnaroundSettingsRules.compare(
                new TurnaroundSettingsRules.RevisionView(prev.inherited(), prev.branchOverrideAllowed(),
                    prev.startEvent(), prev.endEvent(), prev.minutes(), prev.hours(), prev.note()),
                new TurnaroundSettingsRules.RevisionView(next.inherited(), next.branchOverrideAllowed(),
                    next.startEvent(), next.endEvent(), next.minutes(), next.hours(), next.note()));
            return new Comparison(branchId, fromRev, toRev,
                diffs.stream().map(d -> new FieldChange(d.field(), d.previousValue(), d.nextValue(), d.change())).toList());
        });
    }

    private boolean hasOrgReadOrManage(SessionAccess user, UUID rev) {
        return tx.hasPermission(user, rev, "turnaround.read", true)
            || tx.hasPermission(user, rev, "turnaround.manage", true);
    }
}
