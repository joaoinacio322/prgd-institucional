CREATE TABLE doe_monitor_cases (
  id uuid PRIMARY KEY,
  external_id text NOT NULL UNIQUE,
  execution_id text NOT NULL,
  document_sha256 text NOT NULL,
  payload jsonb NOT NULL,
  received_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX doe_monitor_cases_edition ON doe_monitor_cases(execution_id,document_sha256,id);

CREATE TABLE doe_monitor_case_completions (
  case_id uuid PRIMARY KEY REFERENCES doe_monitor_cases(id),
  person_id uuid NOT NULL REFERENCES people(id),
  note text NOT NULL,
  completed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='prgd_app') THEN
    GRANT SELECT,INSERT ON doe_monitor_cases,doe_monitor_case_completions TO prgd_app;
  END IF;
END $$;

CREATE TRIGGER doe_monitor_cases_immutable BEFORE UPDATE OR DELETE ON doe_monitor_cases
  FOR EACH ROW EXECUTE FUNCTION reject_audit_mutation();
CREATE TRIGGER doe_monitor_case_completions_immutable BEFORE UPDATE OR DELETE ON doe_monitor_case_completions
  FOR EACH ROW EXECUTE FUNCTION reject_audit_mutation();
