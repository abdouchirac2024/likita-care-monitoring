# Requirements

Extracted from the brief e-mail (18 Dec 2026, 20:12) and `docs/SIMULATEUR.md`.
Deadline: **19 Dec 2026, 20:12**. Estimated effort: ~8 h.

## 1. Source of truth

The simulator owns the MQTT broker, the monitors and the alarm rules. We receive, store, display
and command. We never compute an alarm ourselves.

| Topic | Direction | Rate |
|---|---|---|
| `monitors/{deviceId}/vitals` | simulator → us | 5 msg/s per monitor, 5 monitors = **25 msg/s** |
| `monitors/{deviceId}/alerts` | simulator → us | on `raised` and on `cleared` |
| `monitors/{deviceId}/commands` | us → simulator | on demand |

Broker: **MQTT 3.1.1**, anonymous, `mqtt://localhost:1883`, `retain: false`.
Monitors: `MON-001`..`MON-005`, patients `PAT-0001`..`PAT-0005`.
Payload types are given in `packages/contracts/index.d.ts` — use them, do not retype them.

## 2. Functional requirements

### Ingestion
- R1. Subscribe to `monitors/+/vitals` and `monitors/+/alerts` with QoS 1.
- R2. Store every vitals message and every alert, with its details.
- R3. Receiving the same message twice stores it once (**one test must prove this**).
- R4. A message we cannot interpret is kept aside, never dropped, never blocking.

### REST API (minimum required by the brief)
- R5. `GET` monitors with their latest values.
- R6. `GET` history of one monitor over a period, **paginated**.
- R7. `GET` alarms, active and past.
- R8. `POST` a command to a monitor: set a threshold, start/stop sending, choose parameters.
- R9. Errors never expose the technical cause to the user; details go to the logs.

### Real time
- R10. Push new vitals and alerts to the UI (WebSocket or SSE — our choice).

### Frontend
- R11. Dashboard of the 5 monitors: patient, SpO2, temperature, live.
- R12. An alarm is immediately visible, and **not by colour alone** (icon + text).
- R13. Explicit states: loading, no data, probe disconnected, monitor stopped, server connection lost.
- R14. A panel to set an alarm threshold and to start/stop sending.
- R15. Patient detail screen (the most demanding one): period selector (1 min / 15 min / 1 h), live
  tracking, hover cursor, alarm markers and threshold line on the charts, threshold preview before
  applying, event log, alarm timeline, acknowledgement **with a mandatory reason**.
- R16. Angular modern style: standalone components, signals, new control flow.
- R17. Generic error message: « Un incident est survenu, réessayez plus tard ou contactez le support. »

### Sound (mandatory)
- R18. `critical` threshold alarm → `alarm-critical.wav` loops while the alarm is active and not
  acknowledged.
- R19. `technical` alarm → `alarm-technical.wav`, a different sound.
- R20. **One sound at a time**, critical wins over technical.
- R21. "Couper le son 2 min": sound stops, the alarm stays visible. A **new** alarm restarts the
  sound immediately. After 2 minutes the sound resumes if the alarm is still active.
- R22. Sound state (active, muted, time left) is always visible.
- R23. Sound stops when the alarm is `cleared`.
- R24. Browsers block audio before a user gesture: an « Activer le son » button, and a clear warning
  while sound is not active.

### Tests
- R25. Unit tests on message handling, storage and alarms.
- R26. At least one test proving a message received twice is not stored twice (= R3).

### Bonus, only if the rest is done
- B1. 60-second curve per monitor.
- B2. Alarm acknowledgement by a caregiver (who and when).
- B3. Missing-message detection using `sequence`.
- B4. `docker compose up` starting everything, API and web included.

## 3. Decisions

| Decision | Choice | Why |
|---|---|---|
| Database access | **`pg` driver + hand-written SQL** | The no-loss guarantee lives in the transaction, the `ON CONFLICT` and the `DISTINCT ON`. No layer between us and them, and every line is defensible live. |
| Migrations | Plain `.sql` files run by a small script | Smallest thing that works; no ORM metadata to explain. |
| Real time | Socket.IO gateway (server → client only) | Commands go through REST, for validation and status codes. |
| Alarms | Stored as received; we track the life cycle (`raised` → `cleared`), we never recompute | The simulator owns the rules. |

## 4. Idempotency key

`(device_id, sequence, timestamp)`:
- a redelivery carries the same three values → ignored by the unique constraint;
- the simulator restarting replays `sequence: 1` with a **different** `timestamp` → stored.

Alerts are keyed on `(alert_id, state)`: one row for `raised`, one for `cleared`.

## 5. Measured facts (verified on this machine, 18 Dec 2026)

- `clean: false` + a stable `clientId` + QoS 1 **does** make their broker queue for an offline
  session: 10 s offline → 0 gap; **90 s offline (~2250 messages) → 0 gap** (`sequence` continuous).
- MQTT.js 5.18, QoS 1: `client.emit('message')` fires **before** `handleMessage`, so a plain
  `on('message')` listener — and NestJS `@EventPattern` built on it — acknowledges without waiting
  for the handler. Overriding `handleMessage` and calling `done()` after COMMIT sends the PUBACK
  after the commit.

## 6. Assumptions

- A1. `sequence` restarts at 1 when the simulator restarts (documented) — handled by A4's key.
- A2. The brief's threshold example (« température inférieure à 30 °C ») is an illustration, not a
  medical rule. Default simulator thresholds: SpO2 < 90 %, temperature < 35 °C, temperature > 38,5 °C.
- A3. Acknowledgement with a mandatory reason is a UI + API concern only; the simulator knows
  nothing about it.
- A4. "Monitor stopped" is inferred from the absence of vitals, cross-checked with
  `GET http://localhost:8080/monitors` only for debugging, never in production code.

## 7. Where the preparation kit was wrong

| Kit assumption | Reality |
|---|---|
| We configure Mosquitto (persistence, `max_queued_messages`, ACL, auth) | The broker ships inside the simulator image, anonymous, not ours to configure |
| MQTT 5 with `sessionExpiryInterval` | **MQTT 3.1.1**: that property does not exist; `clean: false` alone carries the session |
| We compute alarms from thresholds | The simulator emits `raised` / `cleared` with an `alertId` |
| We invent an idempotency key | `sequence` is provided |
| ~250 msg/s | 25 msg/s |
| Topics `monitors/+/telemetry` | `/vitals`, `/alerts`, `/commands` |
| TypeORM by default | Free choice, to be justified → `pg` |

What survives unchanged: PUBACK after COMMIT, persistent session, QoS 1, unique key with
`ON CONFLICT DO NOTHING`, real-time events emitted after the commit, UI state rebuildable over REST.

## 8. Top risks

1. **The patient detail screen** (R15) is the largest single piece of work and the one they say they
   will judge creativity on. It must not be started last.
2. **The sound state machine** (R18-R24) has more rules than it looks: priority, 2-minute mute with
   countdown, restart on a new alarm, stop on `cleared`, blocked audio. It deserves a pure function
   and its own tests.
3. **25 msg/s × 2 parameters** written one by one is 50 inserts/s. Fine, but the "latest value"
   query must be indexed and the history must be bounded, or the dashboard gets slow under load.

## 9. Correction to §5 — measured again on the real stack (19 Dec, 01:30)

Last night's probe suggested the simulator's broker queued messages for a disconnected
persistent session. **It does not.** Measured on the running API, with `clean: false`, a stable
`clientId`, QoS 1 and a re-subscribe on every connect:

    API stopped 17 s → 85 messages missing per monitor
    API stopped 20 s → 63 messages missing per monitor

The broker keeps neither the subscription nor a queue across a disconnect, and publishes with
`retain: false`. Nothing we can configure changes that: the broker ships inside their image.

So the honest claim is **not** "no message is ever lost end to end". It is:

1. **Nothing is lost once delivered to us** — the PUBACK leaves only after the COMMIT, and a
   redelivery is absorbed by `vital_reading_dedup`.
2. **Everything the broker drops is detected and quantified** through `sequence`, stored in
   `sequence_gap`, and shown in the UI ("aucune perte détectée" / "séquences 1 090 → 1 099").

`clean: false` is kept: it costs nothing and is correct against a broker that does honour it.
