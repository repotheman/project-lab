ALTER TABLE security_events ADD COLUMN subject_id uuid REFERENCES users(id);
