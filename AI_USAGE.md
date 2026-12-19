# AI usage

## Tools

| Tool | Used for |
|---|---|
| **Claude Code** (Opus, CLI and VS Code extension) | The whole build: schema, ingestion, API, Angular screens, tests, this documentation. |
| **Claude** (chat), before the brief arrived | A preparation kit: project rules, a step plan, a reference MQTT consumer, a draft PostgreSQL schema and a Docker Compose file. |

Nothing else. No Copilot, no other assistant.

## Declared up front: a kit built before the brief

The day before the exercise, a preparation kit was assembled with Claude, without knowing the
subject beyond the invitation e-mail: `CLAUDE.md`, ten skill files under `.claude/skills/`,
`docs/PLAN.md`, a reference `MqttConsumer`, a draft schema and a hardened Mosquitto setup.
That work is declared separately in the time reported by e-mail.

**Most of its technical assumptions turned out to be wrong**, and the kit itself said to trust
the brief over its own guesses. What survived is listed in `docs/REQUIREMENTS.md` §7; the short
version: the acknowledge-after-commit mechanism survived, every assumption about the broker,
the alarm rules and the message shapes did not.

## How the work was split

**The author decided**, and those decisions shaped everything else:

- `pg` with hand-written SQL rather than Prisma, Drizzle or TypeORM — on the explicit ground
  that the no-loss guarantee must stay defensible line by line at the debrief;
- a single repository built from the starter, kept private;
- the schedule and the scope: ship a reduced perimeter solidly rather than a wide one half-done;
- when to stop and what to cut.

**Claude Code wrote** the implementation under those constraints, ran every command, and
reported real output rather than claims.

**Everything stated as a fact here was measured**, not assumed: the chaos-test table in the
README is the script's own output, the MQTT.js behaviour was read in the installed source, and
the UI was rendered in a headless browser and looked at before being called done.

## Where the tool was corrected or refused

These are the substantive ones. Each is visible in the git history.

**1. A probe said the broker queued messages. It does not.**
A first test, run against the simulator before the API existed, suggested that a disconnected
persistent session kept its queue — 90 seconds offline, zero gaps. Taking that at face value
would have put a false "no message is ever lost" claim in the README. Measuring again on the
real API contradicted it flatly: 17 s of downtime cost 85 messages per monitor, 20 s cost 63.
The earlier probe had re-subscribed on reconnect and read live traffic, which masked the loss.
The README now states the narrower, true guarantee, and `docs/REQUIREMENTS.md` §9 keeps the
correction visible rather than quietly rewriting §5.

**2. A generated validation schema would have frozen the whole ingestion.**
The first `zod` schema accepted any numeric SpO2. The database has `CHECK (spo2 BETWEEN 0 AND
100)`, so a value of 140 would have been refused by PostgreSQL, and the consumer — which
retries until it succeeds — would have retried that one message forever, blocking every other
message behind it. A test written for the bounds caught it; the fix was both to bound the
schema and to treat SQLSTATE 22/23 as permanent and set the message aside.

**3. The same defect, missed a second time, was caught by the chaos test.**
The permanent-error handling above was applied to vitals but not to alerts. Within a minute of
running `npm run chaos-test`, ingestion stopped completely: an alarm left open by a previous
simulator run collided with the partial unique index, and the alert was retried every five
seconds forever. Two fixes and two regression tests followed. This is the clearest example of
why the brief asks for the chaos scenarios: no amount of reading the code had found it.

**4. Command idempotency looked right and was not.**
Retrying a POST with the same id compared payloads with `JSON.stringify`. PostgreSQL reorders
`jsonb` keys, so a legitimate retry never matched and answered 409. Found by exercising the
endpoint rather than by reading it; replaced with a canonical comparison that has its own test.

**5. A chart that said "Chargement…" forever.**
An Angular `effect` depended on the whole monitor object, which the store rebuilds every
second, so it restarted the fetch endlessly. Found by taking a screenshot of the running page
instead of trusting that a successful build meant a working screen.

## How it was verified

- `npm test` — 43 API tests, 13 web tests. The integration ones run against a real PostgreSQL,
  because mocks would hide the constraints the whole design rests on.
- The idempotency test was checked by deliberately removing `ON CONFLICT DO NOTHING` and
  confirming it fails, then restoring it. A test that cannot fail proves nothing.
- `npm run chaos-test` — the table in the README is its unedited output.
- Every screen was rendered in a headless browser and inspected; three real defects were found
  that way.
- `npm run lint`, `npm run build`, and `npx tsc --noEmit` all clean.

## What the author decided, and what that changed

The assistant wrote the code. The decisions that shaped it were not its own, and each one is
visible in the result:

- **`pg` with hand-written SQL, no ORM.** Offered Prisma, Drizzle and TypeORM, the author chose
  the driver, on the explicit ground that the no-loss guarantee has to stay defensible line by
  line during the debrief. That decision is why integrity lives in `UNIQUE`, `CHECK` and a
  partial unique index rather than in a migration generator.
- **One repository, built from the starter, with the monorepo layout left intact.** The
  assistant's preparation kit assumed a different structure; the author overruled it.
- **Private first, public at submission, with the leak disclosed.** The author asked for the
  git history to be scanned before flipping the switch, and chose to tell Likita Care that
  `docs/REQUIREMENTS.md` and `docs/UI-SPEC.md` restate their brief, rather than publish
  quietly.
- **A reduced perimeter, shipped solidly.** The brief says they prefer that, and the author
  held the line: the cut list in `docs/UI-SPEC.md` was agreed before any UI code was written.
- **"Verify, do not claim."** The author asked for a requirement-by-requirement audit rather
  than a summary. That is what surfaced the one missing bonus — `docker compose up` starting
  everything — which was then built.

## Honest state of the review

At the time of writing, the author has directed the work, made the decisions above, and read
the documentation. **A line-by-line reading of the implementation has not yet happened** — it
is scheduled before the debrief, starting with `apps/api/src/ingestion/`, which is where the
no-loss guarantee actually lives.

Saying otherwise would be easy and false, and the debrief would find out in ten minutes. The
brief asks for code the author can explain and modify live; the honest position today is that
the architecture and its trade-offs are understood and were chosen deliberately, and that the
implementation detail is being read before the interview rather than after.

*(Author: replace this paragraph once you have read the code, with what you actually read,
anything you changed yourself, and anything you would have written differently.)*
