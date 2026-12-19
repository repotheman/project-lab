// Run only against a fresh disposable test stack. The password never enters SQL or application images.
import { argon2Sync, randomBytes, randomUUID, createCipheriv, createHash } from 'node:crypto';

const password = process.env.LAB_TEST_PASSWORD;
if (!password || password.length < 24) throw new Error('Supply a generated test password');
const salt = randomBytes(16);
const hash = argon2Sync('argon2id', {
  message: password, nonce: salt, memory: 19456, passes: 2, parallelism: 1, tagLength: 32,
});
const encode = bytes => bytes.toString('base64').replace(/=+$/, '');
const encoded = '$argon2id$v=19$m=19456,t=2,p=1$' + encode(salt) + '$' + encode(hash);
const owner=randomUUID();
const nonce=randomBytes(12);
const key=Buffer.from(process.env.AUTH_KEY??'', 'hex');
if(key.length!==32)throw new Error('Use only the disposable stack key');
const cipher=createCipheriv('aes-256-gcm',key,nonce);
cipher.setAAD(Buffer.from(owner));
const seed=createHash('sha256').update(password).digest();
const sealed=Buffer.concat([nonce,cipher.update(seed),cipher.final(),cipher.getAuthTag()]).toString('hex');

process.stdout.write(`
BEGIN;
DO $$
DECLARE org uuid; site uuid; actor uuid; member uuid; assignment uuid; staff_role uuid; n int;
BEGIN
 IF EXISTS (SELECT 1 FROM organizations) OR EXISTS (SELECT 1 FROM users) THEN
    RAISE EXCEPTION 'Only empty browser test databases are allowed';
 END IF;
 INSERT INTO organizations(name,hostname) VALUES('Synthetic Laboratory','127.0.0.1') RETURNING id INTO org;
 INSERT INTO users(password_hash) VALUES('${encoded}') RETURNING id INTO actor;
 INSERT INTO memberships(organization_id,user_id,login,display_name)
 VALUES(org,actor,'browser-test','Test Employee') RETURNING id INTO member;
 INSERT INTO roles(organization_id,name) VALUES(org,'Test reception') RETURNING id INTO staff_role;
 INSERT INTO role_permissions SELECT org,staff_role,id FROM permissions WHERE code='workspace.read';
 FOR n IN 1..2 LOOP
    IF n=2 THEN
       INSERT INTO roles(organization_id,name) VALUES(org,'Patient reception') RETURNING id INTO staff_role;
       INSERT INTO role_permissions SELECT org,staff_role,id FROM permissions
         WHERE code IN ('workspace.read','patient.read','patient.create','patient.update','doctor.manage');
    END IF;
    INSERT INTO branches(organization_id,name) VALUES(org,'Test branch ' || n) RETURNING id INTO site;
    INSERT INTO branch_memberships(organization_id,branch_id,membership_id)
      VALUES(org,site,member) RETURNING id INTO assignment;
    INSERT INTO role_grants VALUES(org,site,assignment,staff_role);
 END LOOP;
 INSERT INTO users(id,password_hash,mfa_secret) VALUES('${owner}','${encoded}',decode('${sealed}','hex'));
 INSERT INTO memberships(organization_id,user_id,login,display_name)
 VALUES(org,'${owner}','browser-owner','Test Owner') RETURNING id INTO member;
 INSERT INTO roles(organization_id,name,privileged) VALUES(org,'Organization owner',true) RETURNING id INTO staff_role;
 INSERT INTO role_permissions SELECT org,staff_role,id FROM permissions WHERE code IN
   ('workspace.read','branch.read','organization.read','organization.manage','branch.manage','role.manage','employee.manage','template.manage');
 FOR site IN SELECT id FROM branches WHERE organization_id=org LOOP
   INSERT INTO branch_memberships(organization_id,branch_id,membership_id)
     VALUES(org,site,member) RETURNING id INTO assignment;
   INSERT INTO role_grants VALUES(org,site,assignment,staff_role);
 END LOOP;
END $$;
COMMIT;
`);
