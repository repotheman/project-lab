INSERT INTO permissions(code) VALUES ('patient.update'),('patient.notes'),('doctor.manage') ON CONFLICT DO NOTHING;

CREATE TABLE doctors (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES organizations,
 name text NOT NULL CHECK(btrim(name)<>''), contact jsonb NOT NULL, active boolean NOT NULL DEFAULT true,
 version bigint NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(),
 created_by uuid NOT NULL REFERENCES users, updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(organization_id,id)
);
CREATE TABLE patient_counters (
 organization_id uuid NOT NULL REFERENCES organizations, period_key text NOT NULL,
 last_value bigint NOT NULL CHECK(last_value>0), PRIMARY KEY(organization_id,period_key)
);
CREATE TABLE patients (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES organizations,
 patient_no text NOT NULL, full_name text NOT NULL CHECK(btrim(full_name)<>''),
 birth_date date, age_value integer CHECK(age_value>=0), age_unit text CHECK(age_unit IN ('YEARS','MONTHS','DAYS')),
 observed_on date, sex text, doctor_id uuid, restricted_notes text,
 version bigint NOT NULL DEFAULT 0 CHECK(version>=0), created_at timestamptz NOT NULL DEFAULT now(),
 created_by uuid NOT NULL REFERENCES users, updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK((birth_date IS NOT NULL AND num_nonnulls(age_value,age_unit,observed_on)=0)
 OR (birth_date IS NULL AND num_nonnulls(age_value,age_unit,observed_on)=3)),
 UNIQUE(organization_id,id), UNIQUE(organization_id,patient_no),
 FOREIGN KEY(organization_id,doctor_id) REFERENCES doctors(organization_id,id)
);
CREATE TABLE patient_contacts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL, patient_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('MOBILE','EMAIL','ADDRESS')), value text NOT NULL, normalized text NOT NULL CHECK(normalized<>''),
 UNIQUE(organization_id,patient_id,kind,normalized),
 FOREIGN KEY(organization_id,patient_id) REFERENCES patients(organization_id,id)
);
CREATE TABLE patient_revisions (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL, patient_id uuid NOT NULL, version bigint NOT NULL,
 actor uuid NOT NULL REFERENCES users, recorded_at timestamptz NOT NULL DEFAULT now(),
 duplicate_reason text, snapshot jsonb NOT NULL, UNIQUE(organization_id,patient_id,version),
 FOREIGN KEY(organization_id,patient_id) REFERENCES patients(organization_id,id)
);
CREATE INDEX patient_names ON patients(organization_id,lower(full_name) text_pattern_ops);
CREATE INDEX patient_directory ON patients(organization_id,created_at,id);
CREATE INDEX patient_lookup ON patient_contacts(organization_id,kind,normalized,patient_id);
CREATE INDEX doctor_names ON doctors(organization_id,lower(name) text_pattern_ops);
DO $$
DECLARE tab text;
BEGIN
 FOREACH tab IN ARRAY ARRAY['doctors','patient_counters','patients','patient_contacts','patient_revisions'] LOOP
   EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);
   EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tab);
   EXECUTE format('CREATE POLICY provision ON %I TO lab_migrator USING(true) WITH CHECK(true)',tab);
   EXECUTE format('CREATE POLICY tenant ON %I TO lab_runtime USING
      (organization_id=nullif(current_setting(''lab.org'',true),'''')::uuid AND (SELECT public.valid_runtime_scope()))',tab);
 END LOOP;
END $$;
GRANT SELECT,INSERT ON patients,patient_contacts,doctors,patient_counters,patient_revisions TO lab_runtime;
GRANT UPDATE(last_value) ON patient_counters TO lab_runtime;
GRANT UPDATE(full_name,birth_date,age_value,age_unit,observed_on,sex,doctor_id,restricted_notes,version,updated_at) ON patients TO lab_runtime;
GRANT DELETE ON patient_contacts TO lab_runtime;
