---
name: postgres-data
description: PostgreSQL schema, migrations, indexes, transactions and queries for the monitoring platform. Use when creating or changing a table, a migration or a query.
---

# PostgreSQL

Reference schema: `kit/db/schema.sql`, with comments explaining each constraint. Adapt it to the brief first.

- Use the ORM of the starter. None provided: TypeORM with explicit migrations. `synchronize` stays
  off everywhere: it can drop columns, so data.
- Migrations only go forward and run in the one-shot `migrate` service, not in the backend.
- Integrity lives in the database (`UNIQUE`, `CHECK`, foreign keys, partial unique index for open
  alarms). Code checks are for readable errors, not for correctness.
- `timestamptz` everywhere. Keep both `measured_at` (device) and `received_at` (server).
- `bigint` and `numeric` come back as strings from the `pg` driver: convert explicitly, in one place.
- Readings are append-only.
- Parameterized queries only, also inside a query builder `where` fragment.
- Latest value per patient: `DISTINCT ON (patient_id, vital_type) ... ORDER BY patient_id, vital_type,
  measured_at DESC, id DESC`. Check with `EXPLAIN` on a seeded volume that the index is used.
- History always has a time range and a maximum number of rows.
- Keep `synchronous_commit` on: turning it off breaks the no-loss promise.
- Transactions are short, with no network call inside (no MQTT, no WebSocket).
- Partitioning and TimescaleDB: mention in "what I would do next", do not build.
