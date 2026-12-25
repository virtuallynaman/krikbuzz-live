-- One independent allowance per task so background work cannot spend chat capacity.
CREATE TABLE ai_usage (
  day date NOT NULL,
  task text NOT NULL CHECK (task IN ('chat','ask','commentary')),
  attempts integer NOT NULL,
  millineurons integer NOT NULL CHECK (millineurons >= 0),
  PRIMARY KEY (day, task)
);
