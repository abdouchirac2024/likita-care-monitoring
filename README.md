# Vital signs monitoring platform

Five simulated patient monitors publish SpO2 and temperature over MQTT, five times a second
each. A NestJS API stores every message in PostgreSQL, tracks the alarms the monitors raise,
and pushes both to an Angular dashboard that rings when a patient needs attention and can send
commands back to the monitors.

Built from the [starter](https://gitlab.com/maitre.imms/likitacare-open) for the Likita Care
technical exercise.

![Overview of the five monitors](docs/images/overview.png)

The patient detail screen carries the period selector, both charts with their threshold line,
out-of-range band and alarm markers, a live threshold preview, the event log and the alarm
timeline:

![Patient detail](docs/images/patient-detail.png)

## Run it

Prerequisites: Docker with Compose. Node.js 24 (npm 11) as well for the development loop.

### Everything in containers

```bash
cp .env.example .env            # the defaults work as they are
docker compose up -d            # PostgreSQL, simulator, migrations, API and web
```

Open <http://localhost:8081>. Migrations run once in their own one-shot service before the API
starts, and the API is marked healthy only when PostgreSQL answers *and* the MQTT subscription
has been granted at QoS 1, so the web container never starts against a half-ready backend.

### Development loop

```bash
cp .env.example .env
npm ci
docker compose up -d db simulator   # only the two dependencies
npm run migrate -w @starter/api
npm run dev                          # API on :3000, web on :4200
```

Open <http://localhost:4200>. Both paths can run side by side: the containerised API publishes
no port of its own, and the web container listens on 8081 rather than 4200.

In either case, click **Activer le son** once — browsers refuse to play audio before a user
gesture, and the header says so until you do.

> Run only one API at a time against the broker. Two instances share the MQTT `clientId` and
> would disconnect each other; the fix is MQTT 5 shared subscriptions, which this broker does
> not speak.

| What | Where |
|---|---|
| Web app (containers) | <http://localhost:8081> |
| Web app (dev) | <http://localhost:4200> |
| API (dev) | <http://localhost:3000/api/health> · `/api/health/ready` |
| Simulator state (debug) | <http://localhost:8080/monitors> |

```bash
npm test                        # 43 API tests + 15 web tests
npm run lint
npm run build
npm run chaos-test              # outage measurements, see "No data loss" below
```

`npm run chaos-test` stops PostgreSQL and freezes the broker while the monitors keep
publishing. It needs the stack running and takes about 90 seconds.

## Architecture

```mermaid
flowchart LR
  SIM["Simulator<br/>5 monitors + MQTT broker"]
  subgraph API["NestJS API"]
    C["MqttConsumer<br/>QoS 1, clean:false"]
    I["IngestionService"]
    P["SimulatorStateService<br/>polls /monitors"]
    O["CommandsService<br/>outbox + dispatcher"]
    G["Socket.IO gateway"]
  end
  DB[("PostgreSQL")]
  WEB["Angular<br/>store with signals"]

  SIM -- "vitals / alerts" --> C --> I
  I -- "one transaction" --> DB
  I -- "after COMMIT" --> G --> WEB
  WEB -- "REST snapshot" --> DB
  WEB -- "POST /api/commands" --> O --> DB
  O -- "QoS 1, retain:false" --> SIM
  P --> DB
  SIM -. "HTTP state" .-> P
```

**The path of one reading.** The consumer receives it, validates topic and payload, opens one
short transaction: insert the reading, detect a hole in `sequence`, touch the monitor. The
PUBACK leaves only once that transaction is committed. The real-time event is emitted after
the commit, never from inside it.

**The path of one command.** The browser generates a UUID and posts it. The API writes the row
first, then a dispatcher publishes it with QoS 1 and no `retain`. `SENT` means the broker has
it; `CONFIRMED` means the simulator's own state now matches what we asked for.

## No data loss

The guarantee is stated precisely, because the broker is not ours to configure — it ships
inside the simulator image, speaks MQTT 3.1.1, keeps nothing retained and, as measured below,
no queue for a disconnected session.

> **Nothing is lost once delivered to us, and everything the broker drops is detected,
> counted and shown.**

Three mechanisms carry it:

1. **Acknowledge after commit.** MQTT.js sends the PUBACK from inside the `handleMessage`
   callback, so calling it after `COMMIT` is what makes the promise true. The usual
   `client.on('message')` listener — and the NestJS MQTT transport built on it — fires
   *before* and does not wait, so a crash between delivery and commit would lose the message
   there. Verified in `mqtt@5.18`, `build/lib/handlers/publish.js`.
2. **Idempotency in the database.** `UNIQUE (monitor_id, sequence, measured_at)` with
   `ON CONFLICT DO NOTHING`. A redelivery repeats all three values and changes nothing; a
   simulator restart replays `sequence: 1` with a different `measured_at` and is kept.
3. **Gap detection.** `sequence` increments by one per monitor, so anything the broker never
   delivered leaves a hole. Holes are recorded in `sequence_gap` and surfaced in the UI
   ("aucune perte détectée", "séquences 1 090 → 1 099").

### Measured, on this machine

`npm run chaos-test`, five monitors at five messages per second each:

```
▶ A. stop PostgreSQL for 15 s while the monitors keep publishing

  monitor   | produced | stored | duplicates | detected missing | unaccounted
  ----------|----------|--------|------------|------------------|------------
  MON-001   |      198 |    198 |          0 |                0 |          0
  MON-002   |      198 |    198 |          0 |                0 |          0
  MON-003   |      198 |    198 |          0 |                0 |          0
  MON-004   |      198 |    198 |          0 |                0 |          0
  MON-005   |      198 |    198 |          0 |                0 |          0

▶ B. freeze the broker for 15 s (docker pause)

  MON-001   |      116 |    116 |          0 |                0 |          0
  ... same for the other four

✅ No duplicate, and every message not stored is accounted for in sequence_gap.
```

**PostgreSQL stopped for 15 s costs nothing.** The MQTT connection stays open; the consumer
simply stops acknowledging, the broker holds the messages in the socket, and they are replayed
in order on recovery. This is the reason messages are handled one at a time: it gives
backpressure for free.

**Killing the API process is different.** The TCP connection dies, and the broker keeps no
session, so whatever is published while we are down is gone. Measured separately, twice:

```
API stopped 17 s → 85 messages missing per monitor, 85 recorded in sequence_gap
API stopped 20 s → 63 messages missing per monitor, 63 recorded in sequence_gap
```

Nothing was lost silently. In production the fix is a broker we control, with a persistent
session and `max_queued_messages 0`; `clean: false` is already set, so that works the day the
broker honours it.

### What else was checked

| Failure | Behaviour |
|---|---|
| Same message delivered twice | One row. Covered by a test that fails if `ON CONFLICT` is removed. |
| Unreadable payload | Stored byte for byte in `rejected_message`, never retried, queue keeps moving. |
| A row PostgreSQL refuses (SQLSTATE 22/23) | Kept aside, not retried. Without this one bad row blocks every topic — it happened, and there is now a test for it. |
| Alarm raised before we subscribed | Reconciled from `GET /monitors`. The simulator retains nothing, and its scenarios stay at their worst level, so such an alarm would otherwise never appear. |
| Browser WebSocket drops | The store reloads a full REST snapshot on every reconnection; a lost event changes nothing. |
| Two commands with the same id | The second returns the first. A different body with the same id answers 409. |

## Choices and trade-offs

| Choice | Why | Given up |
|---|---|---|
| `pg` driver and hand-written SQL, no ORM | The guarantee lives in the transaction, the `ON CONFLICT` and the partial unique index. Every line is readable and defensible. | Generated migrations and typed query builders. |
| One row per message, not per parameter | The simulator sends both parameters under one `sequence`. Splitting them would double the write rate and make gap detection impossible. | A row per parameter would suit a monitor that sends them separately. |
| Alarms stored as received, never recomputed | The simulator owns the thresholds and the hysteresis. Recomputing would invent a second source of truth. | We cannot alarm on a rule the simulator does not have. |
| Polling `GET /monitors` every 2 s | The only way to see alarms raised before we subscribed, and the only confirmation a command was applied. | A push mechanism would be lighter; the simulator offers none. |
| Hand-drawn SVG charts | Threshold line, out-of-range band, alarm markers and hover cursor are a few lines of maths. | A charting library would bring zoom and panning for free. |
| Integrity enforced in the database | `UNIQUE`, `CHECK`, and a partial unique index for open alarms. Code checks are for readable errors, not correctness. | Stricter schema, less tolerance for malformed history. |

## Known limits

- **Messages published while the API is down are lost at the broker.** They are detected and
  counted, not recovered. See above.
- **The broker is anonymous and unencrypted.** It belongs to the simulator; in production it
  would need TLS and credentials.
- **No authentication.** The brief does not ask for one, so anyone who can reach the API can
  read patient data and send commands. Compose binds PostgreSQL, the broker and the simulator
  to `127.0.0.1` (`BIND_HOST` to override), so nothing is exposed to the local network. In
  production:
  OIDC, caregiver roles, an audit trail on acknowledgements and commands, TLS everywhere, and
  a retention policy for health data.
- **A command is published outside its transaction.** A crash between the write and the publish
  sends it twice; the command id travels in the row so a device could ignore duplicates, but
  the simulator does not read it.
- **Patient demographics are seeded fiction.** Bed, age, gestational weeks and midwife appear
  in the mockups but in no MQTT payload.
- **`measured_at` is the device clock.** Freshness in the UI is judged on the server clock,
  corrected for browser drift, so a monitor with a wrong clock is still shown as live.
- **Acknowledgement records a name typed by the UI**, not an authenticated identity.

## The optional extras, all four

The brief lists four bonuses "only if the rest is done":

| Bonus | Where |
|---|---|
| A trend curve per monitor | Sparklines on every overview card, seeded from REST so a card is never blank, then extended live. |
| Acknowledgement by a caregiver, who and when | `alarm.acknowledged_by` / `acknowledged_at` / `ack_reason`, shown in the alarms table and the event log. |
| Missing-message detection through `sequence` | `sequence_gap`, surfaced as "aucune perte détectée" and "séquences 1 090 → 1 099". |
| `docker compose up` starting everything | The containerised path above. |

## Security

Checked, not assumed:

- every input validated — HTTP body, query and params through a global `ValidationPipe` with
  `whitelist` and `forbidNonWhitelisted`, MQTT topic *and* payload through `zod`;
- all SQL parameterized; the only interpolation left is `CREATE DATABASE` in the test helper,
  which takes no parameters and whose name is matched against `^[a-z][a-z0-9_]{0,40}$`;
- a monitor id can never break out of its topic segment: `^[A-Za-z0-9_-]{1,64}$` in the DTO
  *and* as a `CHECK` on the table, and command topics are built from the id read back from the
  database, never from the request;
- `helmet` on, CORS restricted to `CORS_ORIGIN` for HTTP and for the WebSocket separately;
- rate limits on every route, tighter on the two that write;
- errors return a generic French sentence and a correlation id, never a stack or SQL;
- logs carry the monitor id and a reason, never a patient name or a full payload;
- `npm audit --omit=dev`: 0 vulnerabilities;
- no `innerHTML`, no `bypassSecurityTrust*`, no `eval`;
- `.env` is git-ignored and `.env.example` holds no real value; `docs/brief/` is ignored too.

## What I would do next, by priority

1. **A broker we control**, with a persistent session, `max_queued_messages 0` and disk
   persistence. That turns "detected and counted" into "nothing lost at all".
2. **Authentication and an audit trail**, because acknowledging an alarm and changing a
   threshold are clinical acts.
3. **Batch inserts above a few hundred messages a second.** One transaction per message is
   right at 25/s and would not be at 2 500/s.
4. **Retention and partitioning.** `vital_reading` grows by two million rows a day per ten
   monitors; monthly partitions and a rollup table would keep history queries flat.
5. **A real notification path** — the sound is only heard by whoever is looking at the screen.
