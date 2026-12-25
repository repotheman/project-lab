// Disposable synthetic D-7 Option C browser fixture (ZERO employee operational grants pre-seeded).
// Only verified initial onboarding, owner bootstrap, unused enrollment proof, and bounded assignment scopes.
import { argon2Sync, randomBytes, randomUUID, createCipheriv, createHash } from 'node:crypto';

const password = process.env.LAB_TEST_PASSWORD;
if (!password || password.length < 24) throw new Error('Supply a generated test password');
const salt = randomBytes(16);
const hash = argon2Sync('argon2id', {
  message: password, nonce: salt, memory: 19456, passes: 2, parallelism: 1, tagLength: 32,
});
const encode = bytes => bytes.toString('base64').replace(/=+$/, '');
const encoded = '$argon2id$v=19$m=19456,t=2,p=1$' + encode(salt) + '$' + encode(hash);
const key = Buffer.from(process.env.AUTH_KEY ?? '', 'hex');
if (key.length !== 32) throw new Error('Use only the disposable stack key');
const sealFor = (userId, suffix = '') => {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(userId));
  const seed = createHash('sha256').update(password + suffix).digest();
  return Buffer.concat([iv, cipher.update(seed), cipher.final(), cipher.getAuthTag()]).toString('hex');
};

const ownerUser = randomUUID();
const ownerSealed = sealFor(ownerUser, ':d7owner');
const staffAUser = randomUUID();
const staffASealed = sealFor(staffAUser, ':d7staffa');
const altUser = randomUUID();
const altSealed = sealFor(altUser, ':d7alt');
const limitedUser = randomUUID();
const limitedSealed = sealFor(limitedUser, ':d7limited');
const opRef = randomUUID();
const evRef = randomUUID();
const proofRef = '11111111-1111-4111-8111-111111111111';
const ownerPerson = randomUUID();

process.stdout.write(`
BEGIN;
DO $$
DECLARE
  org uuid;
  branch_a uuid;
  branch_b uuid;
  owner_member uuid;
  limited_member uuid;
  limited_role uuid;
  staff_a_member uuid;
  staff_b_member uuid;
  staff_nomfa_member uuid;
  newcomer_user uuid;
  bm uuid;
  owner_role uuid;
  tpl_role uuid;
  c text;
  act text;
BEGIN
  IF EXISTS (SELECT 1 FROM organizations) OR EXISTS (SELECT 1 FROM users) THEN
    RAISE EXCEPTION 'Only empty browser test databases are allowed';
  END IF;

  INSERT INTO organizations(name,hostname) VALUES('Synthetic D7 Lab','127.0.0.1') RETURNING id INTO org;
  INSERT INTO access_org_config(organization_id,bounded_assignment,enabled_by_operator,evidence_ref)
  VALUES(org,true,'${opRef}','${evRef}');

  INSERT INTO branches(organization_id,code,name) VALUES(org,'BRA','Branch A') RETURNING id INTO branch_a;
  INSERT INTO branches(organization_id,code,name) VALUES(org,'BRB','Branch B') RETURNING id INTO branch_b;

  -- Predefined templates (zero operational rights for owner on patient/price/discount/package)
  INSERT INTO roles(organization_id,name,privileged,is_template) VALUES(org,'Organization owner',true,true) RETURNING id INTO owner_role;
  INSERT INTO role_permissions SELECT org,owner_role,id FROM permissions WHERE code IN
    ('workspace.read','branch.read','organization.read','organization.manage','branch.manage','role.manage','employee.manage','template.manage','audit.read');
  FOREACH c IN ARRAY ARRAY['Branch manager','Receptionist','Cashier','Phlebotomist','Technician','Pathologist','Accountant','Auditor'] LOOP
    INSERT INTO roles(organization_id,name,privileged,is_template) VALUES(org,c,false,true) RETURNING id INTO tpl_role;
    INSERT INTO role_permissions SELECT org,tpl_role,id FROM permissions WHERE code='workspace.read';
  END LOOP;

  -- Verified sole administrator (NO patient/price/discount/package exercise grants!)
  INSERT INTO users(id,password_hash,mfa_secret) VALUES('${ownerUser}','${encoded}',decode('${ownerSealed}','hex'));
  INSERT INTO memberships(organization_id,user_id,login,display_name) VALUES(org,'${ownerUser}','d7-owner','D7 Sole Owner') RETURNING id INTO owner_member;
  INSERT INTO access_people(organization_id,membership_id,person_id,evidence_ref) VALUES(org,owner_member,'${ownerPerson}',gen_random_uuid());
  INSERT INTO branch_memberships(organization_id,branch_id,membership_id) VALUES(org,branch_a,owner_member) RETURNING id INTO bm;
  INSERT INTO role_grants VALUES(org,branch_a,bm,owner_role);
  INSERT INTO branch_memberships(organization_id,branch_id,membership_id) VALUES(org,branch_b,owner_member) RETURNING id INTO bm;
  INSERT INTO role_grants VALUES(org,branch_b,bm,owner_role);

  -- Independently attested proof for a same-person alternate account. The browser must enroll it.
  INSERT INTO users(id,password_hash,mfa_secret) VALUES('${altUser}','${encoded}',decode('${altSealed}','hex'));
  INSERT INTO operator_journal(request_key,operator_ref,evidence_ref,intent,subject_id,organization_id,login,proof,verified_access_person_id)
  VALUES(gen_random_uuid(),'${opRef}',gen_random_uuid(),'{"operation":"VERIFY"}','${altUser}',org,
         'd7-alt-owner','22222222-2222-4222-8222-222222222222','${ownerPerson}');

  -- Branch-only delegate with authority to attempt removal of the sole all-branch administrator.
  INSERT INTO users(id,password_hash,mfa_secret) VALUES('${limitedUser}','${encoded}',decode('${limitedSealed}','hex'));
  INSERT INTO memberships(organization_id,user_id,login,display_name)
    VALUES(org,'${limitedUser}','d7-limited','D7 Branch Delegate') RETURNING id INTO limited_member;
  INSERT INTO access_people(organization_id,membership_id,person_id,evidence_ref)
    VALUES(org,limited_member,gen_random_uuid(),gen_random_uuid());
  INSERT INTO roles(organization_id,name,privileged) VALUES(org,'Branch delegate',true) RETURNING id INTO limited_role;
  INSERT INTO role_permissions SELECT org,limited_role,id FROM permissions WHERE code IN ('workspace.read','employee.manage');
  INSERT INTO branch_memberships(organization_id,branch_id,membership_id) VALUES(org,branch_a,limited_member) RETURNING id INTO bm;
  INSERT INTO role_grants VALUES(org,branch_a,bm,limited_role);
  INSERT INTO access_assignment_scopes(organization_id,id,administrator_id,branch_id,code,action,enabled,operator_ref,evidence_ref,reason)
  VALUES(org,gen_random_uuid(),limited_member,branch_a,'branch.manage','RESTRICT',true,'${opRef}','${evRef}','Last-admin test');

  -- Staff A (MFA enrolled, ZERO roles or grants pre-seeded!)
  INSERT INTO users(id,password_hash,mfa_secret) VALUES('${staffAUser}','${encoded}',decode('${staffASealed}','hex'));
  INSERT INTO memberships(organization_id,user_id,login,display_name) VALUES(org,'${staffAUser}','d7-staff-a','D7 Staff Alpha') RETURNING id INTO staff_a_member;
  INSERT INTO access_people(organization_id,membership_id,person_id,evidence_ref) VALUES(org,staff_a_member,gen_random_uuid(),gen_random_uuid());

  -- Staff B (ZERO roles or grants pre-seeded!)
  INSERT INTO users(password_hash) VALUES('${encoded}') RETURNING id INTO newcomer_user;
  INSERT INTO memberships(organization_id,user_id,login,display_name) VALUES(org,newcomer_user,'d7-staff-b','D7 Staff Beta') RETURNING id INTO staff_b_member;
  INSERT INTO access_people(organization_id,membership_id,person_id,evidence_ref) VALUES(org,staff_b_member,gen_random_uuid(),gen_random_uuid());

  -- Staff without MFA (proves MFA_REQUIRED on protected commercial permissions!)
  INSERT INTO users(password_hash) VALUES('${encoded}') RETURNING id INTO newcomer_user;
  INSERT INTO memberships(organization_id,user_id,login,display_name) VALUES(org,newcomer_user,'d7-staff-nomfa','D7 Staff NoMFA') RETURNING id INTO staff_nomfa_member;
  INSERT INTO access_people(organization_id,membership_id,person_id,evidence_ref) VALUES(org,staff_nomfa_member,gen_random_uuid(),gen_random_uuid());

  -- Unused verified identity proof for Scenario A workstation enrollment (d7-enrolled)
  INSERT INTO users(password_hash) VALUES('${encoded}') RETURNING id INTO newcomer_user;
  INSERT INTO operator_journal(request_key,operator_ref,evidence_ref,intent,subject_id,organization_id,login,proof,verified_access_person_id)
  VALUES(gen_random_uuid(),'${opRef}',gen_random_uuid(),'{"operation":"VERIFY"}'::jsonb,newcomer_user,org,
         'd7-enrolled','${proofRef}',gen_random_uuid());

  -- Bounded assignment scopes for D7 Sole Owner (zero operational exercise implied!)
  FOREACH c IN ARRAY ARRAY['workspace.read','patient.read','patient.create'] LOOP
    FOREACH act IN ARRAY ARRAY['GRANT','REVOKE','RESTRICT','RELAX'] LOOP
      INSERT INTO access_assignment_scopes(organization_id,id,administrator_id,branch_id,code,action,enabled,operator_ref,evidence_ref,reason)
      VALUES(org,gen_random_uuid(),owner_member,branch_a,c,act,true,'${opRef}','${evRef}','Bootstrap Branch A');
      INSERT INTO access_assignment_scopes(organization_id,id,administrator_id,branch_id,code,action,enabled,operator_ref,evidence_ref,reason)
      VALUES(org,gen_random_uuid(),owner_member,branch_b,c,act,true,'${opRef}','${evRef}','Bootstrap Branch B');
    END LOOP;
  END LOOP;
  -- Intentionally grant patient.update on Branch A ONLY (NOT Branch B) to test shared-role uncovered-branch denial!
  INSERT INTO access_assignment_scopes(organization_id,id,administrator_id,branch_id,code,action,enabled,operator_ref,evidence_ref,reason)
  VALUES(org,gen_random_uuid(),owner_member,branch_a,'patient.update','GRANT',true,'${opRef}','${evRef}','Branch A only');

  -- Explicit org-scoped commercial assignment authority for D7 Sole Owner (NO commercial exercise grants!)
  FOREACH c IN ARRAY ARRAY['price.read','price.manage','discount.read','discount.manage','discount.restrict','package.read','package.manage'] LOOP
    FOREACH act IN ARRAY ARRAY['GRANT','REVOKE','RESTRICT','RELAX'] LOOP
      INSERT INTO access_assignment_scopes(organization_id,id,administrator_id,branch_id,code,action,enabled,operator_ref,evidence_ref,reason)
      VALUES(org,gen_random_uuid(),owner_member,NULL,c,act,true,'${opRef}','${evRef}','Bootstrap commercial org scope');
    END LOOP;
  END LOOP;
  INSERT INTO access_assignment_scopes(organization_id,id,administrator_id,branch_id,code,action,enabled,operator_ref,evidence_ref,reason)
  VALUES(org,gen_random_uuid(),owner_member,branch_a,'price.read','GRANT',true,'${opRef}','${evRef}','Branch A price.read');
  INSERT INTO access_assignment_scopes(organization_id,id,administrator_id,branch_id,code,action,enabled,operator_ref,evidence_ref,reason)
  VALUES(org,gen_random_uuid(),owner_member,branch_a,'price.manage','GRANT',true,'${opRef}','${evRef}','Branch A price.manage');
END $$;
COMMIT;
`);
