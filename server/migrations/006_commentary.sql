CREATE TABLE commentary (
  version text NOT NULL,
  facts text NOT NULL,
  reviewed text[] NOT NULL CHECK (cardinality(reviewed) >= 2),
  generated text[] CHECK (cardinality(generated) = 2),
  PRIMARY KEY (version, facts)
);
