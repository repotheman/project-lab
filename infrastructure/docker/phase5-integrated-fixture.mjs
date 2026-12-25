// Disposable synthetic Phase 5 Integrated 22-step + Scenarios A-E browser fixture.
// ZERO routine Master/Settings records pre-seeded; ZERO pre-seeded grants for the 4 new Decision A/B codes on p5-settings.
// Only verified initial identities, bounded D-7 assignment scopes, and baseline clinical/commercial operator accounts.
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
const sealFor = (userId, suffix) => {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(userId));
  const seed = createHash('sha256').update(password + suffix).digest();
  return Buffer.concat([iv, cipher.update(seed), cipher.final(), cipher.getAuthTag()]).toString('hex');
};

const ownerUser = randomUUID();
const masterUser = randomUUID();
const settingsUser = randomUUID();
const staffUser = randomUUID();
const orgBUser = randomUUID();
const opRef = randomUUID();
const evRef = randomUUID();

process.stdout.write(`
BEGIN;
DO $$
DECLARE
  org_a uuid;
  org_b uuid;
  br_a1 uuid;
  br_a2 uuid;
  br_b1 uuid;
  owner_mem uuid;
  master_mem uuid;
  settings_mem uuid;
  staff_mem uuid;
  orgb_mem uuid;
  owner_role uuid;
  master_org_role uuid;
  master_br1_role uuid;
  master_br2_role uuid;
  staff_role uuid;
  orgb_org_role uuid;
  orgb_br_role uuid;
  bm uuid;
  c text;
  act text;
BEGIN
  IF EXISTS (SELECT 1 FROM organizations) OR EXISTS (SELECT 1 FROM users) THEN
    RAISE EXCEPTION 'Only empty browser test databases are allowed';
  END IF;

  INSERT INTO organizations(name,hostname) VALUES('Synthetic Integrated Lab A','127.0.0.1') RETURNING id INTO org_a;
  INSERT INTO access_org_config(organization_id,bounded_assignment,enabled_by_operator,evidence_ref)
  VALUES(org_a,true,'${opRef}','${evRef}');
  INSERT INTO branches(organization_id,code,name) VALUES(org_a,'BRA1','Integrated Branch A1') RETURNING id INTO br_a1;
  INSERT INTO branches(organization_id,code,name) VALUES(org_a,'BRA2','Integrated Branch A2') RETURNING id INTO br_a2;

  INSERT INTO organizations(name,hostname) VALUES('Synthetic Isolated Lab B','localhost') RETURNING id INTO org_b;
  INSERT INTO branches(organization_id,code,name) VALUES(org_b,'BRB1','Isolated Branch B1') RETURNING id INTO br_b1;

  -- Verified sole administrator (holds ZERO operational grants on the 4 new Decision A/B codes).
  INSERT INTO roles(organization_id,name,privileged,is_template) VALUES(org_a,'Organization owner',true,true) RETURNING id INTO owner_role;
  INSERT INTO role_permissions SELECT org_a,owner_role,id FROM permissions WHERE code IN
    ('workspace.read','branch.read','organization.read','organization.manage','branch.manage','role.manage','employee.manage','template.manage','audit.read');
  INSERT INTO users(id,password_hash,mfa_secret) VALUES('${ownerUser}','${encoded}',decode('${sealFor(ownerUser, ':p5owner')}','hex'));
  INSERT INTO memberships(organization_id,user_id,login,display_name) VALUES(org_a,'${ownerUser}','p5-owner','Phase 5 Owner') RETURNING id INTO owner_mem;
  INSERT INTO access_people(organization_id,membership_id,person_id,evidence_ref) VALUES(org_a,owner_mem,gen_random_uuid(),gen_random_uuid());
  INSERT INTO branch_memberships(organization_id,branch_id,membership_id) VALUES(org_a,br_a1,owner_mem) RETURNING id INTO bm;
  INSERT INTO role_grants VALUES(org_a,br_a1,bm,owner_role);
  INSERT INTO branch_memberships(organization_id,branch_id,membership_id) VALUES(org_a,br_a2,owner_mem) RETURNING id INTO bm;
  INSERT INTO role_grants VALUES(org_a,br_a2,bm,owner_role);

  -- Explicit bounded D-7 assignment authority for the 4 new Decision A/B codes (zero operational exercise implied).
  FOREACH c IN ARRAY ARRAY['billing.settings.read','billing.settings.manage','turnaround.read','turnaround.manage'] LOOP
    FOREACH act IN ARRAY ARRAY['GRANT','REVOKE','RESTRICT','RELAX'] LOOP
      INSERT INTO access_assignment_scopes(organization_id,id,administrator_id,branch_id,code,action,enabled,operator_ref,evidence_ref,reason)
      VALUES(org_a,gen_random_uuid(),owner_mem,NULL,c,act,true,'${opRef}','${evRef}','Approved Decision A/B org scope');
      INSERT INTO access_assignment_scopes(organization_id,id,administrator_id,branch_id,code,action,enabled,operator_ref,evidence_ref,reason)
      VALUES(org_a,gen_random_uuid(),owner_mem,br_a1,c,act,true,'${opRef}','${evRef}','Approved Decision A/B Branch A1 scope');
      INSERT INTO access_assignment_scopes(organization_id,id,administrator_id,branch_id,code,action,enabled,operator_ref,evidence_ref,reason)
      VALUES(org_a,gen_random_uuid(),owner_mem,br_a2,c,act,true,'${opRef}','${evRef}','Approved Decision A/B Branch A2 scope');
    END LOOP;
  END LOOP;

  -- Masters operator (clinical + commercial Masters, NO turnaround.* or billing.settings.*!).
  INSERT INTO users(id,password_hash,mfa_secret) VALUES('${masterUser}','${encoded}',decode('${sealFor(masterUser, ':p5master')}','hex'));
  INSERT INTO memberships(organization_id,user_id,login,display_name) VALUES(org_a,'${masterUser}','p5-master','Phase 5 Masters') RETURNING id INTO master_mem;
  INSERT INTO access_people(organization_id,membership_id,person_id,evidence_ref) VALUES(org_a,master_mem,gen_random_uuid(),gen_random_uuid());

  INSERT INTO roles(organization_id,name,privileged) VALUES(org_a,'Masters Org',true) RETURNING id INTO master_org_role;
  INSERT INTO role_permissions SELECT org_a,master_org_role,id FROM permissions WHERE code IN
    ('catalog.read','catalog.manage','package.read','package.manage','price.read','price.manage','discount.read','discount.manage');
  INSERT INTO organization_role_grants(organization_id,membership_id,role_id) VALUES(org_a,master_mem,master_org_role);

  INSERT INTO roles(organization_id,name,privileged) VALUES(org_a,'Masters Branch 1',true) RETURNING id INTO master_br1_role;
  INSERT INTO role_permissions SELECT org_a,master_br1_role,id FROM permissions WHERE code IN
    ('workspace.read','catalog.read','package.read','price.read','price.manage','discount.read','discount.manage');
  INSERT INTO branch_memberships(organization_id,branch_id,membership_id) VALUES(org_a,br_a1,master_mem) RETURNING id INTO bm;
  INSERT INTO role_grants VALUES(org_a,br_a1,bm,master_br1_role);

  INSERT INTO roles(organization_id,name,privileged) VALUES(org_a,'Masters Branch 2',true) RETURNING id INTO master_br2_role;
  INSERT INTO role_permissions SELECT org_a,master_br2_role,id FROM permissions WHERE code IN
    ('workspace.read','catalog.read','package.read','price.read','price.manage','discount.read','discount.manage');
  INSERT INTO branch_memberships(organization_id,branch_id,membership_id) VALUES(org_a,br_a2,master_mem) RETURNING id INTO bm;
  INSERT INTO role_grants VALUES(org_a,br_a2,bm,master_br2_role);

  -- Settings target employee: starts with workspace.read ONLY on A1/A2 (ZERO Decision A/B grants!).
  INSERT INTO users(id,password_hash,mfa_secret) VALUES('${settingsUser}','${encoded}',decode('${sealFor(settingsUser, ':p5settings')}','hex'));
  INSERT INTO memberships(organization_id,user_id,login,display_name) VALUES(org_a,'${settingsUser}','p5-settings','Phase 5 Settings Target') RETURNING id INTO settings_mem;
  INSERT INTO access_people(organization_id,membership_id,person_id,evidence_ref) VALUES(org_a,settings_mem,gen_random_uuid(),gen_random_uuid());
  INSERT INTO roles(organization_id,name,privileged) VALUES(org_a,'Workspace Only',false) RETURNING id INTO staff_role;
  INSERT INTO role_permissions SELECT org_a,staff_role,id FROM permissions WHERE code='workspace.read';
  INSERT INTO branch_memberships(organization_id,branch_id,membership_id) VALUES(org_a,br_a1,settings_mem) RETURNING id INTO bm;
  INSERT INTO role_grants VALUES(org_a,br_a1,bm,staff_role);
  INSERT INTO branch_memberships(organization_id,branch_id,membership_id) VALUES(org_a,br_a2,settings_mem) RETURNING id INTO bm;
  INSERT INTO role_grants VALUES(org_a,br_a2,bm,staff_role);

  -- Unauthorized employee (workspace.read only).
  INSERT INTO users(id,password_hash) VALUES('${staffUser}','${encoded}');
  INSERT INTO memberships(organization_id,user_id,login,display_name) VALUES(org_a,'${staffUser}','p5-staff','Phase 5 Restricted Staff') RETURNING id INTO staff_mem;
  INSERT INTO access_people(organization_id,membership_id,person_id,evidence_ref) VALUES(org_a,staff_mem,gen_random_uuid(),gen_random_uuid());
  INSERT INTO branch_memberships(organization_id,branch_id,membership_id) VALUES(org_a,br_a1,staff_mem) RETURNING id INTO bm;
  INSERT INTO role_grants VALUES(org_a,br_a1,bm,staff_role);

  -- Cross-tenant Org B user.
  INSERT INTO users(id,password_hash,mfa_secret) VALUES('${orgBUser}','${encoded}',decode('${sealFor(orgBUser, ':p5orgb')}','hex'));
  INSERT INTO memberships(organization_id,user_id,login,display_name) VALUES(org_b,'${orgBUser}','p5-orgb','Phase 5 Org B') RETURNING id INTO orgb_mem;
  INSERT INTO roles(organization_id,name,privileged) VALUES(org_b,'Org B Reader',false) RETURNING id INTO orgb_org_role;
  INSERT INTO role_permissions SELECT org_b,orgb_org_role,id FROM permissions WHERE code IN
    ('catalog.read','catalog.manage','package.read','price.read','discount.read','turnaround.read','billing.settings.read');
  INSERT INTO organization_role_grants(organization_id,membership_id,role_id) VALUES(org_b,orgb_mem,orgb_org_role);
  INSERT INTO roles(organization_id,name,privileged) VALUES(org_b,'Org B Branch',false) RETURNING id INTO orgb_br_role;
  INSERT INTO role_permissions SELECT org_b,orgb_br_role,id FROM permissions WHERE code IN
    ('workspace.read','catalog.read','package.read','price.read','discount.read','turnaround.read','billing.settings.read');
  INSERT INTO branch_memberships(organization_id,branch_id,membership_id) VALUES(org_b,br_b1,orgb_mem) RETURNING id INTO bm;
  INSERT INTO role_grants VALUES(org_b,br_b1,bm,orgb_br_role);
END $$;
COMMIT;
`);
