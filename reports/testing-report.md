# Librentis LHPK6019 Test Report

**Environment:** local Librentis app, Node.js 26.13.1, backend test fixtures in memory, existing MongoDB `librentis` for read-only system checks, Docker frontend at `http://localhost:8080/`.

**Data safety:** CRUD integration tests use an in-memory adapter with the real Mongoose schemas and actual Express routes. They do not connect to the live catalog. System checks use reads plus deliberately unauthorized/invalid requests. No successful write request was sent to MongoDB.

## Automated backend tests

Command: `npm.cmd test --prefix server`

| Test case | Expected result | Actual result |
|---|---|---|
| Reject missing or undersized JWT secret | Authentication configuration is rejected | PASS |
| Save and reload favourites, reading list and review through user routes | In-memory user retains submitted library values | PASS |
| Verify signed session claims | Issuer, audience, subject and role validate | PASS |
| Require a session cookie on protected user routes | Anonymous request is rejected | PASS |
| Enforce admin role | Normal user denied; admin allowed | PASS |
| Register, login, restore session and logout | In-memory auth lifecycle succeeds; password is hashed | PASS |
| Book create/read/update/delete and invalid update | Valid operations succeed, invalid schema input returns 400, deleted record returns 404 | PASS |
| E-Book create/read/update/delete and invalid update | Valid operations succeed, invalid schema input returns 400, deleted record returns 404 | PASS |
| Escape search and allowlist exact filters | Search metacharacters are literal and unknown filters are ignored | PASS |
| Clamp page size and allowlist sorting | Page limit is capped and sort field is safe | PASS |
| Socket.IO two-client authorized book creation | Both WebSocket clients receive the same event; unauthorized write is rejected | PASS |
| Sanitize route errors | Invalid data maps to client errors without exposing internal details | PASS |

**Result: 11 passed, 0 failed, 0 skipped.** CRUD and auth flows use isolated in-memory models. The Socket.IO test starts a real ephemeral Socket.IO server and two WebSocket clients. It also verifies that an untrusted origin is rejected.

## Read-only live system smoke test

Command: `API_ORIGIN=http://localhost:5001 node scripts/verifyLiveApis.mjs`

| Check | Expected result | Actual result |
|---|---|---|
| Book, E-Book, Research Paper, Author list APIs | HTTP 200; list data excludes full text | PASS: 1,115 / 1,086 / 327 / 674 records |
| Sample detail/full-text APIs | HTTP 200 and string full text | PASS: Book 191,850 bytes; E-Book 278,200 bytes; Paper 224,245 bytes |
| Anonymous catalog write | HTTP 401 | PASS |
| Invalid record ID | HTTP 400 | PASS |
| Anonymous saved-library and session requests | HTTP 401 | PASS |
| Invalid registration payload | HTTP 400 | PASS |
| Book pagination and count header | One row and total 1,115 | PASS |
| Health and Mongo connection | HTTP 200, database connected | PASS |
| CORS allow/deny | Configured frontend allowed; untrusted origin denied | PASS: 200 / 403 |

**Result: system smoke script exited 0.** Its unauthorized/invalid POST checks cannot write records. No live catalog CRUD operation was performed.

## Production build, Docker, and Socket.IO

- `npm.cmd run build`: PASS; Vite transformed 49 modules. Main bundle: 331.20 kB (98.81 kB gzip); CSS: 83.72 kB (17.10 kB gzip).
- `docker compose config --quiet`: PASS.
- `docker compose ps`: backend and frontend both healthy. Host ports: backend 5001, frontend 8080.
- Socket.IO WebSocket connections: PASS through backend `:5000`, Vite `:5174`, and Docker frontend `:8080`. The two-client event assertion is covered by the automated integration test above.
- Authentication checks: anonymous `/api/auth/me` returns 401; the registration/login/session/logout lifecycle passes with an in-memory user model. Live database auth writes were not used in this testing run.
- Read-only Mongo counts: Books 1,115; EBooks 1,086; ResearchPapers 327; stored Authors 1; Users 0. The API-derived Authors Directory returns 674.

## Static analysis and UAT

Oxlint remains unverified: the existing `npm run lint` command did not complete reliably in the earlier audit, so it is not placed in CI and no lint pass is claimed. Backend route syntax checks, tests and builds are separate evidence, not a replacement lint result.

Manual UAT has **not** been performed. Use [manual-uat-checklist.md](manual-uat-checklist.md) with real participants; no participants or outcomes are fabricated here.

## Lighthouse reports

Lighthouse 13.8.0 ran against the production-served Docker URL on Edge. Reports contain the raw category scores and trace data; see `reports/lighthouse/baseline/` and `reports/lighthouse/final/`. The observed payload fell from 3,854 KiB to 2,159 KiB. Mobile LCP varied between runs; use the saved raw reports when discussing the exact measurements.

| Category | Mobile baseline | Mobile final | Desktop baseline | Desktop final |
|---|---:|---:|---:|---:|
| Performance | 69 | 71 | 91 | 83 |
| Accessibility | 94 | 94 | 94 | 94 |
| Best Practices | 96 | 96 | 96 | 96 |
| SEO | 92 | 92 | 92 | 92 |

Latest run metrics: mobile FCP 3.3 s, LCP 6.0 s, Speed Index 3.6 s, TBT 10 ms, CLS 0.011; desktop FCP 1.8 s, LCP 1.8 s, Speed Index 1.9 s, TBT 0 ms, CLS 0.012. The hero LCP resource-load delay decreased from about 3.37 s mobile / 3.11 s desktop to about 14 ms / 61 ms. Lighthouse lab values varied between runs, so the report files are the source of record; the desktop performance score was lower in the final run and is not described as an improvement.

Remaining measured opportunities include about 63 KiB unused CSS, about 156 KiB unused JavaScript, and the Books list response at about 713 KiB. The initial-load payload reduction came from deferring non-current catalog requests and using optimized copies of the large site photos. Original photo files were retained.
