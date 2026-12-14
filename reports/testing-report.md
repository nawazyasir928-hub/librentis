# Librentis LHPK6019 test and verification report

**Test date:** 2026-12-14. **Environment:** local Windows workspace, Node.js 26.13.1, Vite 5174, Express 51843, and `mongodb://127.0.0.1:27017/librentis`.

## Test plan and actual results

| Area / case | Expected result | Actual result | Status |
|---|---|---|---|
| Read-only database count check | Database `librentis` retains all required records | Books 1,115; EBooks 1,086; Research Papers 327; Authors 674; Users 0 | PASS |
| Catalog list APIs | HTTP 200 and complete list counts | Books 1,115; EBooks 1,086; Papers 327; Authors 674 | PASS |
| Detail/full-text APIs | Sample IDs return fullText strings | Book 191,850 bytes; EBook 278,200 bytes; Paper 24,443 bytes | PASS |
| Search/filter/pagination | Search is literal; filters are exact; page limit/count metadata is correct | Search/filter browser flow passed; `page=1&limit=1` returns one book and total 1,115 | PASS |
| Auth and validation | Sessions validate; bad input is rejected; unauthorized access is denied | Auth lifecycle, role checks, invalid registration, anonymous routes all pass | PASS |
| Catalog CRUD route suite | Create/read/update/delete; invalid and duplicate input handled | Four resource routers are exercised with isolated memory models and real schemas; duplicates return 409 | PASS |
| Two-client Socket.IO event | Both clients receive one matching authorized activity event; bad origin and anonymous write fail | Ephemeral Socket.IO server with two WebSocket clients; event assertions pass | PASS |
| Frontend user journeys | Full catalog totals remain reachable; bounded pages and detail/reader/profile routes work | Edge browser verified Books page 1/2, search/filter reset, 50 visible cards per catalog page, totals of 1,115 / 1,086 / 327 / 674, Book/eBook readers, Paper detail, and Author profile | PASS |
| Vite proxy/runtime | API and realtime reach backend 51843 | Four API totals match; Socket.IO polling handshake upgrades to WebSocket | PASS |
| Production frontend build | Vite production build exits successfully | `npm.cmd run build`: PASS | PASS |
| Static analysis | Oxlint reports no diagnostics within the configured scope | `npm.cmd run lint`: PASS. OXC core checks cover all source; configured React/OXC checks run on source excluding the large App.jsx and its backup | PASS WITH SCOPE LIMIT |
| Coverage | Record available automated coverage | 82.14% lines, 65.52% branches, 83.58% functions from `node --test --experimental-test-coverage` | RECORDED |
| Docker Compose syntax | Compose config parses without printing environment contents | `docker compose config --quiet`: PASS | PASS |
| Docker runtime | Both containers healthy and reachable to local MongoDB | NOT RUN: Docker engine access was denied; host MongoDB currently listens on loopback only | BLOCKED |
| CI workflow | Workflow runs remotely and reports test/build/lint status | Workflow contains install, lint, test, and build steps; no GitHub Actions run was initiated | NOT RUN REMOTELY |
| Human UAT | Real participants complete scenarios | Checklist remains blank; no participant claims are made | NOT PERFORMED |
| Lighthouse | Fresh measurements after current changes | Existing raw Lighthouse reports were retained; no new run was made during this pass | NOT RUN THIS PASS |

## Commands executed

- `node scripts/inspectMongoReadOnly.cjs` — direct local MongoDB counts; read-only.
- `node scripts/verifyLiveApis.mjs` — live API, full-text, health, CORS, pagination, and anonymous authorization checks; exit 0.
- `npm.cmd run lint` — Oxlint configured split run; exit 0.
- `npm.cmd test` — 12 tests, 12 pass, 0 fail.
- `node --test --experimental-test-coverage` — 12 tests, 12 pass, coverage above.
- `npm.cmd run build` — production build; exit 0.
- `docker compose config --quiet` — configuration validation; exit 0.

## Data safety and scope

No live catalogue create/update/delete request was sent. The automated CRUD route tests use isolated in-memory adapters with the actual Mongoose schemas and Express routes; they are not MongoDB-backed integration tests. Direct database checks and live API smoke tests are read-only except for deliberately unauthorized/invalid requests that are rejected before any catalog mutation.

The malformed hosted Mongo URI line in ignored `server/.env` was removed; the remaining configured Mongo URI is local and the backend port is 51843. The parser echoed the malformed URI while rejecting the original Compose configuration. No hosted database connection was made. Rotate the associated provider credential manually.

Vite's retained terminal log includes transient `ECONNREFUSED`/`ECONNRESET` entries from the deliberate backend stop/restart while aligning the local environment file. After the backend returned healthy, the final API and Socket.IO proxy checks passed; no subsequent proxy errors were observed.

The backend test run no longer emits the prior Mongoose reserved `isNew` warning after the schema option was corrected.

## Lighthouse artifacts

Previously generated HTML/JSON Lighthouse reports remain under `reports/lighthouse/`. Their measurements describe those earlier runs, not a new performance measurement of this exact workspace state. Manual UAT evidence is separate and remains unperformed.
