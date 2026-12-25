-- Preserve fixture rehearsals while keeping authenticated proof provenance separate.
ALTER TABLE governance_person_enrollments ADD UNIQUE (organization_id,id,person_id);
ALTER TABLE owner_grant_previews ADD COLUMN verified_enrollment_id uuid,
    ADD FOREIGN KEY (organization_id,verified_enrollment_id,person)
        REFERENCES governance_person_enrollments(organization_id,id,person_id);
ALTER TABLE access_review_evidence ADD COLUMN verified_enrollment_id uuid,
    ADD FOREIGN KEY (organization_id,verified_enrollment_id,person)
        REFERENCES governance_person_enrollments(organization_id,id,person_id);
