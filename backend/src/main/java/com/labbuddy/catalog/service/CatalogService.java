package com.labbuddy.catalog.service;

import com.labbuddy.audit.service.AuditService;
import com.labbuddy.catalog.dto.request.*;
import com.labbuddy.catalog.dto.response.*;
import com.labbuddy.catalog.entity.Department;
import com.labbuddy.catalog.entity.TestDefinition;
import com.labbuddy.catalog.exception.CatalogConflict;
import com.labbuddy.catalog.repository.*;
import com.labbuddy.shared.service.IdempotencyService;
import com.labbuddy.shared.tenancy.SessionAccess;
import com.labbuddy.shared.tenancy.TenantTransactions;
import java.time.Clock;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;
import static com.labbuddy.catalog.domain.CatalogRules.*;

@Service
public class CatalogService {
    private final TenantTransactions tx;
    private final CatalogRepository queries;
    private final DepartmentJpaRepository departments;
    private final TestJpaRepository tests;
    private final ClinicalDraftRepository drafts;
    private final IdempotencyService replay;
    private final AuditService audit;
    private final JsonMapper json;
    private final Clock clock;

    CatalogService(TenantTransactions tx, CatalogRepository queries,
                   DepartmentJpaRepository departments, TestJpaRepository tests, ClinicalDraftRepository drafts,
                   IdempotencyService replay, AuditService audit, JsonMapper json, Clock clock) {
        this.tx = tx;
        this.queries = queries;
        this.departments = departments;
        this.tests = tests;
        this.drafts = drafts;
        this.replay = replay;
        this.audit = audit;
        this.json = json;
        this.clock = clock;
    }

    public CatalogPageResponse<DepartmentResponse> listDepartments(SessionAccess user, UUID rev,
                                                                   String q, Boolean active,
                                                                   int page, int size, String sort) {
        String order = validateSort(sort);
        if (order == null || !validPage(page, size) || (q != null && q.length() > 160)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        return tx.executeReadOrOrganization(user, rev, "catalog.read",
            s -> queries.searchDepartments(s.organization(), q, active, page, size, order));
    }

    public DepartmentResponse createDepartment(SessionAccess user, UUID rev, UUID key, CreateDepartmentRequest input) {
        String code = normalizeCode(input.code());
        String name = normalizeName(input.name());
        if (!validCode(code) || !validDepartmentName(name)) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT);
        }
        return tx.executeOrganization(user, rev, "catalog.manage", false, s -> {
            byte[] canonical = json.writeValueAsBytes(Map.of("code", code, "name", name));
            UUID id = replay.onceOrganization(s, "POST /catalog/departments", key, canonical, () -> {
                Department created = departments.saveAndFlush(
                    new Department(UUID.randomUUID(), s.organization(), code, name, s.actor(), clock.instant()));
                audit.append(s, "ORGANIZATION", "DEPARTMENT_CREATED", "department", created.getId(),
                    json.writeValueAsString(Map.of(
                        "scope", "ORGANIZATION", "branchId", s.branch().toString(),
                        "code", code, "active", true, "version", created.getVersion())));
                return created.getId();
            });
            return toResponse(departments.findByOrganizationIdAndId(s.organization(), id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND)));
        });
    }

    public DepartmentResponse updateDepartment(SessionAccess user, UUID rev, UUID key, UUID id,
                                               UpdateDepartmentRequest input) {
        if (input.name() == null && input.active() == null) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT);
        }
        String nextName = input.name() == null ? null : normalizeName(input.name());
        if (nextName != null && !validDepartmentName(nextName)) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT);
        }
        return tx.executeOrganization(user, rev, "catalog.manage", false, s -> {
            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("expectedVersion", input.expectedVersion());
            payload.put("name", nextName);
            payload.put("active", input.active());
            UUID resultId = replay.onceOrganization(s, "PATCH /catalog/departments/" + id, key,
                json.writeValueAsBytes(payload), () -> {
                    if (!queries.lockDepartmentForUpdate(s.organization(), id)) {
                        throw new ResponseStatusException(HttpStatus.NOT_FOUND);
                    }
                    Department current = departments.findByOrganizationIdAndId(s.organization(), id)
                        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
                    if (current.getVersion() != input.expectedVersion()) {
                        throw new ResponseStatusException(HttpStatus.CONFLICT);
                    }
                    boolean priorActive = current.isActive();
                    if (Boolean.FALSE.equals(input.active()) && queries.hasActiveTests(s.organization(), id)) {
                        throw new CatalogConflict("DEPARTMENT_HAS_ACTIVE_TESTS");
                    }
                    long priorVersion = current.getVersion();
                    current.update(nextName, input.active(), clock.instant());
                    Department saved = departments.saveAndFlush(current);
                    audit.append(s, "ORGANIZATION", "DEPARTMENT_UPDATED", "department", saved.getId(),
                        json.writeValueAsString(Map.of(
                            "scope", "ORGANIZATION", "branchId", s.branch().toString(),
                            "code", saved.getCode(),
                            "previousActive", priorActive, "active", saved.isActive(),
                            "previousVersion", priorVersion, "newVersion", saved.getVersion())));
                    return saved.getId();
                });
            return toResponse(departments.findByOrganizationIdAndId(s.organization(), resultId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND)));
        });
    }

    public CatalogPageResponse<TestResponse> listTests(SessionAccess user, UUID rev,
                                                       String q, UUID departmentId, Boolean active,
                                                       int page, int size, String sort) {
        String order = validateSort(sort);
        if (order == null || !validPage(page, size) || (q != null && q.length() > 160)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        return tx.executeReadOrOrganization(user, rev, "catalog.read",
            s -> queries.searchTests(s.organization(), q, departmentId, active, page, size, order));
    }

    public TestResponse createTest(SessionAccess user, UUID rev, UUID key, CreateTestRequest input) {
        String code = normalizeCode(input.code());
        String name = normalizeName(input.name());
        if (!validCode(code) || !validTestName(name)) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT);
        }
        return tx.executeOrganization(user, rev, "catalog.manage", false, s -> {
            byte[] canonical = json.writeValueAsBytes(Map.of(
                "code", code, "name", name, "departmentId", input.departmentId().toString()));
            UUID id = replay.onceOrganization(s, "POST /catalog/tests", key, canonical, () -> {
                var deptActive = queries.lockDepartmentForShare(s.organization(), input.departmentId());
                if (deptActive.isEmpty() || !deptActive.get()) {
                    throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT);
                }
                return insertTest(s,code,name,input.departmentId());
            });
            return toResponse(tests.findByOrganizationIdAndId(s.organization(), id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND)));
        });
    }

    private UUID insertTest(TenantTransactions.Scope s,String code,String name,UUID department) {
        TestDefinition created=tests.saveAndFlush(new TestDefinition(UUID.randomUUID(),s.organization(),
            code,name,department,s.actor(),clock.instant()));
        audit.append(s,"ORGANIZATION","TEST_CREATED","test",created.getId(),json.writeValueAsString(Map.of(
            "scope","ORGANIZATION","branchId",s.branch(),"code",code,"departmentId",department,
            "active",false,"version",created.getVersion())));
        return created.getId();
    }

    public TestResponse duplicateTest(SessionAccess user,UUID rev,UUID key,UUID source,DuplicateTestRequest input) {
        String code=normalizeCode(input.code()),name=normalizeName(input.name());
        if (!validCode(code) || !validTestName(name))
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT);
        return tx.executeOrganizationAll(user,rev,List.of("catalog.read","catalog.manage"),s->{
            UUID org=s.organization();
            var bytes=json.writeValueAsBytes(Map.of("source",source,"input",input));
            UUID id=replay.onceOrganization(s,"POST /catalog/tests/{id}/duplicate",key,bytes,()->{
                if (!drafts.lockTarget(org,source,input.departmentId()))
                    throw new ResponseStatusException(HttpStatus.NOT_FOUND);
                long latest=drafts.latest(org,source);
                if (latest!=input.expectedRevision()) throw new ResponseStatusException(HttpStatus.CONFLICT);
                UUID target=insertTest(s,code,name,input.departmentId());
                if (latest>0) {
                    var original=drafts.history(org,source,0,1).orElseThrow().items().getFirst();
                    var old=com.labbuddy.catalog.mapper.DraftMapper.definition(original.definition());
                    var copy=new com.labbuddy.catalog.domain.CatalogDraft.Definition(name,input.departmentId(),
                        old.parameters(),old.specimens(),old.turnaroundReviewNote(),old.timing(),old.shortName(),old.reportLabel());
                    UUID draft=drafts.append(org,target,s.actor(),1,"Copied from revision "+latest,copy);
                    try {
                        copy.compile(org,draft);
                    } catch (com.labbuddy.catalog.domain.FormulaPlan.Invalid invalid) {
                        throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
                    }
                    audit.append(s,"ORGANIZATION","CLINICAL_DRAFT_CREATED","clinical_draft",draft,json.writeValueAsString(
                        Map.of("scope","ORGANIZATION","testId",target,"revision",1,"sourceRevision",original.id())));
                }
                audit.append(s,"ORGANIZATION","TEST_DUPLICATED","test",target,json.writeValueAsString(
                    Map.of("scope","ORGANIZATION","sourceTest",source,"sourceRevision",latest)));
                return target;
            });
            return toResponse(tests.findByOrganizationIdAndId(org,id)
                .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND)));
        });
    }

    public TestResponse updateTest(SessionAccess user, UUID rev, UUID key, UUID id, UpdateTestRequest input) {
        if (input.name() == null && input.departmentId() == null && input.active() == null) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT);
        }
        String nextName = input.name() == null ? null : normalizeName(input.name());
        if (nextName != null && !validTestName(nextName)) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT);
        }
        return tx.executeOrganization(user, rev, "catalog.manage", false, s -> {
            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("expectedVersion", input.expectedVersion());
            payload.put("name", nextName);
            payload.put("departmentId", input.departmentId() == null ? null : input.departmentId().toString());
            payload.put("active", input.active());
            UUID resultId = replay.onceOrganization(s, "PATCH /catalog/tests/" + id, key,
                json.writeValueAsBytes(payload), () -> {
                    if (Boolean.TRUE.equals(input.active())) {
                        throw new CatalogConflict("CLINICAL_APPROVAL_REQUIRED");
                    }
                    UUID currentDept = queries.findTestDepartment(s.organization(), id)
                        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
                    // Lock departments in deterministic UUID order before locking the test row.
                    TreeSet<UUID> toLock = new TreeSet<>();
                    toLock.add(currentDept);
                    if (input.departmentId() != null) toLock.add(input.departmentId());
                    for (UUID deptId : toLock) {
                        var active = queries.lockDepartmentForShare(s.organization(), deptId);
                        if (deptId.equals(input.departmentId()) && (active.isEmpty() || !active.get())) {
                            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT);
                        }
                    }
                    if (queries.lockTestForUpdate(s.organization(), id).isEmpty()) {
                        throw new ResponseStatusException(HttpStatus.NOT_FOUND);
                    }
                    TestDefinition current = tests.findByOrganizationIdAndId(s.organization(), id)
                        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
                    if (current.getVersion() != input.expectedVersion()) {
                        throw new ResponseStatusException(HttpStatus.CONFLICT);
                    }
                    UUID priorDept = current.getDepartmentId();
                    long priorVersion = current.getVersion();
                    current.update(nextName, input.departmentId(), clock.instant());
                    TestDefinition saved = tests.saveAndFlush(current);
                    audit.append(s, "ORGANIZATION", "TEST_UPDATED", "test", saved.getId(),
                        json.writeValueAsString(Map.of(
                            "scope", "ORGANIZATION", "branchId", s.branch().toString(),
                            "code", saved.getCode(),
                            "previousDepartmentId", priorDept.toString(),
                            "departmentId", saved.getDepartmentId().toString(),
                            "active", false,
                            "previousVersion", priorVersion, "newVersion", saved.getVersion())));
                    return saved.getId();
                });
            return toResponse(tests.findByOrganizationIdAndId(s.organization(), resultId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND)));
        });
    }

    private static DepartmentResponse toResponse(Department d) {
        return new DepartmentResponse(d.getId(), d.getCode(), d.getName(), d.isActive(),
            d.getVersion(), d.getCreatedAt());
    }

    private static TestResponse toResponse(TestDefinition t) {
        return new TestResponse(t.getId(), t.getCode(), t.getName(), t.getDepartmentId(),
            t.isActive(), t.getVersion(), t.getCreatedAt());
    }
}
