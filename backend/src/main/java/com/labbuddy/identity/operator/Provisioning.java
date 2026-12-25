package com.labbuddy.identity.operator;

import com.labbuddy.identity.security.Factors;
import java.io.Console;
import java.security.SecureRandom;
import java.util.*;
import org.bouncycastle.util.encoders.Base32;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.support.JdbcTransactionManager;
import org.springframework.security.crypto.argon2.Argon2PasswordEncoder;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.json.JsonMapper;

/** Operator-only entry point. No Spring web context or application connection credentials. */
public final class Provisioning {
    private Provisioning() {}
    record Request(UUID key, UUID operator, UUID evidence, String host, String login, UUID existingUser,
                   String laboratory, String branch, String code, String ownerName) {}
    record Outcome(UUID organization, UUID user, UUID proof, String secret) {}

    public static void operate() {
        Console c=Objects.requireNonNull(System.console(),"Private interactive console required");
        String mode=c.readLine("PROVISION, VERIFY, RECEPTION, CATALOG, ACCESS_SCOPE, MVP_SCOPE, GOVERNANCE_ENROLL or GOVERNANCE_REVOKE: ");
        if (!Set.of("PROVISION","VERIFY","RECEPTION","CATALOG","ACCESS_SCOPE","MVP_SCOPE","GOVERNANCE_ENROLL","GOVERNANCE_REVOKE")
            .contains(mode)) throw new IllegalArgumentException();
        boolean first=mode.equals("PROVISION");
        UUID key=UUID.fromString(c.readLine("Unique request UUID: "));
        UUID operator=UUID.fromString(c.readLine("Authorized operator reference UUID: "));
        UUID evidence=UUID.fromString(c.readLine("Independent verification record UUID: "));
        String host=c.readLine("Laboratory hostname without port: ");
        String login=c.readLine("Lowercase staff login: ");
        String existing=c.readLine("Verified existing user UUID or NEW: ");
        UUID user="NEW".equals(existing)?null:UUID.fromString(existing);
        var input=new Request(key,operator,evidence,host,login,user,first?c.readLine("Laboratory name: "):null,
            first?c.readLine("First branch: "):null,first?c.readLine("Branch code: "):null,
            first?c.readLine("Owner display name: "):null);
        var source=new DriverManagerDataSource(System.getenv("DB_URL"),"lab_migrator",
            Objects.requireNonNull(System.getenv("MIGRATION_DB_PASSWORD")));
        var store=new OperatorDatabase(new JdbcTemplate(source),new TransactionTemplate(new JdbcTransactionManager(source)));
        if (mode.equals("ACCESS_SCOPE")) {
            if (user==null) throw new IllegalStateException("Existing verified employee account required");
            UUID member=store.db().queryForObject("""
                select m.id from memberships m join organizations o on o.id=m.organization_id
                where o.hostname=? and m.login=? and m.user_id=?
                """,UUID.class,host,login,user);
            UUID person=UUID.fromString(c.readLine("Verified person UUID (shared across linked accounts): "));
            UUID approval=UUID.fromString(c.readLine("Independent lab approval UUID: "));
            String boundedChoice=c.readLine("Bounded assignment (ENABLE or UNCHANGED): ").strip();
            Boolean bounded=switch(boundedChoice) {
                case "ENABLE" -> Boolean.TRUE;
                case "UNCHANGED" -> null;
                default -> throw new IllegalArgumentException();
            };
            var changes=new ArrayList<AccessSetup.ScopeGrant>();
            while (true) {
                String site=c.readLine("Branch UUID or ORGANIZATION, blank to finish: ").strip();
                if (site.isEmpty()) break;
                String code=c.readLine("Exact permission code: ").strip();
                var action=AccessSetup.Action.valueOf(c.readLine("GRANT, REVOKE, RESTRICT or RELAX: ").strip());
                String decision=c.readLine("ENABLE or DISABLE assignment authority: ").strip();
                if (!Set.of("ENABLE","DISABLE").contains(decision)) throw new IllegalArgumentException();
                String reason=c.readLine("Audit reason (1-500 chars): ").strip();
                changes.add(new AccessSetup.ScopeGrant(site.equals("ORGANIZATION")?null:UUID.fromString(site),
                    code,action,decision.equals("ENABLE"),reason));
            }
            c.printf("Verified person %s, membership %s, bounded=%s, changes=%s%n",person,member,bounded,changes);
            if (!"CONFIRM".equals(c.readLine("Confirm independent evidence and reviewed changes with CONFIRM: "))) return;
            AccessSetup.configure(store,new AccessSetup.Request(key,operator,evidence,approval,host,member,person,bounded,changes));
            c.printf("Recorded bounded assignment authority.%n");
            return;
        }
        if (mode.equals("MVP_SCOPE")) {
            if (!"true".equals(System.getenv("LABBUDDY_ISOLATED_MVP")) || user==null)
                throw new IllegalStateException("Isolated MVP database and existing account required");
            UUID member=store.db().queryForObject("""
                select m.id from memberships m join organizations o on o.id=m.organization_id
                where o.hostname=? and m.login=? and m.user_id=?
                """,UUID.class,host,login,user);
            UUID person=UUID.fromString(c.readLine("Verified person UUID (same for linked accounts): "));
            UUID approval=UUID.fromString(c.readLine("Independent lab approval UUID: "));
            var changes=new ArrayList<MvpAccess.Scope>();
            while (true) {
                String site=c.readLine("Branch UUID or ORGANIZATION, blank to finish: ").strip();
                if (site.isEmpty()) break;
                String code=c.readLine("Exact permission code: ").strip();
                var action=MvpAccess.Action.valueOf(c.readLine("GRANT, REVOKE, RESTRICT or RELAX: ").strip());
                String decision=c.readLine("ENABLE or DISABLE assignment authority: ").strip();
                if (!Set.of("ENABLE","DISABLE").contains(decision)) throw new IllegalArgumentException();
                changes.add(new MvpAccess.Scope(site.equals("ORGANIZATION")?null:UUID.fromString(site),
                    code,action,decision.equals("ENABLE")));
            }
            c.printf("Verified identity %s, membership %s, exact scope changes %s%n",person,member,changes);
            if (!"CONFIRM".equals(c.readLine("Confirm independent evidence and reviewed changes with CONFIRM: "))) return;
            MvpAccess.configure(store,host,member,person,new MvpAccess.Evidence(operator,approval,evidence),key,changes);
            c.printf("Recorded private MVP configuration. No live access granted.%n");
            return;
        }
        if (mode.equals("GOVERNANCE_ENROLL") || mode.equals("GOVERNANCE_REVOKE")) {
            boolean enroll=mode.equals("GOVERNANCE_ENROLL");
            var action=enroll?GovernancePersonEnrollment.Action.ENROLL:GovernancePersonEnrollment.Action.REVOKE;
            UUID approval=UUID.fromString(c.readLine("Documented laboratory approval UUID: "));
            UUID subject=UUID.fromString(c.readLine(enroll
                ?"Independently verified stable person UUID: ":"Expected active enrollment UUID: "));
            GovernancePersonEnrollment.record(store,new GovernancePersonEnrollment.Request(
                action,key,operator,evidence,approval,host,login,Objects.requireNonNull(user),subject));
            c.printf("Governance identity evidence recorded.%n");
            return;
        }
        if (mode.equals("RECEPTION")) {
            ReceptionGrant.grant(store,new ReceptionGrant.Request(key,operator,evidence,host,login,
                Objects.requireNonNull(user),UUID.fromString(c.readLine("Verified branch UUID: "))));
            c.printf("Reception grant recorded.%n");
            return;
        }
        if (mode.equals("CATALOG")) {
            UUID approval=UUID.fromString(c.readLine("Documented laboratory approval UUID: "));
            UUID branch=UUID.fromString(c.readLine("Verified branch UUID: "));
            CatalogGrant.grant(store,new CatalogGrant.Request(key,operator,evidence,approval,host,login,
                Objects.requireNonNull(user),branch));
            c.printf("Catalog manager grant recorded.%n");
            return;
        }
        UUID verifiedPerson=null;
        if (mode.equals("VERIFY")) {
            String person=c.readLine("Independently verified person UUID shared across linked accounts (blank if unresolved): ").strip();
            if (!person.isEmpty()) verifiedPerson=UUID.fromString(person);
        }
        char[] password=user==null?c.readPassword("New account passphrase (15 to 128 characters): "):new char[0];
        try {
            var out=issue(store,new Factors(System.getenv("AUTH_KEY")),input,password,verifiedPerson);
            c.printf("Organization %s, verified user %s%n",out.organization(),out.user());
            if (out.proof()!=null) c.printf("Private employee proof (24 hours): %s%n",out.proof());
            if (out.secret()!=null) c.printf("Deliver privately once to the owner, TOTP seed: %s%n",out.secret());
        } catch (RuntimeException failure) {
            throw new IllegalStateException("Provisioning failed. Check evidence, uniqueness and enrollment.");
        } finally { Arrays.fill(password,'\0'); }
    }

    static Outcome issue(OperatorDatabase store,Factors factors,Request r,char[] password) {
        return issue(store,factors,r,password,null);
    }

    static Outcome issue(OperatorDatabase store,Factors factors,Request r,char[] password,UUID verifiedPerson) {
        boolean first=r.laboratory()!=null;
        if (verifiedPerson!=null && (first || verifiedPerson.equals(r.operator()))) throw new IllegalArgumentException();
        if (!r.host().matches("[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?") || r.host().contains("..")
            || !r.login().matches("[a-z0-9._-]{1,64}") || first && (!r.code().matches("[A-Z0-9_-]{1,24}")
            || List.of(r.laboratory(),r.branch(),r.ownerName()).stream().anyMatch(s->s.isBlank() || s.length()>120)))
            throw new IllegalArgumentException();
        var db=store.db();
        var json=JsonMapper.builder().build();
        var intentData=json.valueToTree(r);
        if (verifiedPerson!=null) {
            ((tools.jackson.databind.node.ObjectNode) intentData).put("verifiedAccessPerson",verifiedPerson.toString());
        }
        String intent=json.writeValueAsString(intentData);
        return store.tx().execute(status->{
            db.queryForMap("select pg_advisory_xact_lock(hashtextextended(?,311))",r.key().toString());
            var prior=db.query("select organization_id,subject_id,proof,intent=?::jsonb from operator_journal where request_key=?",
                (rs,i)->{
                    if (!rs.getBoolean(4)) throw new IllegalArgumentException();
                    return new Outcome(rs.getObject(1,UUID.class),rs.getObject(2,UUID.class),rs.getObject(3,UUID.class),null);
                },intent,r.key());
            if (!prior.isEmpty()) return prior.getFirst();
            UUID actor=r.existingUser();
            String secret=null;
            if (actor==null) {
                actor=UUID.randomUUID();
                var pass=java.nio.CharBuffer.wrap(password);
                int length=Character.codePointCount(pass,0,pass.length());
                if (length<15 || length>128 || pass.chars().allMatch(Character::isWhitespace)) throw new IllegalArgumentException();
                String hash=new Argon2PasswordEncoder(16,32,1,19456,2).encode(pass);
                byte[] sealed=null;
                if (first) {
                    byte[] seed=new byte[20];
                    new SecureRandom().nextBytes(seed);
                    sealed=factors.seal(actor,seed);
                    secret=Base32.toBase32String(seed);
                    Arrays.fill(seed,(byte)0);
                }
                db.update("insert into users(id,password_hash,mfa_secret) values(?,?,?)",actor,hash,sealed);
            } else {
                db.queryForObject("select id from users where id=? and active and (not ? or mfa_secret is not null) for share",
                    UUID.class,actor,first);
            }
            UUID org=first?UUID.randomUUID():db.queryForObject("select id from organizations where hostname=? and active",UUID.class,r.host());
            UUID proof=first?null:UUID.randomUUID();
            db.queryForMap("select set_config('lab.org',?,true) as org,set_config('lab.actor',?,true) as actor",
                org.toString(),actor.toString());
            if (first) initialize(db,r,org,actor);
            db.update("""
                insert into operator_journal(request_key,operator_ref,evidence_ref,intent,subject_id,organization_id,login,proof,
                    verified_access_person_id)
                values(?,?,?,?::jsonb,?,?,?,?,?)
                """,r.key(),r.operator(),r.evidence(),intent,actor,org,r.login(),proof,verifiedPerson);
            db.update("insert into security_events(action,correlation_id,subject_id) values(?,?,?)",
                first?"PROVISION":"VERIFY_EMPLOYEE",r.key(),actor);
            return new Outcome(org,actor,proof,secret);
        });
    }

    private static void initialize(JdbcTemplate db, Request r, UUID org, UUID actor) {
        UUID site=UUID.randomUUID(), member=UUID.randomUUID(), bm=UUID.randomUUID();
        db.queryForMap("select set_config('lab.branch',?,true)",site.toString());
        db.update("insert into organizations(id,name,hostname) values(?,?,?)",org,r.laboratory(),r.host());
        db.update("insert into organization_config(organization_id,created_by) values(?,?)",org,actor);
        db.update("insert into branches(id,organization_id,name,code,created_by) values(?,?,?,?,?)",site,org,r.branch(),r.code(),actor);
        db.update("insert into memberships(id,organization_id,user_id,login,display_name,created_by) values(?,?,?,?,?,?)",
            member,org,actor,r.login(),r.ownerName(),actor);
        db.update("insert into branch_memberships(id,organization_id,branch_id,membership_id) values(?,?,?,?)",bm,org,site,member);
        for (String name:List.of("Organization owner","Branch manager","Receptionist","Cashier","Phlebotomist",
                                 "Technician","Pathologist","Accountant","Auditor")) {
            boolean owner=name.equals("Organization owner");
            UUID role=db.queryForObject("insert into roles(organization_id,name,privileged,created_by) values(?,?,?,?) returning id",
                UUID.class,org,name,owner,actor);
            db.update("""
                insert into role_permissions select ?,?,id from permissions where code='workspace.read'
                or (? and code in ('organization.read','organization.manage','employee.manage','branch.read',
                                  'branch.manage','role.manage','template.manage','audit.read'))
                """,org,role,owner);
            if (owner) db.update("insert into role_grants values(?,?,?,?)",org,site,bm,role);
        }
        db.update("""
            insert into audit_events(organization_id,branch_id,actor_id,action,entity_type,entity_id,correlation_id,changes)
            values(?,?,?,'PROVISION','organization',?,?,jsonb_build_object('operatorRef',?::uuid,'evidenceRef',?::uuid))
            """,org,site,actor,org,r.key(),r.operator(),r.evidence());
    }
}
