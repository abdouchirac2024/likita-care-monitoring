---
name: submission
description: Write README.md and AI_USAGE.md, verify from a clean clone and prepare the final commit hash. Use for steps 12 and 13 of the plan.
---

# Submission

Required: README.md in English (run, architecture, choices and trade-offs, what next), AI_USAGE.md,
and by e-mail: repository link, commit hash, real time spent.

## README.md

1. What it is, in two sentences, and one screenshot
2. Run: the fewest commands possible, copied from a terminal where they worked; URLs; tests
3. Architecture: one Mermaid diagram of the path of a reading, and of a command
4. No data loss: each failure (backend, database, broker, network) and what happens. Chaos test output
5. Choices and trade-offs: choice, reason, what was given up
6. Known limits, including the broker crash window and the assumptions made
7. What I would do next, by priority

Short and factual. Nothing that is not in the code.

## AI_USAGE.md

The truth, checked with the author: tools used, what each one was used for, the kit prepared with
Claude before the brief (`CLAUDE.md`, skills, plan, reference code, compose and schema), what was
generated, what the author reviewed, changed or rejected, how it was verified. Ask the author for
what you cannot know. Do not invent a human contribution.

## Final check

1. Clone the pushed repository into a new folder, follow the README literally, with empty volumes
2. Vitals move, an alarm rings, it can be acknowledged, a command is confirmed, a page reload keeps the state
3. Lint, tests, build and chaos test pass
4. `kit/` is deleted (what was useful now lives in the project), no TODO left
5. Repository reachable by the evaluator: public, or access given (test in a private window)
6. Merge into `main`, push, then give the author `git rev-parse origin/main` and the total of real
   durations from `docs/PLAN.md`. The author adds their own preparation and review time.

The author sends the e-mail, with at least two hours of margin.
