CREATE TABLE wicket_alerts (
  endpoint text PRIMARY KEY,
  auth text NOT NULL,
  p256dh text NOT NULL,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '1 hour',
  last_seq integer NOT NULL DEFAULT 0,
  last_sent timestamptz
);
