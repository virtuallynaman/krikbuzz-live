-- Only on an empty PostgreSQL volume. The API owns its tables, never the cluster.
\getenv password APP_DB_PASSWORD
CREATE ROLE krikbuzz LOGIN PASSWORD :'password';
REVOKE ALL ON DATABASE krikbuzz FROM PUBLIC;
GRANT CONNECT ON DATABASE krikbuzz TO krikbuzz;
GRANT USAGE, CREATE ON SCHEMA public TO krikbuzz;
