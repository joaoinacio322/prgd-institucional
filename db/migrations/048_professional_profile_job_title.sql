ALTER TABLE professional_profiles
  ADD COLUMN IF NOT EXISTS job_title varchar(120) NOT NULL DEFAULT '';
