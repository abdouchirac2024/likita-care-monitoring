# Plan

About 8 h. Priority: **P1** must be perfect, **P2** expected, **P3** if time allows.
Adjust it in step 0, once the brief is known. Each step ends with a push (`step-commit` skill).

| # | Step | Prio | Budget | Commits | Done when |
|---|---|---|---|---|---|
| 0 | Read the brief, the simulator code, the starter and the mockups. Write `docs/REQUIREMENTS.md`: numbered requirements, MQTT contract, thresholds, assumptions, conflicts with the kit. **Stop: the author validates** | P1 | 40 min | `docs: extract requirements from the brief` | The author said yes |
| 1 | Starter runs untouched, on `main`, then branch `feat/patient-monitoring` | P1 | 15 min | `chore: import starter project`, `chore: add Claude Code setup` | Their own commands work |
| 2 | Docker: PostgreSQL, hardened Mosquitto, `.env.example` | P1 | 25 min | `build: add PostgreSQL and persistent Mosquitto` | Services healthy; the simulator publishes |
| 3 | Schema, migrations, seed, validated configuration | P1 | 35 min | `feat(database): add schema and migrations` | Migration runs on an empty database; a double insert is refused |
| 4 | Ingestion: acknowledge after commit, idempotent, rejected messages | P1 | 70 min | `feat(ingestion): ...`, `test(ingestion): ...` | Integration tests green; simulator data in the database |
| 5 | Chaos test | P1 | 30 min | `test: prove no data loss across outages` | 0 lost with backend, PostgreSQL and broker restarted |
| 6 | Alarm engine, in the ingestion transaction | P1 | 45 min | `feat(alarms): ...` | Boundary, late and duplicate tests green |
| 7 | REST snapshot, history, acknowledgement; WebSocket; health | P1 | 45 min | `feat(api): ...`, `feat(realtime): ...` | Events arrive after commit; API tests green |
| 8 | Dashboard from the mockups, live, with lost connection and lost signal | P1 | 70 min | `feat(ui): show live vitals` | Cutting the backend shows the banner; it recovers alone |
| 9 | Alarm UI and sound | P1 | 35 min | `feat(ui): add audible alarms` | It rings, acknowledging silences it, blocked audio is visible |
| 10 | Commands: outbox, dispatcher, device answer, UI status | P1 | 60 min | `feat(commands): ...`, `feat(ui): send monitor commands` | Broker stopped: the command waits, then leaves, or expires |
| 11 | Security review, Dockerfiles, CI | P2 | 35 min | `build: ...`, `ci: ...`, `fix(security): ...` | Checklist done; the whole stack starts with one command |
| 12 | README, AI_USAGE | P1 | 30 min | `docs: ...` | Commands copied from a working terminal |
| 13 | Clean clone, delete `kit/`, merge, hash | P1 | 20 min | `chore: remove preparation kit` | `submission` checklist done |

Total: 9 h 15 if everything is built. To stay at 8 h, use the cut list.

## Cut list, first to go first

1. CI, then containers for the two apps (if the brief does not ask for them)
2. History charts: a simple list or sparkline
3. Frontend tests other than the store and the sound
4. Advanced command features: keep one command, complete from end to end

Never cut: acknowledgement after commit, idempotency, ingestion and alarm tests, lost connection
display, README, the clean clone.
