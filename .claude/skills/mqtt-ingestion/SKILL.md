---
name: mqtt-ingestion
description: Receive MQTT telemetry without losing data (QoS, persistent session, acknowledgement after commit, idempotency, rejected messages). Use for any code or broker setting that touches incoming MQTT messages.
---

# MQTT ingestion without loss

`kit/reference/` holds a tested implementation: `mqtt-consumer.ts` (transport) and
`ingest-telemetry.ts` (storage). Start from it and adapt names, payloads and database access.

## The chain: one weak link is enough to lose data

| Link | Setting | If forgotten |
|---|---|---|
| Publisher | QoS 1 | The effective QoS is the lower of publisher and subscriber. With QoS 0, a network cut loses data and we can only document it |
| Subscription | `qos: 1`, granted QoS checked | Silent downgrade |
| Session | fixed `clientId`, `clean: false`, and with MQTT 5 a `sessionExpiryInterval` | The queue vanishes at each disconnect |
| Broker queue | `max_queued_messages 0` | The default of 1000 drops the rest silently |
| Broker disk | `persistence true`, frequent autosave, a volume | The queue vanishes when the broker restarts |
| Backend | PUBACK **after** COMMIT | A crash or a database outage loses messages |
| Database | unique key and `ON CONFLICT DO NOTHING` | At-least-once delivery creates duplicates |
| Bad message | `rejected_message`, then acknowledge | Lost, or blocks the queue forever |
| First start | simulator starts after the backend is ready | No session yet, so no queue |

## Do not use the NestJS MQTT transport for telemetry

`@MessagePattern` / `@EventPattern` rely on `client.on('message')`, and MQTT.js then acknowledges
without waiting for the handler. Use MQTT.js directly and override `client.handleMessage`: the PUBACK
leaves when its callback is called. Check this again in the installed version
(`mqtt/build/lib/handlers/publish.js`). If the starter imposes the Nest transport, report it first.

Wrap `MqttConsumer` in a provider: start in `onApplicationBootstrap`, stop in
`beforeApplicationShutdown`, with `app.enableShutdownHooks()`.

## Behaviour when the database is down

The current message is retried with backoff and is not acknowledged. MQTT.js reads nothing else
meanwhile, so the keepalive expires and the client reconnects: this is expected. The broker sends the
message again, and the old attempt gives up (`connectionId`). Do not "fix" the resulting warnings.

## Idempotency key, in order of preference

1. A message id or a sequence number from the payload (check whether it restarts from 0 when the
   monitor reboots: if so, include the session or the timestamp).
2. Monitor + device timestamp + vital type, if the clock is precise enough.
3. Neither exists: **do not** hash the payload, two equal readings would be merged and one lost.
   Store both, and document that a redelivery can create a duplicate.

## Reading the brief, look for

Topic names, QoS used by the simulator, retained messages, message ids, clock (device or server,
time zone), out-of-order or duplicated messages, invalid messages sent on purpose, a replay
mechanism, unknown monitors, message rate.

## Measured behaviour of the reference

Mosquitto 2.0.18, MQTT.js 5.18, PostgreSQL 16, about 250 messages/s, real processes:

- backend `kill -9`, then PostgreSQL stopped for 15 s: 6849 sent, 6849 stored, order kept
- the same cuts with a plain `client.on('message')` and a clean session: 5312 of 6847 lost
- plus `kill -9` of the broker: 1 of 8024 lost. Mosquitto acknowledges before writing to disk, so a
  small window remains. Known limit: put it in the README, with the fix (replicated broker, or
  store-and-forward on the device with an application-level acknowledgement)

Redo this test on the real project: `testing` skill.
