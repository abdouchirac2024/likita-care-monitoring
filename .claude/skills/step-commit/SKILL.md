---
name: step-commit
description: How to run one step of docs/PLAN.md, from checks to commit and push. Use for every step and every git commit in this repository.
---

# One step, from start to push

1. Read the step in `docs/PLAN.md` and the skill it names. State the goal in one sentence.
2. Write the code and its tests.
3. Run lint, tests and build for each app touched, then the step's own "Done when" check.
   Red: fix it. Never weaken a test to make it pass.
4. Read the whole `git diff --staged` as a reviewer: secrets, debug code, unused code, French in the
   code, English in the UI.
5. Commit, then `git push`. Check that the push succeeded.
6. Tick the step in `docs/PLAN.md` (in the same commit) with its real duration.
7. Append to `.local/debrief.md` (git-ignored), **in French**: what was done, why this way, the
   rejected alternative, which file to open, one question the interviewer could ask with its answer.
8. Tell the author in French, in five lines at most, what changed and how to see it working.

## Git

- Branch `feat/patient-monitoring`. `main` receives the starter, then the final merge.
- Conventional Commits in English: `feat(ingestion): acknowledge MQTT messages after commit`.
- One idea per commit. Each commit builds. The body says why when it is not obvious.
- Stage files by name, never `git add -A` without reading `git status` first.
- No force push, no rewriting of pushed history. Keep the AI co-author trailer: AI use is allowed and declared.

## When time runs out

If a step exceeds its budget by 50 %, stop and propose a cut, using the cut list in `docs/PLAN.md`.
