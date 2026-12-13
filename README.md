# Librentis Digital Library

Librentis is a React/Vite frontend with an Express/Mongoose API connected to the existing MongoDB database named `librentis`.

## Requirements

- Node.js 22.12 or later and npm.
- The existing MongoDB Windows service, listening on `127.0.0.1:27017`.
- Docker Desktop only when running the containerized setup.

Do not run seed/import scripts to start the application. Those scripts are for deliberate data-import work.

## Install dependencies

From the project root:

```powershell
npm.cmd install
cd server
npm.cmd ci
```

Keep `server/.env` local. `server/.env.example` documents the backend settings without containing the local secret or API key. The frontend uses same-origin `/api` requests; `.env.example` is included for optional Vite configuration.

## Local development

Start the backend and frontend in separate terminals.

Backend:

```powershell
cd C:\Users\hp\Desktop\Librentis\server
npm.cmd start
```

Frontend:

```powershell
cd C:\Users\hp\Desktop\Librentis
npm.cmd run dev
```

Open **http://localhost:5174/**. Vite proxies `/api` to Express on port 5000. The backend health endpoint is **http://localhost:5000/health**. Stop each local server with Ctrl+C; MongoDB remains running as its Windows service.

## API overview

- `GET /api/books`, `GET /api/ebooks`, `GET /api/research-papers`, and `GET /api/authors` return the existing catalog data. List routes omit `fullText`; optional search, category/subject filtering, sorting, and page/limit parameters are supported where applicable.
- `GET /api/books/:id`, `GET /api/ebooks/:id`, and `GET /api/research-papers/:id` return detail records with locally available `fullText` for the internal readers.
- `GET /api/authors/profile?name=...` returns an author profile and its catalog works.
- `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`, and `POST /api/auth/logout` manage user sessions.
- `GET`/`PUT /api/users/me/library` read and save a signed-in user's favourites, reading list, and reviews.
- Catalog create/update/delete routes require an authenticated admin role. Public catalog reads remain available.
- `GET /health` reports whether the API is connected to MongoDB.

## Accounts and saved library

Passwords are hashed with bcryptjs. Login uses a seven-day HttpOnly, SameSite=Lax cookie signed with `AUTH_JWT_SECRET`. The local environment has a generated secret; never print or commit it. Set a unique random 32+ character secret for each deployment and `COOKIE_SECURE=true` behind HTTPS. Set `CORS_ORIGINS` to the exact allowed origins. Optionally set `ADMIN_EMAIL` before its first registration to grant that account the admin role; normal accounts are users.

Guest favourites, reading lists, and reviews remain in browser localStorage. After sign-in, the frontend merges the guest library into that account once, keeps account-specific local caches separate, and syncs changes to MongoDB. Existing browser data remains intact.

## Docker

Compose runs only the frontend and backend. It does not start MongoDB, create a database volume, run migrations, or seed records. The backend connects to the configured existing database through `host.docker.internal`; the Compose configuration adds that host gateway without changing MongoDB's listener settings.

When local ports 5000 and 8080 are free, start the stack with:

```powershell
docker compose up --build -d
```

Open **http://localhost:8080/**. The container backend is on port 5000 and the frontend Nginx reverse proxy forwards `/api` and `/health` to it.

If the local backend already uses port 5000, map the container backend to 5001:

```powershell
$env:BACKEND_HOST_PORT='5001'
docker compose up --build -d
```

The frontend stays at `http://localhost:8080/`; the container backend is available at `http://localhost:5001/health`. To stop the Docker services while retaining their containers, run `docker compose stop`. Start those retained containers again with `docker compose start`.

## Safe verification

```powershell
cd server
npm.cmd test
cd ..
npm.cmd run build
node scripts/verifyLiveApis.mjs
docker compose config --quiet
```

Server tests use in-memory models for registration, login, sessions, library round-trips, validation, and access control. `verifyLiveApis.mjs` reads the existing catalog/full-text APIs and checks anonymous access controls; it does not create or modify database records.

The configured Oxlint run does not complete on the existing large `src/App.jsx` in this environment. Production builds, server syntax checks, and the focused tests above pass; this lint performance issue remains unresolved.

## LHPK6019 assignment evidence

`.github/workflows/ci.yml` runs on pushes and pull requests targeting `main`. It uses Node.js 22.12.0, installs both lockfiles, runs the backend suite, and builds the frontend. Oxlint is not in CI because the current configured command does not finish reliably; no lint errors are suppressed.

The run-by-run test record is in `reports/testing-report.md`. The manual participant checklist is in `reports/manual-uat-checklist.md`; it is intentionally blank and has not been represented as completed. Lighthouse HTML and JSON reports are in `reports/lighthouse/` under `baseline/`, `after-initial-fixes/`, and `final/`.

To demonstrate CI, push a commit to `main` or open a pull request targeting `main`, then select the **Librentis CI** workflow in the repository's **Actions** tab. The Actions workflow has not run remotely from this local workspace; review the intended file changes before staging or pushing them.
