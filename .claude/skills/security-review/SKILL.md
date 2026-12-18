---
name: security-review
description: Security checklist for the API, WebSocket, MQTT broker, Docker, secrets and dependencies. Use before steps 11 and 13 of the plan and after adding any endpoint.
---

# Security review

Go through each line, check it by a command or by reading the code, and report "OK", "fixed" or
"accepted, documented in the README". Never write "secure" without having checked.

## Application

- [ ] Every input is validated: HTTP body, query, params, WebSocket, MQTT payload **and topic**
- [ ] Pagination and ranges are bounded; body size limited
- [ ] SQL is parameterized everywhere: search for template strings inside queries
- [ ] Helmet on, CORS limited to `CORS_ORIGIN` (no `*`), same for the WebSocket
- [ ] Rate limit on writing endpoints, commands first
- [ ] Errors reveal neither stack, SQL nor paths
- [ ] Monitor id cannot inject an MQTT topic (`/`, `+`, `#`)
- [ ] No `innerHTML`, `eval` or sanitizer bypass

## Authentication

Follow the brief. If it does not ask for it, do not build a login: state clearly in the README that
anyone reaching the API can read patient data and send commands, that ports are therefore bound to
127.0.0.1, and what would be done in production (OIDC, caregiver roles, audit log of
acknowledgements and commands, TLS everywhere, encryption and retention of health data).

## Infrastructure

- [ ] Mosquitto: no anonymous access, ACL per user. If the simulator cannot authenticate, allow
      anonymous access on 127.0.0.1 only, and document it
- [ ] Ports published on 127.0.0.1 only
- [ ] Containers run as non-root, with a healthcheck
- [ ] `.env` is ignored, `.env.example` has no real value
- [ ] Secrets in history: `docker run --rm -v "$PWD:/repo" ghcr.io/gitleaks/gitleaks:latest git /repo`
- [ ] `npm audit --omit=dev` in both apps: fix high and critical, never with a blind `--force`
- [ ] No patient name and no credential in the logs: run the stack and read them
