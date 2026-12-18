---
name: testing
description: Testing strategy for unit, integration, end-to-end and data-loss chaos tests. Use when writing any test or proving that no data is lost.
---

# Testing

Test what would hurt a patient or lose data. Do not chase coverage: no test for getters or wiring.

1. **Pure functions** (fast, many cases): alarm rules including boundaries, payload validation,
   command transitions, sound decision.
2. **Integration with a real PostgreSQL** (Testcontainers, or the compose one with a separate
   database), because mocks would hide the constraints:
   - the same message twice gives one reading and one alarm
   - an invalid message ends up in `rejected_message` with its exact bytes
   - an error while writing the alarm rolls back the reading
   - a late reading does not change alarms
   - two concurrent evaluations open one alarm
3. **MQTT acknowledgement with a real broker**: while the handler fails, no PUBACK. After it
   succeeds, exactly one row.
4. **API**: validation errors, 404, acknowledgement twice, same command id twice.
5. **Frontend**: store (snapshot, buffered events, old reading ignored), "Signal perdu", sound.

A test must fail when the behaviour breaks: break the code once to check the important ones.
No `sleep` to wait for something: poll a condition with a timeout.

## Proving "no data loss": `scripts/chaos-test.mjs`

Run on the full compose stack, with a small publisher of our own that numbers its messages:

1. publish continuously with QoS 1, counting messages
2. `docker compose kill -s SIGKILL backend`, wait, start it
3. `docker compose stop postgres` for 20 s, start it
4. `docker compose restart mosquitto`
5. stop publishing, wait until the number of rows is stable
6. compare the sent ids with the stored ids: print lost, duplicated, out of order

Put the real output in the README. If it loses messages, fix the cause or document the limit: never
hide the figure. It needs a monitor dedicated to the test, to keep the real data clean.
