CREATE TABLE innings_summaries (
  match_id text NOT NULL,
  seq integer NOT NULL,
  facts jsonb NOT NULL,
  selection jsonb,
  source text NOT NULL CHECK (source IN ('pending','ai','local')),
  PRIMARY KEY (match_id,seq),
  FOREIGN KEY (match_id,seq) REFERENCES balls
);
CREATE INDEX summary_reuse ON innings_summaries(facts) WHERE source='ai';
