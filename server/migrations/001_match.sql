CREATE TABLE matches (
  id text PRIMARY KEY,
  last_seq integer NOT NULL DEFAULT 0 CHECK (last_seq >= 0),
  game_id integer,
  innings smallint,
  CHECK ((last_seq = 0 AND game_id IS NULL AND innings IS NULL)
      OR (last_seq > 0 AND game_id IS NOT NULL AND innings IS NOT NULL))
);

CREATE TABLE games (
  match_id text NOT NULL REFERENCES matches,
  game_id integer NOT NULL CHECK (game_id > 0),
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  result text CHECK (result IN ('chased', 'defended', 'tie')),
  PRIMARY KEY (match_id, game_id)
);

CREATE TABLE innings (
  match_id text NOT NULL,
  game_id integer NOT NULL,
  number smallint NOT NULL CHECK (number IN (1,2)),
  state jsonb NOT NULL,
  PRIMARY KEY (match_id, game_id, number),
  FOREIGN KEY (match_id,game_id) REFERENCES games
);

ALTER TABLE matches ADD FOREIGN KEY (id,game_id,innings) REFERENCES innings;

CREATE TABLE balls (
  match_id text NOT NULL,
  seq integer NOT NULL CHECK (seq > 0),
  event jsonb NOT NULL,
  game_id integer GENERATED ALWAYS AS ((event->>'gameId')::integer) STORED NOT NULL,
  innings smallint GENERATED ALWAYS AS ((event->>'innings')::smallint) STORED NOT NULL,
  PRIMARY KEY (match_id, seq),
  FOREIGN KEY (match_id,game_id,innings) REFERENCES innings,
  CHECK (event @> jsonb_build_object('type','ball','matchId',match_id,'seq',seq))
);

CREATE INDEX balls_by_game ON balls(match_id,game_id,innings,seq);
INSERT INTO matches(id) VALUES ('demo');
