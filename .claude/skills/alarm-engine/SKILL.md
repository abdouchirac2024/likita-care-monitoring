---
name: alarm-engine
description: Alarm rules, life cycle and edge cases (thresholds, hysteresis, late data, missing signal, acknowledgement). Use when computing, storing or changing alarms.
---

# Alarm engine

A pure function decides, a service writes. No database, clock or MQTT inside the function:

```ts
evaluate(reading, rules, openAlarm: Alarm | null): 'RAISE' | 'ESCALATE' | 'RESOLVE' | 'NONE'
```

- Thresholds come from the brief, in one configuration object. Never choose a medical value yourself.
- Write the boundary cases (equal to the threshold) as tests first, quoting the brief.
- Hysteresis or a delay (avoids an alarm that flickers around a threshold): only if the brief asks or
  allows it, because it postpones an alert. Otherwise propose it in the README.

## Life cycle

Two independent facts: is the condition still true (`resolved_at`), has a caregiver seen it
(`acknowledged_at`).

- Acknowledging silences the sound. It does not resolve the alarm.
- Back to normal resolves it. Whether an unacknowledged alarm then stays visible: follow the brief;
  by default keep it in the history.
- Escalation from WARNING to CRITICAL makes an acknowledged alarm ring again.
- Acknowledging is idempotent: a second call keeps the first timestamp.

## Edge cases to handle and test

- **Late reading**, older than the latest one for this patient and vital: store it, but do not let it
  open or close an alarm. Typical after a reconnection.
- **Backlog after an outage**: alarms are evaluated in order. Check that the UI does not ring for
  alarms already resolved during the catch-up.
- **Duplicate**: no evaluation (nothing was inserted).
- **Two writers**: the partial unique index `alarm_one_open_idx` decides. Use `ON CONFLICT DO NOTHING`.
- **No signal**: no reading for N seconds is a state to show ("Signal perdu"), not a normal value.
  Compute it from the server clock. N comes from the brief.
- **Value physically impossible** (sensor off): not an ordinary threshold alarm. Follow the brief.
