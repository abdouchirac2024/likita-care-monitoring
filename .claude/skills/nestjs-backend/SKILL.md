---
name: nestjs-backend
description: Conventions for the NestJS backend, covering modules, configuration, validation, REST, WebSocket, errors, logs and health checks. Use for any backend code.
---

# NestJS backend

Keep the starter layout. Default when it says nothing:

```
backend/src/
  config/        environment validated at startup, the app refuses to start when it is invalid
  database/      connection, migrations
  patients/      REST read side
  telemetry/     MQTT consumer, ingestion, history
  alarms/        rules (pure functions), life cycle, REST
  commands/      outbox, dispatcher, device acknowledgements, REST
  realtime/      WebSocket gateway
  health/        /health/live and /health/ready
```

- Controllers and gateways translate protocols. Logic sits in services, rules in pure functions.
- Input: global `ValidationPipe` with `whitelist`, `forbidNonWhitelisted` and `transform`. MQTT and
  WebSocket inputs are validated as strictly as HTTP ones.
- Never return an entity directly: map it to a response type.
- Errors: correct status codes (400, 404, 409, 429), no stack trace or SQL in responses.
- Logs: structured, with monitor id and message key, no patient name, no full payload.
- `/health/ready` checks PostgreSQL **and** that the MQTT subscription is granted.
- Shutdown on SIGTERM: stop reading MQTT, finish or abandon the current message, close the pool.
- An unhandled rejection must end the process: the restart is safe because nothing unsaved was acknowledged.

## Real time

Use what the starter offers. Default: Socket.IO gateway, server to client only. Commands go through
REST, for validation and status codes.

- Emit after commit, from the result of the ingestion, never from inside the transaction.
- Events: `reading.created`, `alarm.changed`, `command.changed`, `monitor.changed`. Each carries the
  full new state of the object and its id, so receiving it twice is harmless.
- A lost WebSocket event must not matter: on each (re)connection the client reloads a REST snapshot.
- Restrict the WebSocket origin: CORS of the HTTP app does not cover it.
