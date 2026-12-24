package com.labbuddy.identity.repository;

import com.labbuddy.identity.domain.AccessReview.*;
import com.labbuddy.identity.domain.AccessReview;
import com.labbuddy.identity.domain.AuthorityDecision.Operation;
import com.labbuddy.identity.domain.AuthorityDecision.Bounds;
import com.labbuddy.identity.domain.AuthorityDecision.Context;
import com.labbuddy.identity.domain.AuthorityDecision.Scope;
import com.labbuddy.identity.domain.AuthorityDecision.Tier;
import com.labbuddy.identity.domain.AuthorityDecision.Window;
import com.labbuddy.identity.domain.Delegation;
import com.labbuddy.identity.domain.Delegation.*;
import com.labbuddy.shared.config.AuthPolicy;
import com.labbuddy.shared.tenancy.SessionAccess;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/** Private staging only. Never register with the application datasource. */
public final class AccessReviewRepository {
    private final JdbcTemplate db;
    private final TransactionTemplate tx;
    private final AuthPolicy policy;
    public AccessReviewRepository(javax.sql.DataSource staging, AuthPolicy policy) {
        db=new JdbcTemplate(staging);
        tx=new TransactionTemplate(new DataSourceTransactionManager(staging));
        this.policy=java.util.Objects.requireNonNull(policy);
    }

    /** Preverified actors for the fixture rehearsal only. */
    public record Actor(UUID organization, UUID membership, UUID user, UUID branch) {}

    public record OwnerGrantRequest(String code, String reason, Instant reviewUntil, Instant grantUntil) {
        public OwnerGrantRequest {
            reason=java.util.Objects.requireNonNull(reason).strip();
            reviewUntil=reviewUntil.truncatedTo(ChronoUnit.MICROS);
            grantUntil=grantUntil.truncatedTo(ChronoUnit.MICROS);
            if (code==null || code.isBlank() || reason.isEmpty() || reason.codePointCount(0,reason.length())>500
                    || !grantUntil.isAfter(reviewUntil)) throw new IllegalArgumentException("Invalid staged owner grant");
        }
    }

    public record MandatedGrantRequest(UUID beneficiary, String code, String reason, Instant grantUntil) {
        public MandatedGrantRequest {
            Objects.requireNonNull(beneficiary);
            reason=Objects.requireNonNull(reason).strip();
            grantUntil=Objects.requireNonNull(grantUntil).truncatedTo(ChronoUnit.MICROS);
            if (code==null || code.isBlank() || reason.isEmpty() || reason.codePointCount(0,reason.length())>500)
                throw new IllegalArgumentException("Invalid staged branch grant");
        }
    }

    /** Opaque server-side preview for the one direct candidate rule this command can add. */
    public static final class MandatedGrantPreview {
        private final UUID id=UUID.randomUUID();
        private final VerifiedActor issuer;
        private final UUID branch;
        private final MandatedGrantRequest request;
        private final GrantAuthority authority;
        private final Instant issuedAt;

        private MandatedGrantPreview(VerifiedActor issuer, UUID branch, MandatedGrantRequest request,
                                     GrantAuthority authority, Instant issuedAt) {
            this.issuer=issuer;
            this.branch=branch;
            this.request=request;
            this.authority=authority;
            this.issuedAt=issuedAt;
        }

        public UUID branch() { return branch; }
        public MandatedGrantRequest request() { return request; }
    }

    private record GrantAuthority(UUID mandate, long version, UUID beneficiaryEnrollment) {}
    private record GrantAuthorization(GrantAuthority authority, Instant checkedAt) {}

    public MandatedGrantPreview previewMandatedBranchGrant(SessionAccess session, String host, MandatedGrantRequest request) {
        if (request==null) return null;
        return tx.execute(status -> {
            var actor=lockVerifiedActor(session,host);
            if (actor==null) return null;
            var decision=mandatedGrantAuthority(session,actor,request,null,null);
            if (decision==null || hasOverlappingCandidateGrant(actor.organization,session.branchId(),request,decision.checkedAt))
                return null;
            return new MandatedGrantPreview(actor,session.branchId(),request,decision.authority,decision.checkedAt);
        });
    }

    /** Check the exact preview again under lock before adding one private candidate rule. */
    public UUID applyMandatedBranchGrant(SessionAccess session, String host, UUID key, MandatedGrantPreview preview) {
        if (key==null || preview==null) return null;
        return tx.execute(status -> {
            var actor=lockVerifiedActor(session,host);
            if (actor==null || !actor.organization.equals(preview.issuer.organization)
                    || !actor.enrollment.equals(preview.issuer.enrollment) || !session.branchId().equals(preview.branch)) return null;
            var request=preview.request;
            var decision=mandatedGrantAuthority(session,actor,request,preview.issuedAt,preview.authority.mandate);
            if (decision==null || !preview.authority.equals(decision.authority)) return null;
            Instant at=decision.checkedAt;
            var authority=decision.authority;
            var prior=db.queryForList("""
                select request_key,rule_id,r.version,r.revoked_at is null and r.valid_until>? as active,preview_id
                from staged_mandated_grant_receipts p join employee_permission_rules r
                    on (r.organization_id,r.id)=(p.organization_id,p.rule_id)
                where p.organization_id=? and (request_key=? or preview_id=?)
                """,Timestamp.from(at),actor.organization,key,preview.id);
            if (!prior.isEmpty()) {
                var saved=prior.getFirst();
                return key.equals(saved.get("request_key")) && preview.id.equals(saved.get("preview_id"))
                    && Boolean.TRUE.equals(saved.get("active")) && Long.valueOf(0).equals(saved.get("version"))
                    ? (UUID)saved.get("rule_id"):null;
            }
            if (actor.version!=preview.issuer.version || !preview.issuer.freshAt(at)
                    || hasOverlappingCandidateGrant(actor.organization,preview.branch,request,at)) return null;
            UUID rule=db.queryForObject("""
                insert into employee_permission_rules(organization_id,membership_id,branch_id,code,effect,
                    valid_from,valid_until,change_id) values(?,?,?,?,'ALLOW',?,?,?) returning id
                """,UUID.class,actor.organization,request.beneficiary(),preview.branch,request.code(),
                Timestamp.from(at),Timestamp.from(request.grantUntil()),preview.id);
            db.update("""
                insert into staged_mandated_grant_receipts(organization_id,request_key,preview_id,rule_id,
                    mandate_id,issuer_enrollment_id,beneficiary_enrollment_id,reason) values(?,?,?,?,?,?,?,?)
                """,actor.organization,key,preview.id,rule,authority.mandate,actor.enrollment,
                authority.beneficiaryEnrollment,request.reason());
            db.update("""
                insert into audit_events(organization_id,branch_id,actor_kind,actor_id,target_scope,action,entity_type,
                    entity_id,correlation_id,changes) values(?,?,'EMPLOYEE',?,'BRANCH','MANDATED_GRANT_STAGED',
                    'employee_permission_rule',?,?,jsonb_build_object('mandateId',?::uuid,'beneficiaryId',?::uuid))
                """,actor.organization,preview.branch,session.userId(),rule,key,authority.mandate,request.beneficiary());
            new GovernanceCoverageRepository(db).requireContinuity(actor.organization);
            return rule;
        });
    }

    private GrantAuthorization mandatedGrantAuthority(SessionAccess session, VerifiedActor actor, MandatedGrantRequest request,
                                                      Instant start, UUID requiredMandate) {
        return mandatedGrantAuthority(session,actor,request,start,requiredMandate,false);
    }

    private GrantAuthorization mandatedGrantAuthority(SessionAccess session, VerifiedActor actor, MandatedGrantRequest request,
                                                      Instant start, UUID requiredMandate, boolean protectedReview) {
        var target=db.queryForList("""
            select e.id from memberships m join users u on u.id=m.user_id
            join branch_memberships bm on (bm.organization_id,bm.membership_id)=(m.organization_id,m.id)
            join governance_person_enrollments e on (e.organization_id,e.user_id)=(m.organization_id,m.user_id)
            where m.organization_id=? and m.id=? and bm.branch_id=? and m.active and u.active
              and e.revoked_at is null and e.enrolled_at<=clock_timestamp() and e.person_id<>?
            for share of m,u,bm
            """,UUID.class,actor.organization,request.beneficiary(),session.branchId(),actor.person);
        if (target.isEmpty()) return null;
        var tier=db.queryForList("""
            select r.risk_tier from authority_registry r
            where r.code=? and r.state='BASELINE' and r.candidate_branch_grant
              and (case when ? then r.risk_tier='R3' and not r.owner_request else r.risk_tier in ('R1','R2') end)
            for share
            """,String.class,request.code(),protectedReview);
        if (tier.isEmpty()) return null;
        var mandates=db.query("""
            select id,valid_from,valid_until,max_seconds,version from delegation_mandates
            where organization_id=? and administrator_id=? and target_id=? and branch_id=? and code=? and action='GRANT'
              and revoked_at is null and resource_id is null and ceiling is null
              and max_seconds is not null and isfinite(valid_from) and isfinite(valid_until)
              and (?::uuid is null or id=?) order by id for share
            """,(rs,i)->new StagedMandate(rs.getObject(1,UUID.class),rs.getTimestamp(2).toInstant(),
                rs.getTimestamp(3).toInstant(),Duration.ofSeconds(rs.getLong(4)),rs.getLong(5)),
            actor.organization,session.membershipId(),request.beneficiary(),session.branchId(),request.code(),
            requiredMandate,requiredMandate);
        Instant at=now();
        if (!actor.freshAt(at) || !at.isBefore(request.grantUntil())
                || !hasBranchManagementEntry(session,actor.organization,at)) return null;
        var scope=new Context(actor.organization,session.membershipId(),session.branchId(),at);
        var unrestricted=new Bounds(Set.of(),null);
        var op=new Operation(request.code(),Scope.BRANCH,Tier.valueOf(tier.getFirst()),true,false);
        var change=new Change(request.beneficiary(),session.branchId(),op,Action.GRANT,unrestricted,
            new Window(start==null?at:start,request.grantUntil()));
        for (var row:mandates) {
            var mandate=new Mandate(actor.organization,session.membershipId(),request.beneficiary(),session.branchId(),
                request.code(),Action.GRANT,unrestricted,new Window(row.from,row.until),row.maximumDuration);
            if (Delegation.coversDiff(scope,List.of(mandate),List.of(change)))
                return new GrantAuthorization(new GrantAuthority(row.id,row.version,target.getFirst()),at);
        }
        return null;
    }

    private record StagedMandate(UUID id, Instant from, Instant until, Duration maximumDuration, long version) {}

    private boolean hasOverlappingCandidateGrant(UUID org, UUID branch, MandatedGrantRequest request, Instant at) {
        return Boolean.TRUE.equals(db.queryForObject("""
            select exists(select from employee_permission_rules where organization_id=? and membership_id=?
              and branch_id=? and code=? and effect='ALLOW' and revoked_at is null
              and resource_id is null and ceiling is null and valid_from<?
              and (valid_until is null or valid_until>?))
            """,Boolean.class,org,request.beneficiary(),branch,request.code(),
            Timestamp.from(request.grantUntil()),Timestamp.from(at)));
    }

    private boolean hasBranchManagementEntry(SessionAccess session, UUID org, Instant at) {
        return hasBranchManagementEntry(org,session.userId(),session.membershipId(),session.branchId(),at);
    }

    private boolean hasBranchManagementEntry(UUID org, UUID user, UUID membership, UUID branch, Instant at) {
        return Boolean.TRUE.equals(db.queryForObject("""
            select exists(select from available_scopes(?,?,?) s
                where s.organization_id=? and 'employee.manage'=any(s.grants))
              and not exists(select from employee_permission_rules
                where organization_id=? and membership_id=? and (branch_id is null or branch_id=?)
                  and code='employee.manage' and effect in ('DENY','LIMIT') and revoked_at is null
                  and valid_from<=? and (valid_until is null or valid_until>?))
            """,Boolean.class,user,membership,branch,org,org,membership,branch,Timestamp.from(at),Timestamp.from(at)));
    }

    /** Intake is restricted to a new, bounded branch ALLOW requested by the verified sole owner. */
    public UUID submitVerifiedOwnerGrant(SessionAccess session, String host, UUID key, OwnerGrantRequest request) {
        if (key==null || request==null) return null;
        return tx.execute(status -> {
            VerifiedActor actor=lockVerifiedActor(session,host);
            if (actor==null) return null;
            var eligibility=db.query("""
                select r.risk_tier,g.version,g.policy_version
                from governance_config g cross join authority_registry r
                where g.organization_id=? and g.mode='SOLE_ADMIN' and g.sole_person=?
                  and r.code=? and r.state='BASELINE' and r.candidate_branch_grant and r.owner_request
                  and r.risk_tier in ('R1','R2') for share of g,r
                """,(rs,i)->new OwnerEligibility(rs.getString(1),rs.getLong(2),rs.getLong(3)),
                actor.organization,actor.person,request.code());
            Instant at=now();
            if (eligibility.isEmpty() || !actor.freshAt(at) || !at.isBefore(request.reviewUntil())) return null;
            var match=eligibility.getFirst();
            var prior=db.queryForList("select id from access_changes where organization_id=? and request_key=?",
                UUID.class,actor.organization,key);
            if (!prior.isEmpty()) {
                return db.queryForList("""
                    select id from owner_grant_previews where organization_id=? and id=?
                      and verified_enrollment_id=? and membership_id=? and user_id=? and branch_id=? and person=?
                      and security_epoch=? and authority_version=? and governance_version=? and policy_version=?
                      and code=? and tier=? and reason=? and review_until=? and grant_until=? and preview_until>?
                      and not exists(select from access_outcomes t where t.organization_id=owner_grant_previews.organization_id
                        and t.change_id=owner_grant_previews.id)
                    """,UUID.class,actor.organization,prior.getFirst(),actor.enrollment,session.membershipId(),session.userId(),
                    session.branchId(),actor.person,session.epoch(),actor.version,match.version,match.policyVersion,
                    request.code(),match.tier,request.reason(),Timestamp.from(request.reviewUntil()),
                    Timestamp.from(request.grantUntil()),Timestamp.from(at)).stream().findFirst().orElse(null);
            }
            Instant previewUntil=actor.mfaUntil.isBefore(request.reviewUntil())?actor.mfaUntil:request.reviewUntil();
            UUID preview=db.queryForObject("""
                insert into owner_grant_previews(organization_id,membership_id,user_id,person,branch_id,code,tier,
                    reason,authority_version,governance_version,policy_version,security_epoch,evidence_ref,verified_at,
                    mfa_until,preview_until,review_until,grant_until,verified_enrollment_id)
                values(?,?,?,?,?,?,?,?,?,?,?,?,gen_random_uuid(),?,?,?,?,?,?) returning id
                """,UUID.class,actor.organization,session.membershipId(),session.userId(),actor.person,session.branchId(),
                request.code(),match.tier,request.reason(),actor.version,match.version,match.policyVersion,session.epoch(),
                Timestamp.from(at),Timestamp.from(actor.mfaUntil),Timestamp.from(previewUntil),
                Timestamp.from(request.reviewUntil()),Timestamp.from(request.grantUntil()),actor.enrollment);
            return insertOwnerGrant(new Actor(actor.organization,session.membershipId(),session.userId(),session.branchId()),
                preview,key,Timestamp.from(at));
        });
    }

    private record OwnerEligibility(String tier, long version, long policyVersion) {}

    private record VerifiedActor(UUID organization, UUID person, UUID enrollment, long version,
                                  Instant verifiedAt, Instant mfaUntil, Instant activeUntil, Instant ticketUntil) {
        boolean freshAt(Instant now) {
            return !now.isBefore(verifiedAt) && now.isBefore(mfaUntil) && now.isBefore(activeUntil) &&
                now.isBefore(ticketUntil);
        }
    }

    private VerifiedActor lockVerifiedActor(SessionAccess session, String host) {
        if (session==null || host==null || session.locked() || session.membershipId()==null || session.branchId()==null)
            return null;
        // Match the ticket-before-organization order of the existing tenant verifier.
        var organizations=db.queryForList("""
            select organization_id from auth_tickets where id=? and hostname=? and revision=? and user_id=?
              and membership_id=? and branch_id=? and epoch=? and not locked for share
            """,UUID.class,session.ticket(),host,session.revision(),session.userId(),session.membershipId(),
            session.branchId(),session.epoch());
        if (organizations.isEmpty() || db.queryForList("""
            select id from users where id=? and active and security_epoch=? for share
            """,session.userId(),session.epoch()).isEmpty() || !lockOrganization(organizations.getFirst())) return null;
        if (!new GovernanceCoverageRepository(db).inspect(organizations.getFirst()).safe()) return null;
        return db.query("""
            select t.organization_id,e.person_id,e.id,t.authorization_version,t.totp_verified_at,
              t.last_activity,t.expires_at
            from auth_tickets t join users u on u.id=t.user_id
            join organizations o on o.id=t.organization_id
            join memberships m on (m.organization_id,m.id,m.user_id)=(t.organization_id,t.membership_id,t.user_id)
            join branches b on (b.organization_id,b.id)=(t.organization_id,t.branch_id)
            join branch_memberships bm on (bm.organization_id,bm.branch_id,bm.membership_id)
                =(t.organization_id,t.branch_id,t.membership_id)
            join governance_person_enrollments e on (e.organization_id,e.user_id)=(t.organization_id,t.user_id)
            where t.id=? and t.totp_verified_revision=t.revision and t.authorization_version=o.authorization_version
              and u.active and u.security_epoch=t.epoch and u.mfa_secret is not null and m.active and b.active
              and e.revoked_at is null and e.enrolled_at<=t.totp_verified_at
              and exists(select from available_scopes(t.user_id,t.membership_id,t.branch_id) s
                where s.organization_id=t.organization_id)
            for share of m,b,bm
            """,(rs,i)->{
                Instant verified=rs.getTimestamp(5).toInstant();
                return new VerifiedActor(rs.getObject(1,UUID.class),rs.getObject(2,UUID.class),rs.getObject(3,UUID.class),
                    rs.getLong(4),verified,verified.plusSeconds(policy.freshSeconds()),
                    rs.getTimestamp(6).toInstant().plusSeconds(policy.lockSeconds()),rs.getTimestamp(7).toInstant());
            },session.ticket()).stream().findFirst().orElse(null);
    }

    /** Consume the exact immutable preview, or return its still-authorized receipt on retry. */
    public UUID submitOwnerGrant(Actor actor, UUID preview, UUID key) {
        if (actor==null || preview==null || key==null) return null;
        return tx.execute(status -> {
            UUID org=actor.organization;
            if (!lockOrganization(org)) return null;
            var eligible=db.queryForList("""
                select p.id from owner_grant_previews p
                join organizations o on o.id=p.organization_id
                join governance_config g on g.organization_id=p.organization_id
                join authority_registry r on r.code=p.code
                join memberships m on (m.organization_id,m.id,m.user_id)=(p.organization_id,p.membership_id,p.user_id)
                join users u on u.id=m.user_id
                join branches b on (b.organization_id,b.id)=(p.organization_id,p.branch_id)
                join branch_memberships bm on (bm.organization_id,bm.branch_id,bm.membership_id)
                    =(p.organization_id,p.branch_id,p.membership_id)
                where p.organization_id=? and p.id=? and p.membership_id=? and p.user_id=? and p.branch_id=?
                  and p.verified_enrollment_id is null
                  and m.active and b.active and u.active and p.security_epoch=u.security_epoch
                  and o.authorization_version=p.authority_version and g.version=p.governance_version
                  and g.policy_version=p.policy_version and g.mode='SOLE_ADMIN' and g.sole_person=p.person
                  and r.state='BASELINE' and r.candidate_branch_grant and r.owner_request and r.risk_tier=p.tier
                for share of g,r,m,u,b,bm
                """,org,preview,actor.membership,actor.user,actor.branch);
            if (eligible.isEmpty()) return null;
            var at=Timestamp.from(now());
            if (db.queryForList("""
                select id from owner_grant_previews where organization_id=? and id=?
                  and verified_at<=? and mfa_until>? and preview_until>?
                """,org,preview,at,at,at).isEmpty()) return null;
            var prior=db.queryForList("""
                select id from access_changes where organization_id=? and (request_key=? or id=?)
                """,UUID.class,org,key,preview);
            if (!prior.isEmpty()) {
                return db.queryForList("""
                    select c.id from access_changes c join owner_grant_previews p
                      on (p.organization_id,p.id,p.evidence_ref)=(c.organization_id,c.id,c.verification_ref)
                    where c.organization_id=? and c.id=? and c.request_key=? and c.requester_id=?
                    """,UUID.class,org,preview,key,actor.membership).isEmpty()?null:preview;
            }
            return insertOwnerGrant(actor,preview,key,at);
        });
    }

    private UUID insertOwnerGrant(Actor actor, UUID preview, UUID key, Timestamp at) {
        UUID org=actor.organization;
        int inserted=db.update("""
            insert into access_changes(organization_id,id,request_key,requester_id,requester_person,
                beneficiary_id,beneficiary_person,branch_id,code,tier,owner_request,governance_version,
                policy_version,authority_version,reason,verification_ref,requested_at,expires_at,grant_until)
            select organization_id,id,?,membership_id,person,membership_id,person,branch_id,code,tier,true,
                governance_version,policy_version,authority_version,reason,evidence_ref,?,review_until,grant_until
            from owner_grant_previews where organization_id=? and id=?
            """,key,at,org,preview);
        if (inserted!=1) throw new IllegalStateException("Missing verified preview");
        db.update("""
            insert into audit_events(organization_id,branch_id,actor_kind,actor_id,target_scope,action,
                entity_type,entity_id,correlation_id)
            values(?,?,'EMPLOYEE',?,'BRANCH','ACCESS_REQUESTED','access_change',?,?)
            """,org,actor.branch,actor.user,preview,key);
        return preview;
    }

    /** Private staging only. A ticket and the reviewed source version are mandatory. */
    public UUID stageRoleChange(SessionAccess session, String host, UUID key, UUID role, long version,
                                Set<String> proposed, String reason) {
        if (key==null || role==null || proposed==null || reason==null || reason.isBlank() || reason.length()>500)
            return null;
        var codes=Set.copyOf(proposed);
        return tx.execute(status -> {
            var actor=lockVerifiedActor(session,host);
            if (actor==null || actor.version!=version) return null;
            UUID recorded=new StagedRoleRepository(db).stage(actor.organization,actor.enrollment,actor.person,
                session,key,role,version,codes,reason.strip(),actor::freshAt);
            if (recorded!=null) new GovernanceCoverageRepository(db).requireContinuity(actor.organization);
            return recorded;
        });
    }

    public record DraftRole(UUID id, long revision) {}

    /** Isolated immutable drafts. A new series always gets a server-generated identifier. */
    public DraftRole saveDraftRole(SessionAccess session, String host, UUID key, UUID draft, long expected,
                                   String name, Set<String> codes) {
        if (key==null || expected<0 || expected==Long.MAX_VALUE || (draft==null)!=(expected==0)
                || name==null || name.isBlank() || name.length()>120 || codes==null || codes.isEmpty()) return null;
        var ordered=codes.stream().sorted().toArray(String[]::new);
        return tx.execute(status->{
            var actor=lockVerifiedActor(session,host);
            if (actor==null) return null;
            var org=actor.organization;
            var allowed=db.queryForList("""
                select code from authority_registry where state='BASELINE' and risk_tier in ('R1','R2','R3','R4')
                order by code for share
                """,String.class);
            if (!allowed.containsAll(java.util.Arrays.asList(ordered))) return null;
            if (!new GovernanceCoverageRepository(db).requireContinuity(org)
                    .administratorMemberships().contains(session.membershipId())) return null;
            var at=now();
            if (!actor.freshAt(at) || !new StagedRoleRepository(db).managesEveryBranch(org,session,at)) return null;
            var retry=db.query("""
                select draft_id,revision from unbound_role_drafts
                where organization_id=? and request_key=? and actor_enrollment=?
                """,(rs,i)->new DraftRole(rs.getObject(1,UUID.class),rs.getLong(2)),org,key,actor.enrollment);
            if (!retry.isEmpty()) {
                var saved=retry.getFirst();
                if (saved.revision!=expected+1 || (draft!=null && !draft.equals(saved.id))) return null;
                return db.queryForObject("""
                    select name=? and codes=?::text[] from unbound_role_drafts where organization_id=? and request_key=?
                    """,Boolean.class,name.strip(),ordered,org,key)?saved:null;
            }
            UUID id=draft==null?UUID.randomUUID():draft;
            if (db.update("""
                insert into unbound_role_drafts(organization_id,draft_id,revision,request_key,actor_enrollment,
                  authority_version,name,codes)
                select ?,?,?,?,?,?,?,?::text[] where ?=(select coalesce(max(revision),0)
                  from unbound_role_drafts where organization_id=? and draft_id=?)
                and not exists(select from roles where organization_id=? and id=?)
                on conflict do nothing
                """,org,id,expected+1,key,actor.enrollment,actor.version,name.strip(),ordered,expected,org,id,org,id)!=1)
                return null;
            db.update("""
                insert into audit_events(organization_id,actor_kind,actor_id,target_scope,action,entity_type,entity_id,correlation_id)
                values(?,'EMPLOYEE',?,'ORGANIZATION','ROLE_DRAFT_SAVED','unbound_role_draft',?,?)
                """,org,session.userId(),id,key);
            return new DraftRole(id,expected+1);
        });
    }

    private boolean lockOrganization(UUID org) {
        return !db.queryForList("select id from organizations where id=? and active for update",org).isEmpty();
    }

    /** One atomic staging command. READY is never persisted or returned. */
    public State review(UUID org, UUID id, UUID reference) {
        return tx.execute(status -> {
            Proposal p=lock(org,id,false);
            if (p==null || reference==null) return null;
            Snapshot s=p.snapshot;
            var proofs=proofs(s,reference);
            var incoming=proofs.stream().filter(v->!v.recorded && reference.equals(v.reference)).findFirst();
            if (incoming.isEmpty()) return null;
            var prior=proofs.stream().filter(Proof::recorded).map(v->v.bind(p)).toList();
            Instant now=now();
            var vote=incoming.get();
            var result=AccessReview.evaluate(State.PENDING,s,p.current?s:null,now,prior,vote.bind(p));
            if (result==Result.INVALID) return null;
            State outcome=switch(result) {
                case READY -> State.APPLIED;
                case REJECTED -> State.REJECTED;
                case EXPIRED -> State.EXPIRED;
                case STALE -> State.STALE;
                case PENDING -> State.PENDING;
                default -> throw new IllegalStateException();
            };
            record(s,outcome==State.STALE || outcome==State.EXPIRED?null:vote,outcome.name(),now);
            return outcome;
        });
    }

    /** Opaque preview for a single R3 grant. It cannot be used by the ordinary direct writer. */
    public static final class ProtectedPreview {
        private final MandatedGrantPreview grant;
        private final Instant deadline;
        private final long epoch;
        private ProtectedPreview(MandatedGrantPreview grant, Instant deadline, long epoch) {
            this.grant=grant;
            this.deadline=deadline;
            this.epoch=epoch;
        }
        public MandatedGrantRequest request() { return grant.request; }
        public Instant reviewUntil() { return deadline; }
        public UUID branch() { return grant.branch; }
    }

    public ProtectedPreview previewProtectedGrant(SessionAccess session, String host, MandatedGrantRequest request,
                                                    Instant reviewUntil) {
        if (request==null || reviewUntil==null) return null;
        Instant deadline=reviewUntil.truncatedTo(ChronoUnit.MICROS);
        if (!deadline.isBefore(request.grantUntil())) return null;
        return tx.execute(status -> {
            var actor=lockVerifiedActor(session,host);
            if (actor==null) return null;
            var auth=mandatedGrantAuthority(session,actor,request,null,null,true);
            if (auth==null || !auth.checkedAt.isBefore(deadline)
                    || hasOverlappingCandidateGrant(actor.organization,session.branchId(),request,auth.checkedAt)) return null;
            return new ProtectedPreview(new MandatedGrantPreview(actor,session.branchId(),request,auth.authority,
                auth.checkedAt),deadline,session.epoch());
        });
    }

    public UUID submitProtectedGrant(SessionAccess session, String host, UUID key, ProtectedPreview preview) {
        if (key==null || preview==null) return null;
        return tx.execute(status -> {
            var actor=lockVerifiedActor(session,host);
            var grant=preview.grant;
            if (actor==null || session.epoch()!=preview.epoch || actor.version!=grant.issuer.version
                    || !actor.organization.equals(grant.issuer.organization)
                    || !actor.enrollment.equals(grant.issuer.enrollment) || !session.branchId().equals(grant.branch))
                return null;
            var req=grant.request;
            var auth=mandatedGrantAuthority(session,actor,req,grant.issuedAt,grant.authority.mandate,true);
            if (auth==null || !grant.authority.equals(auth.authority) || !auth.checkedAt.isBefore(preview.deadline)
                    || !grant.issuer.freshAt(auth.checkedAt)
                    || hasOverlappingCandidateGrant(actor.organization,grant.branch,req,auth.checkedAt)) return null;
            var org=actor.organization;
            var existing=db.queryForList("""
                select c.id from access_changes c where c.organization_id=? and (c.id=? or c.request_key=?)
                """,UUID.class,org,grant.id,key);
            if (!existing.isEmpty()) {
                return db.queryForList("""
                    select c.id from access_changes c join protected_grant_requests p
                      on (p.organization_id,p.change_id)=(c.organization_id,c.id)
                    where c.organization_id=? and c.id=? and c.request_key=? and p.issuer_enrollment=?
                    """,UUID.class,org,grant.id,key,actor.enrollment).isEmpty()?null:grant.id;
            }
            int count=db.update("""
                insert into access_changes(organization_id,id,request_key,requester_id,requester_person,
                  beneficiary_id,beneficiary_person,branch_id,code,tier,owner_request,governance_version,
                  policy_version,authority_version,reason,verification_ref,requested_at,expires_at,grant_until)
                select g.organization_id,?,?,?,?,?,e.person_id,?,?,'R3',false,g.version,g.policy_version,
                  ?,?,gen_random_uuid(),?,?,?
                from governance_config g join governance_person_enrollments e using(organization_id)
                where g.organization_id=? and e.id=? and e.revoked_at is null
                """,grant.id,key,session.membershipId(),actor.person,req.beneficiary(),grant.branch,req.code(),
                actor.version,req.reason(),Timestamp.from(auth.checkedAt),Timestamp.from(preview.deadline),
                Timestamp.from(req.grantUntil()),org,grant.authority.beneficiaryEnrollment);
            if (count!=1) throw new IllegalStateException("Missing protected proposal binding");
            if (db.update("""
                insert into protected_grant_requests(organization_id,change_id,mandate_id,mandate_version,
                  issuer_enrollment,recipient_enrollment,issuer_epoch,verified_at)
                select organization_id,?,id,version,?,?,?,? from delegation_mandates
                where organization_id=? and id=? and revoked_at is null
                """,grant.id,actor.enrollment,grant.authority.beneficiaryEnrollment,session.epoch(),
                Timestamp.from(actor.verifiedAt),org,grant.authority.mandate)!=1)
                throw new IllegalStateException("Missing protected mandate");
            db.update("""
                insert into audit_events(organization_id,branch_id,actor_kind,actor_id,target_scope,action,
                  entity_type,entity_id,correlation_id)
                values(?,?,'EMPLOYEE',?,'BRANCH','PROTECTED_GRANT_REQUESTED','access_change',?,?)
                """,org,grant.branch,session.userId(),grant.id,key);
            return grant.id;
        });
    }

    private record ProtectedBinding(UUID user, UUID requester, MandatedGrantRequest request, Instant mandateUntil) {}

    private ProtectedBinding lockProtectedBinding(Snapshot s) {
        var rows=db.query("""
            select m.user_id,c.requester_id,c.beneficiary_id,c.reason,c.grant_until,d.valid_until
            from protected_grant_requests p join access_changes c
              on (c.organization_id,c.id)=(p.organization_id,p.change_id)
            join delegation_mandates d on (d.organization_id,d.id,d.version)=(p.organization_id,p.mandate_id,p.mandate_version)
            join memberships m on (m.organization_id,m.id)=(c.organization_id,c.requester_id)
            join memberships b on (b.organization_id,b.id)=(c.organization_id,c.beneficiary_id)
            join users u on u.id=m.user_id
            join governance_person_enrollments a on (a.organization_id,a.id)=(p.organization_id,p.issuer_enrollment)
            join governance_person_enrollments e on (e.organization_id,e.id)=(p.organization_id,p.recipient_enrollment)
            where p.organization_id=? and p.change_id=? and u.security_epoch=p.issuer_epoch and u.mfa_secret is not null
              and a.user_id=m.user_id and a.person_id=c.requester_person and a.revoked_at is null
              and e.user_id=b.user_id and e.person_id=c.beneficiary_person and e.revoked_at is null
              and d.administrator_id=c.requester_id and d.target_id=c.beneficiary_id
              and d.code=c.code and d.branch_id=c.branch_id and d.action='GRANT' and d.revoked_at is null
              and d.valid_from<=c.requested_at and d.resource_id is null and d.ceiling is null
              and extract(epoch from c.grant_until-c.requested_at)<=d.max_seconds
            for share of d,a,e
            """,(rs,i)->new ProtectedBinding(rs.getObject(1,UUID.class),rs.getObject(2,UUID.class),
                new MandatedGrantRequest(rs.getObject(3,UUID.class),s.operation().code(),rs.getString(4),
                    rs.getTimestamp(5).toInstant()),rs.getTimestamp(6).toInstant()),s.organization(),s.change());
        return rows.size()==1?rows.getFirst():null;
    }

    /** Derive and consume one scoped reviewer proof inside the proposal transaction. */
    public State reviewVerifiedOwnerGrant(SessionAccess session, String host, UUID change, boolean approved) {
        return verifiedReview(session,host,change,approved,Request.ORDINARY_OWNER_GRANT);
    }

    public State reviewProtectedGrant(SessionAccess session, String host, UUID change, boolean approved) {
        return verifiedReview(session,host,change,approved,Request.PROTECTED);
    }

    private State verifiedReview(SessionAccess session, String host, UUID change, boolean approved, Request kind) {
        if (change==null) return null;
        return tx.execute(status -> {
            VerifiedActor actor=lockVerifiedActor(session,host);
            if (actor==null) return null;
            Proposal proposal=lock(actor.organization,change,true);
            if (proposal==null) return null;
            Snapshot snapshot=proposal.snapshot;
            boolean protectedGrant=kind==Request.PROTECTED;
            if (snapshot.category()!=kind || !snapshot.branch().equals(session.branchId())
                    || (protectedGrant && snapshot.operation().tier()!=Tier.R3)
                    || actor.person.equals(snapshot.requester()) || actor.person.equals(snapshot.beneficiary())) return null;
            var capacity=protectedGrant?Capacity.CUSTODIAN:Capacity.REVIEWER;
            var appointments=db.query("""
                select id,valid_until from governance_reviewers
                where organization_id=? and person=? and branch_id=? and code=? and capacity=?
                  and revoked_at is null and valid_from<=clock_timestamp() and valid_until>clock_timestamp()
                order by id for share
                """,(rs,i)->new Appointment(rs.getObject(1,UUID.class),rs.getTimestamp(2).toInstant()),
                actor.organization,actor.person,snapshot.branch(),snapshot.operation().code(),capacity.name());
            var previous=priorVerifiedProofs(snapshot);
            if (!previous.isEmpty() && !protectedGrant) return null;
            if (previous.stream().anyMatch(p->p.person.equals(actor.person))) return null;
            var binding=protectedGrant?lockProtectedBinding(snapshot):null;
            Instant at=now();
            if (appointments.size()!=1 || !actor.freshAt(at) || at.isBefore(proposal.requested)) return null;
            var appointment=appointments.getFirst();
            if (!at.isBefore(appointment.until)) return null;
            UUID reference=UUID.randomUUID();
            var authority=new Authority(actor.organization,actor.person,snapshot.branch(),snapshot.operation().code(),
                kind,capacity,appointment.until);
            var vote=new Proof(reference,actor.person,approved,at,actor.mfaUntil,authority,false);
            boolean current=proposal.current && (!protectedGrant || (binding!=null && at.isBefore(binding.mandateUntil)
                && hasBranchManagementEntry(actor.organization,binding.user,binding.requester,snapshot.branch(),at)
                && !hasOverlappingCandidateGrant(actor.organization,snapshot.branch(),binding.request,at)))
                && previous.stream().allMatch(p->p.authority!=null && at.isBefore(p.mfaUntil)
                    && at.isBefore(p.authority.validUntil()));
            Result result=AccessReview.evaluate(State.PENDING,snapshot,current?snapshot:null,at,
                previous.stream().map(p->p.bind(proposal)).toList(),vote.bind(proposal));
            if (result==Result.EXPIRED || result==Result.STALE) {
                var outcome=result==Result.EXPIRED?State.EXPIRED:State.STALE;
                record(snapshot,null,outcome.name(),at);
                return outcome;
            }
            if (result==Result.INVALID || (result==Result.PENDING && !protectedGrant)) return null;
            var outcome=result==Result.READY?State.APPLIED:result==Result.PENDING?State.PENDING:State.REJECTED;
            db.update("""
                insert into access_review_evidence(organization_id,change_id,reviewer_id,person,approved,
                    evidence_ref,verified_at,mfa_until,verified_enrollment_id,reviewer_epoch) values(?,?,?,?,?,?,?,?,?,?)
                """,actor.organization,change,appointment.id,actor.person,approved,reference,Timestamp.from(at),
                Timestamp.from(actor.mfaUntil),actor.enrollment,session.epoch());
            db.update("""
                insert into audit_events(organization_id,branch_id,actor_kind,actor_id,target_scope,action,
                    entity_type,entity_id,correlation_id)
                values(?,?,'EMPLOYEE',?,'BRANCH','ACCESS_REVIEW_DECIDED','access_change',?,?)
                """,actor.organization,snapshot.branch(),session.userId(),change,reference);
            record(snapshot,vote,outcome.name(),at);
            if (outcome==State.APPLIED) new GovernanceCoverageRepository(db).requireContinuity(actor.organization);
            return outcome;
        });
    }

    /** Retain invalidated votes in the projection so they cannot disappear from the quorum. */
    private List<Proof> priorVerifiedProofs(Snapshot s) {
        return db.query("""
            select e.evidence_ref,e.person,e.approved,e.verified_at,e.mfa_until,r.valid_until,
                (r.revoked_at is null and r.valid_from<=e.verified_at and r.capacity='CUSTODIAN'
                 and r.code=? and r.branch_id=? and exists (
                    select from governance_person_enrollments g
                    join users u on u.id=g.user_id
                    join memberships m on (m.organization_id,m.user_id)=(g.organization_id,g.user_id)
                    join branch_memberships b on (b.organization_id,b.membership_id)=(m.organization_id,m.id)
                    where g.organization_id=e.organization_id and g.id=e.verified_enrollment_id
                      and g.person_id=e.person and g.enrolled_at<=e.verified_at and g.revoked_at is null
                      and u.active and u.security_epoch=e.reviewer_epoch and u.mfa_secret is not null
                      and m.active and b.branch_id=r.branch_id
                      and exists(select from available_scopes(u.id,m.id,b.branch_id) x
                          where x.organization_id=g.organization_id)
                    for share of u,m,b)) as eligible
            from access_approvals a
            join access_review_evidence e on e.evidence_ref=a.evidence_ref
            join governance_reviewers r on (r.organization_id,r.id,r.person)=(e.organization_id,e.reviewer_id,e.person)
            where a.organization_id=? and a.change_id=? order by r.id for share of r
            """,(rs,i)->{
                UUID person=rs.getObject("person",UUID.class);
                var authority=rs.getBoolean("eligible")?new Authority(s.organization(),person,s.branch(),
                    s.operation().code(),Request.PROTECTED,Capacity.CUSTODIAN,rs.getTimestamp("valid_until").toInstant()):null;
                return new Proof(rs.getObject("evidence_ref",UUID.class),person,rs.getBoolean("approved"),
                    rs.getTimestamp("verified_at").toInstant(),rs.getTimestamp("mfa_until").toInstant(),authority,true);
            },s.operation().code(),s.branch(),s.organization(),s.change());
    }

    private record Appointment(UUID id, Instant until) {}

    private record Proposal(Snapshot snapshot, boolean current, Instant requested) {}
    private record Proof(UUID reference, UUID person, boolean approved,
                        Instant verified, Instant mfaUntil, Authority authority, boolean recorded) {
        public Evidence bind(Proposal p) {
            if (verified.isBefore(p.requested)) return null;
            return new Evidence(p.snapshot,person,approved,verified,mfaUntil,authority);
        }
    }

    private Proposal lock(UUID org, UUID id, boolean verifiedPath) {
        if (!lockOrganization(org)) return null;
        if (db.queryForList("""
                select id from access_changes where organization_id=? and id=? for update
                """,org,id).isEmpty()) return null;
        var rows=db.query("""
            select c.*, g.mode,g.sole_person,
              (c.governance_version=g.version and c.policy_version=g.policy_version
               and c.authority_version=o.authorization_version and r.state='BASELINE'
               and r.candidate_branch_grant and c.tier=r.risk_tier and c.owner_request=r.owner_request
               and b.active and m.active and u.active and a.active and v.active
               and (c.requester_person<>c.beneficiary_person or exists(
                   select from owner_grant_previews p where p.organization_id=c.organization_id
                     and p.id=c.id and p.membership_id=c.requester_id and p.membership_id=c.beneficiary_id
                     and p.evidence_ref=c.verification_ref and p.security_epoch=v.security_epoch
                     and p.user_id=v.id and p.person=c.requester_person and p.branch_id=c.branch_id
                     and p.code=c.code and p.tier=c.tier and p.reason=c.reason
                     and p.review_until=c.expires_at and p.grant_until=c.grant_until
                     and p.authority_version=c.authority_version and p.policy_version=c.policy_version
                     and p.governance_version=c.governance_version and p.verified_at<=c.requested_at
                     and c.requested_at<least(p.mfa_until,p.preview_until)
                     and (p.verified_enrollment_id is null or exists(
                         select from governance_person_enrollments e where e.organization_id=p.organization_id
                           and e.id=p.verified_enrollment_id and e.user_id=p.user_id and e.person_id=p.person
                           and e.revoked_at is null))))
               and exists(select from branch_memberships bm where bm.organization_id=c.organization_id
                   and bm.branch_id=c.branch_id and bm.membership_id=c.beneficiary_id)
               and not exists(select from employee_permission_rules e where e.organization_id=c.organization_id
                   and e.change_id=c.id)) as still_current
            from access_changes c join governance_config g using(organization_id)
            join organizations o on o.id=c.organization_id
            join authority_registry r on r.code=c.code
            join branches b on (b.organization_id,b.id)=(c.organization_id,c.branch_id)
            join memberships m on (m.organization_id,m.id)=(c.organization_id,c.beneficiary_id)
            join users u on u.id=m.user_id
            join memberships a on (a.organization_id,a.id)=(c.organization_id,c.requester_id)
            join users v on v.id=a.user_id
            where c.organization_id=? and c.id=? and not exists
              (select from access_outcomes t where t.organization_id=c.organization_id and t.change_id=c.id)
              and (exists(select from owner_grant_previews p where p.organization_id=c.organization_id
                  and p.id=c.id and p.verified_enrollment_id is not null)
                or exists(select from protected_grant_requests pr where pr.organization_id=c.organization_id
                  and pr.change_id=c.id))=?
            for share of g,r,b,m,u,a,v
            """,(rs,n)->{
                var operation=new Operation(rs.getString("code"),Scope.BRANCH,Tier.valueOf(rs.getString("tier")),
                    true,rs.getBoolean("owner_request"));
                UUID requester=rs.getObject("requester_person",UUID.class);
                UUID target=rs.getObject("beneficiary_person",UUID.class);
                // ID identifies one immutable typed diff, including its exact grant end and reason.
                var snapshot=new Snapshot(org,id,requester,target,rs.getObject("branch_id",UUID.class),operation,
                    requester.equals(target)?Request.ORDINARY_OWNER_GRANT:Request.PROTECTED,
                    Mode.valueOf(rs.getString("mode")),rs.getObject("sole_person",UUID.class),
                    rs.getLong("authority_version"),rs.getLong("policy_version"),0,id.toString(),
                    rs.getTimestamp("expires_at").toInstant());
                return new Proposal(snapshot,rs.getBoolean("still_current"),rs.getTimestamp("requested_at").toInstant());
            },org,id,verifiedPath);
        return rows.isEmpty()?null:rows.getFirst();
    }

    private List<Proof> proofs(Snapshot s, UUID ref) {
        return db.query("""
            select e.*,r.capacity,r.code,r.branch_id,r.valid_until,r.valid_from,r.revoked_at,
              a.evidence_ref is not null as recorded
            from access_review_evidence e
            join governance_reviewers r on (r.organization_id,r.id,r.person)=(e.organization_id,e.reviewer_id,e.person)
            left join access_approvals a on a.evidence_ref=e.evidence_ref
            where e.organization_id=? and e.change_id=? and (a.evidence_ref is not null or e.evidence_ref=?)
              and e.verified_enrollment_id is null
            order by r.id for share of r
            """,(rs,n)->{
                UUID person=rs.getObject("person",UUID.class);
                Instant verified=rs.getTimestamp("verified_at").toInstant();
                var cap=Capacity.valueOf(rs.getString("capacity"));
                var authority=rs.getObject("revoked_at")!=null || verified.isBefore(rs.getTimestamp("valid_from").toInstant())
                    ? null : new Authority(s.organization(),person,rs.getObject("branch_id",UUID.class),rs.getString("code"),
                        cap==Capacity.CUSTODIAN?Request.PROTECTED:Request.ORDINARY_OWNER_GRANT,cap,
                        rs.getTimestamp("valid_until").toInstant());
                return new Proof(rs.getObject("evidence_ref",UUID.class),
                    person,rs.getBoolean("approved"),verified,rs.getTimestamp("mfa_until").toInstant(),authority,
                    rs.getBoolean("recorded"));
            },s.organization(),s.change(),ref);
    }

    private Instant now() { return db.queryForObject("select clock_timestamp()",Timestamp.class).toInstant(); }

    private void record(Snapshot s, Proof vote, String outcome, Instant time) {
        UUID org=s.organization(), id=s.change();
        var at=Timestamp.from(time);
        if (vote!=null) db.update("insert into access_approvals values(?,?,?,?,?)",org,id,vote.person,vote.reference,at);
        if ("APPLIED".equals(outcome)) {
            int count=db.update("""
                insert into employee_permission_rules
                  (organization_id,membership_id,branch_id,code,effect,valid_from,valid_until,change_id)
                select organization_id,beneficiary_id,branch_id,code,'ALLOW',?,grant_until,id
                from access_changes where organization_id=? and id=? and expires_at>?
                """,at,org,id,at);
            if (count!=1) throw new IllegalStateException("Missing staged grant");
        }
        if (!"PENDING".equals(outcome))
            db.update("insert into access_outcomes values(?,?,?,?)",org,id,outcome,at);
        db.update("""
            insert into audit_events(organization_id,branch_id,actor_kind,target_scope,system_principal,
                action,entity_type,entity_id,correlation_id)
            values(?,?,'SYSTEM','BRANCH','candidate-review',?,'access_change',?,?)
            """,org,s.branch(),"ACCESS_"+outcome,id,vote==null?id:vote.reference);
    }
}
