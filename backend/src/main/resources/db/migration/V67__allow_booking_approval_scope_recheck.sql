-- The booking approval function runs as the migration role. Keep its fresh
-- MFA recheck inside the existing resolver, using the same narrow signature.
SET ROLE lab_resolver;
GRANT EXECUTE ON FUNCTION verify_fresh_totp_scope(uuid,uuid,text,integer,boolean) TO lab_migrator;
RESET ROLE;
