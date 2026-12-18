---
name: angular-frontend
description: Angular UI in French for vitals, alarms with sound, real-time state and commands. Use for any frontend code or text shown to the user.
---

# Angular frontend

Follow the mockups in `docs/brief/`, and the starter for versions and style. Default: standalone
components, signals, `OnPush`, lazy routes, built-in control flow.

```
frontend/src/app/
  core/       API client, real-time client, alarm sound, configuration
  patients/   dashboard, patient detail
  alarms/     banner, list, acknowledgement
  commands/   form, status
  shared/     presentational components, pipes
```

## State

- One store service with signals, keyed by id. Components read signals and call methods.
- Start and reconnection: connect the socket, buffer its events, load the REST snapshot, then apply
  the buffer. The other order leaves a hole between the two.
- Merge by id, and ignore a reading older than the one displayed (`measuredAt`).
- Limit the points kept for charts. Clean up subscriptions with `takeUntilDestroyed`.

## Showing the truth

- Connection lost: permanent banner "Connexion perdue, données non actualisées", values greyed.
- Silent monitor: "Signal perdu", with the time of the last value. Never a frozen value that looks live.
- No data: "--", never 0. Units always visible. Times in local time, French format.
- Severity is never carried by colour alone: add text or an icon (colour blindness).

## Sound

- Browsers block audio before a user gesture. Show a clear button "Activer les alarmes sonores" and
  keep a visible "Son désactivé" warning until `AudioContext.state === 'running'`. It can be suspended
  again: listen to `statechange`.
- Generate the tone with Web Audio (no file to load, so it also works offline).
- A pure `computed` signal decides: ring while at least one open alarm is not acknowledged. One loop,
  not one sound per event. It stops as soon as the condition is false.
- Losing the connection must not silently stop a ringing alarm.
- Test the decision (a pure function) and the blocked-audio state.

## Quality

- UI text in French, in the templates. Code in English.
- Loading, empty and error states on each screen. A failed command says why, in French.
- Buttons are `<button>`, keyboard works, alarms use `role="alert"`.
- No `innerHTML`, no `bypassSecurityTrust*`.
