BEGIN;

ALTER TABLE animals
  ADD COLUMN vaccination_status VARCHAR(30) NOT NULL DEFAULT 'Unknown',
  ADD COLUMN spay_neuter_status VARCHAR(30) NOT NULL DEFAULT 'Unknown',
  ADD COLUMN general_health_summary TEXT,
  ADD COLUMN dietary_requirements TEXT,
  ADD COLUMN behavioral_summary TEXT,
  ADD COLUMN special_care_requirements TEXT,
  ADD COLUMN health_summary_version INTEGER NOT NULL DEFAULT 0,
  ADD CONSTRAINT animals_vaccination_status_check CHECK (vaccination_status IN ('Unknown', 'UpToDate', 'NotUpToDate')),
  ADD CONSTRAINT animals_spay_neuter_status_check CHECK (spay_neuter_status IN ('Unknown', 'Spayed', 'Neutered', 'Intact')),
  ADD CONSTRAINT animals_health_summary_version_check CHECK (health_summary_version >= 0);

COMMIT;
