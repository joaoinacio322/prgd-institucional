-- Recebimento/evidência em doe_occurrences permanecem imutáveis.
CREATE TABLE doe_occurrence_reads (
  occurrence_id uuid NOT NULL REFERENCES doe_occurrences(id),
  person_id uuid NOT NULL REFERENCES people(id),
  read_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(occurrence_id,person_id)
);
CREATE INDEX doe_reads_person ON doe_occurrence_reads(person_id,occurrence_id);

CREATE TABLE doe_occurrence_reviews (
  occurrence_id uuid PRIMARY KEY REFERENCES doe_occurrences(id),
  status text NOT NULL DEFAULT 'pendente' CHECK(status IN ('pendente','validado','descartado')),
  version integer NOT NULL DEFAULT 0 CHECK(version>=0)
);
CREATE INDEX doe_reviews_status ON doe_occurrence_reviews(status,occurrence_id);

CREATE TABLE doe_occurrence_decisions (
  id uuid PRIMARY KEY,
  occurrence_id uuid NOT NULL REFERENCES doe_occurrences(id),
  version integer NOT NULL CHECK(version>0),
  action text NOT NULL CHECK(action IN ('validar','descartar','reabrir')),
  previous_status text NOT NULL,
  new_status text NOT NULL,
  author_id uuid NOT NULL REFERENCES people(id),
  author_name text NOT NULL,
  membership_id uuid NOT NULL REFERENCES memberships(id),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  observation text CHECK(observation IS NULL OR (length(btrim(observation))>0 AND length(observation)<=2000)),
  decided_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(occurrence_id,version),
  CHECK((action='validar' AND previous_status='pendente' AND new_status='validado')
     OR (action='descartar' AND previous_status='pendente' AND new_status='descartado' AND observation IS NOT NULL)
     OR (action='reabrir' AND previous_status IN ('validado','descartado') AND new_status='pendente' AND observation IS NOT NULL))
);
CREATE INDEX doe_decisions_history ON doe_occurrence_decisions(occurrence_id,version DESC);
-- As ocorrências antigas e futuras sem revisão são pendentes, versão zero.
-- Não há alteração ou conversão da evidência recebida.
