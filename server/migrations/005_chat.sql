CREATE TABLE chat_attempts (
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  attempted_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX attempts_by_user ON chat_attempts(user_id);

CREATE TABLE chat_messages (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  match_id text NOT NULL REFERENCES matches,
  user_id uuid NOT NULL REFERENCES users,
  name text NOT NULL,
  body text NOT NULL CHECK (length(body) BETWEEN 1 AND 280),
  sent_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX recent_chat ON chat_messages(match_id,id);
