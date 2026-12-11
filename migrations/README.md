# Migrations

`0001_initial_schema.sql` holds every `CREATE TABLE` / `CREATE INDEX`
statement the worker runs at boot (`initialize()` in `src/worker/index.ts`
plus the schema arrays in the route modules). It is the same SQL, extracted
so the remote database can be prepared before the first deploy:

    npx wrangler d1 execute rook-chess --remote --file=migrations/0001_initial_schema.sql

Every statement uses `IF NOT EXISTS`, so running it twice is safe. The
worker also creates the tables itself on first request.
