-- Old proposals are intentionally uncategorized. No runtime reader or default tariff.
ALTER TABLE price_draft_revisions
    ADD COLUMN category_kind text CHECK (category_kind IN ('CUSTOMER','CORPORATE')),
    ADD COLUMN category_id uuid,
    ADD COLUMN parent_revision uuid,
    ADD CHECK ((category_kind IS NULL)=(category_id IS NULL)),
    ADD CHECK (parent_revision IS NULL OR (category_id IS NOT NULL AND parent_revision<>id)),
    ADD FOREIGN KEY (organization_id,parent_revision) REFERENCES price_draft_revisions;

CREATE TABLE price_draft_eligible_branches (
    organization_id uuid NOT NULL,
    revision_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    PRIMARY KEY (organization_id,revision_id,branch_id),
    FOREIGN KEY (organization_id,revision_id) REFERENCES price_draft_revisions,
    FOREIGN KEY (organization_id,branch_id) REFERENCES branches(organization_id,id)
);
CREATE TABLE price_draft_packages (
    organization_id uuid NOT NULL,
    revision_id uuid NOT NULL,
    package_revision uuid NOT NULL,
    amount numeric NOT NULL CHECK (amount>=0 AND amount<'Infinity'::numeric),
    PRIMARY KEY (organization_id,revision_id,package_revision),
    FOREIGN KEY (organization_id,revision_id) REFERENCES price_draft_revisions,
    FOREIGN KEY (organization_id,package_revision) REFERENCES composition_draft_revisions
);
DO $$
DECLARE tab text;
BEGIN
    FOREACH tab IN ARRAY ARRAY['price_draft_eligible_branches','price_draft_packages'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tab);
        EXECUTE format('REVOKE ALL ON %I FROM PUBLIC,lab_runtime,lab_identity,lab_resolver',tab);
        EXECUTE format('CREATE POLICY inspect ON %I FOR SELECT TO lab_migrator USING(true)',tab);
        EXECUTE format('CREATE POLICY stage ON %I FOR INSERT TO lab_migrator WITH CHECK(true)',tab);
        EXECUTE format('CREATE TRIGGER sealed BEFORE INSERT ON %I FOR EACH ROW EXECUTE FUNCTION guard_price_draft_entry()',tab);
    END LOOP;
END $$;

CREATE FUNCTION validate_rate_draft() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE site uuid;
BEGIN
    IF TG_TABLE_NAME='price_draft_revisions' THEN
        SELECT branch_id INTO STRICT site FROM public.price_draft_lists
          WHERE organization_id=NEW.organization_id AND id=NEW.list_id;
        IF NEW.category_id IS NULL THEN RETURN NEW; END IF;
        IF site IS NULL THEN
            IF NEW.parent_revision IS NOT NULL THEN RAISE check_violation; END IF;
        ELSIF NOT EXISTS (
            SELECT FROM public.price_draft_revisions p
            JOIN public.price_draft_eligible_branches e
              ON (e.organization_id,e.revision_id)=(p.organization_id,p.id)
            WHERE p.organization_id=NEW.organization_id AND p.id=NEW.parent_revision
              AND e.branch_id=site AND p.currency=NEW.currency AND p.category_kind=NEW.category_kind
              AND p.category_id=NEW.category_id AND p.effective_from<=NEW.effective_from
              AND (p.effective_until IS NULL OR NEW.effective_until<=p.effective_until)
        ) THEN RAISE check_violation; END IF;
    ELSIF TG_TABLE_NAME='price_draft_packages' THEN
        IF NOT EXISTS (SELECT FROM public.composition_draft_revisions c
            JOIN public.price_draft_revisions r ON r.organization_id=c.organization_id
            WHERE c.organization_id=NEW.organization_id AND c.id=NEW.package_revision
              AND c.kind='PACKAGE' AND r.id=NEW.revision_id AND r.category_id IS NOT NULL
              AND (r.parent_revision IS NULL OR EXISTS (SELECT FROM public.price_draft_packages p
                WHERE p.organization_id=r.organization_id AND p.revision_id=r.parent_revision
                  AND p.package_revision=c.id))) THEN RAISE check_violation; END IF;
    ELSIF TG_TABLE_NAME='price_draft_entries' THEN
        IF EXISTS (SELECT FROM public.price_draft_revisions r WHERE r.organization_id=NEW.organization_id
            AND r.id=NEW.revision_id AND r.parent_revision IS NOT NULL AND NOT EXISTS (
                SELECT FROM public.price_draft_entries p WHERE p.organization_id=r.organization_id
                AND p.revision_id=r.parent_revision AND p.definition_revision=NEW.definition_revision))
        THEN RAISE check_violation; END IF;
    ELSE
        IF NOT EXISTS (SELECT FROM public.price_draft_revisions r JOIN public.price_draft_lists l
            ON (l.organization_id,l.id)=(r.organization_id,r.list_id)
            WHERE r.organization_id=NEW.organization_id AND r.id=NEW.revision_id
              AND r.category_id IS NOT NULL AND l.branch_id IS NULL) THEN RAISE check_violation; END IF;
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION validate_rate_draft() FROM PUBLIC;
CREATE TRIGGER rate_scope BEFORE INSERT ON price_draft_revisions FOR EACH ROW EXECUTE FUNCTION validate_rate_draft();
CREATE TRIGGER rate_package BEFORE INSERT ON price_draft_packages FOR EACH ROW EXECUTE FUNCTION validate_rate_draft();
CREATE TRIGGER rate_test BEFORE INSERT ON price_draft_entries FOR EACH ROW EXECUTE FUNCTION validate_rate_draft();
CREATE TRIGGER rate_branch BEFORE INSERT ON price_draft_eligible_branches FOR EACH ROW EXECUTE FUNCTION validate_rate_draft();
