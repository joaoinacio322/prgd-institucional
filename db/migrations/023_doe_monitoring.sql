-- Histórico recebido é imutável. A projeção por execução é reconstruída por sequência.
CREATE TABLE doe_monitor_runs (
  id uuid PRIMARY KEY,
  execution_id text NOT NULL UNIQUE,
  sort_epoch bigint NOT NULL DEFAULT 0,
  start_known boolean NOT NULL DEFAULT false,
  target_date text,
  worked_dates text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'nao_informada',
  has_results boolean,
  attention boolean NOT NULL DEFAULT false,
  summary jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX doe_monitor_runs_recent ON doe_monitor_runs(start_known DESC,sort_epoch DESC,id DESC);
CREATE INDEX doe_monitor_runs_filter ON doe_monitor_runs(status,target_date,sort_epoch DESC);
CREATE TABLE doe_monitor_events (
  id uuid PRIMARY KEY,
  external_id text NOT NULL UNIQUE CHECK(external_id ~ '^doe-monitor-v1-[a-f0-9]{64}$'),
  run_id uuid NOT NULL REFERENCES doe_monitor_runs(id),
  sequence bigint NOT NULL CHECK(sequence BETWEEN 1 AND 9007199254740991),
  registered_epoch bigint NOT NULL,
  event_type text NOT NULL,
  payload_json text NOT NULL CHECK(octet_length(payload_json)<=16384),
  event_data jsonb NOT NULL,
  received_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX doe_monitor_events_order ON doe_monitor_events(run_id,sequence,registered_epoch,external_id);
CREATE INDEX doe_monitor_events_queue ON doe_monitor_events(registered_epoch DESC,external_id DESC)
  WHERE event_type='entregas_verificadas';
-- Correlação por recebimento auditado, sem interpretar novamente a evidência original.
CREATE INDEX doe_monitor_receipt_document ON audit_events((details->>'documentSha256'),resource_id)
  WHERE action='doe.occurrence_received' AND resource_type='doe_occurrence';
