# Patient monitoring platform

Technical exercise for Likita Care: simulated monitors send SpO2 and temperature over MQTT. A NestJS
backend stores them in PostgreSQL **without losing any**, an Angular app shows vitals and alarms in
real time (with sound) and sends commands to the monitors.

Hard limits: 24 h after the brief arrives, about 8 h of work. The author must be able to explain and
modify every line live during a 1 h 30 debrief.

## Order of authority

1. The brief, in `docs/brief/` (with the mockups).
2. The starter project: its structure, versions, scripts and conventions.
3. `docs/REQUIREMENTS.md`, extracted from the brief.
4. This file, the skills, `docs/PLAN.md` and `kit/`.

The kit was written BEFORE the brief arrived. Topics, payloads, thresholds, table names and library
choices in it are assumptions. When they disagree with the brief or the starter, the kit is wrong:
follow the brief, and say so.

## Rules

- A small scope that is solid beats a large one that is unfinished. Nothing that was not asked for.
- Code, comments, commits and docs in **English**. Everything the user sees in the UI in **French**.
- TypeScript strict. No `any`, no disabled lint rule without a written reason.
- Never invent a medical threshold, a topic or a payload field. Missing from the brief: take the
  simplest reading, record it under "Assumptions" in `docs/REQUIREMENTS.md`, and report it.
- Check library APIs against the installed version and its official docs, not from memory.
- Simple code: no abstraction with a single use, no CQRS, Kafka, Redis or microservices.
- Comments explain why, not what.
- Never commit secrets. Never log patient names or full payloads.
- Never claim that something works without having run it. Show the command and its result.

## Invariants (breaking one is a bug)

1. An MQTT message is acknowledged only after its PostgreSQL transaction is committed.
2. Receiving the same message twice changes nothing.
3. A message we cannot interpret is stored in `rejected_message`, never dropped, never blocking.
4. A reading and the alarm it triggers are committed in the same transaction.
5. Real-time events are emitted after the commit. The UI state can always be rebuilt through REST.
6. A command is in the database before it is published. The UI shows its real status.
7. A value that is stale or missing never looks like a normal one.

## Workflow

Follow `docs/PLAN.md` step by step with the `step-commit` skill: one step, checks, one or more small
commits, push. Never start a step while the previous one is red.

| Work | Skill |
|---|---|
| Receiving MQTT | `mqtt-ingestion` |
| Schema, migrations, queries | `postgres-data` |
| Modules, REST, WebSocket, errors, config | `nestjs-backend` |
| Alarm rules and life cycle | `alarm-engine` |
| Sending commands | `device-commands` |
| UI, real time, sound | `angular-frontend` |
| Any test | `testing` |
| Before steps 11 and 13 | `security-review` |
| README, AI_USAGE, final check | `submission` |
