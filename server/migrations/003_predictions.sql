-- The opening over can be chosen before the new game has a first delivery.
CREATE TABLE predictions (
  match_id text NOT NULL REFERENCES matches,
  game_id integer NOT NULL CHECK (game_id > 0),
  innings smallint NOT NULL CHECK (innings IN (1,2)),
  over_number smallint NOT NULL CHECK (over_number BETWEEN 1 AND 5),
  user_id uuid NOT NULL REFERENCES users,
  bucket text NOT NULL CHECK (bucket IN ('0-5','6-10','11+')),
  points smallint CHECK (points IN (0,3,10)),
  over_runs integer CHECK (over_runs >= 0),
  voided boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, game_id, innings, over_number, user_id),
  CHECK ((points IS NULL) = (over_runs IS NULL)),
  CHECK (NOT voided OR points IS NULL)
);
