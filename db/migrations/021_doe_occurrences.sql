-- Histórico recebido do monitor. Não associa nomes a cadastros e não aplica atos.
CREATE TABLE doe_occurrences (
  id uuid PRIMARY KEY,
  external_id text NOT NULL UNIQUE CHECK (external_id ~ '^doe-v1-[a-f0-9]{64}$'),
  -- JSON canônico escapado: preserva NUL/surrogates aceitos pelo contrato v1,
  -- que não podem ser representados diretamente em jsonb no PostgreSQL.
  payload_json text NOT NULL CHECK (octet_length(payload_json) <= 65536),
  -- Somente projeção de busca, nunca substitui a evidência original.
  search_data jsonb NOT NULL CHECK (coalesce(
    jsonb_typeof(search_data)='object' AND search_data->>'versaoEsquema'='1'
    AND search_data->>'externalId'=external_id,false)),
  received_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX doe_occurrences_received ON doe_occurrences(received_at DESC,id DESC);
-- Data textual YYYY-MM-DD conforme contrato; preserva inclusive anos aceitos pelo monitor.
CREATE INDEX doe_occurrences_publication ON doe_occurrences(
  (search_data->>'dataPublicacao') DESC NULLS LAST,received_at DESC,id DESC);
