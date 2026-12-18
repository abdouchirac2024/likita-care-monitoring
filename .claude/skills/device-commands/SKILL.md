---
name: device-commands
description: Send commands to monitors reliably with an outbox, statuses, retries, expiry and acknowledgements. Use for anything that publishes to a device.
---

# Device commands

```
POST /commands -> PENDING -> SENT -> ACKNOWLEDGED
                     |         |---> FAILED   (the device answered with an error)
                     '---------'---> EXPIRED  (no answer in time)
```

- The client generates the command `id` (UUID). Retrying the POST with the same id returns the
  existing command (a different body with the same id: 409). The button is disabled while sending.
- The service only inserts a row. A dispatcher publishes, so a broker outage never loses a command.
- Dispatcher: every second, `SELECT ... FOR UPDATE SKIP LOCKED` on due rows, publish with QoS 1 and
  without `retain` (a retained command would run again at each reconnection of the device).
- Publishing sits outside the transaction: a crash between the two sends the command twice. So the id
  travels in the payload for the device to ignore duplicates, and this limit goes in the README.
- `SENT` means "the broker has it". Only the device answer gives `ACKNOWLEDGED`. The UI says so:
  "Envoyée", then "Confirmée".
- The answer may arrive before `SENT` is written: allow `PENDING -> ACKNOWLEDGED`. Enforce every
  transition in the `WHERE` clause, and never leave a final state.
- Expiry is mandatory: an old command must not act on a patient's monitor hours later. With MQTT 5,
  also set `messageExpiryInterval`.
- Types and parameters come from a closed list, validated per type. The topic is built from the
  monitor id **read in the database**, never from raw input (`+`, `#`, `/`).
- If the simulator does not acknowledge commands, stop at `SENT` and do not pretend otherwise.
