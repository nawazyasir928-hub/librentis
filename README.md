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

Keep `server/.env` local. `server/.env.example` documents the backend settings without containing the local secret or API key. In local development, Vite proxies same-origin `/api` requests to Express. `.env.example` documents optional Vite API and Socket.IO endpoints for deployed builds.

### Vercel frontend deployment

The frontend uses the existing files in `public/catalog/` for catalog listings, so those continue to load without an API. Item detail routes try the configured API first, then use the matching static catalog record and an exported static full-text file when one is available. The static Vercel frontend cannot connect to the developer laptop's MongoDB or Express server.

Export locally available full text that has an explicit public-domain/open-access rights status before deploying:

```powershell
node server/exportStaticFullText.js --write
npm.cmd run build
```

The exporter is read-only against MongoDB. It writes compressed JSON documents under `public/fulltext/`, refuses to overwrite a non-empty export folder, and includes only `public-domain` books/eBooks and `open-access` research papers. It deliberately leaves records marked `unavailable` or candidate/unverified out of public static files. Commit or otherwise include those generated files in the Vercel source deployment. The app can then load the catalog and those included full texts without a running backend.

For API-backed details beyond the exported, rights-cleared texts, deploy the existing Express API separately to a publicly reachable HTTPS host with authorized access to the intended database, then configure these Vercel project environment variables for Production (and Preview if needed):

- `VITE_API_BASE_URL`: the backend origin, with no `/api` suffix (for example, `https://api.example.com`). The frontend appends its existing `/api/...` routes.
- `VITE_SOCKET_URL`: the Socket.IO backend origin. Set this to the same backend origin unless realtime is hosted separately.

Configure the backend's `CORS_ORIGINS` with the exact Vercel site origin(s), `COOKIE_SECURE=true` for HTTPS, and the existing backend secrets/database environment values through the host's secret manager. Redeploy the frontend after setting Vite variables because they are embedded at build time. Without `VITE_API_BASE_URL`, the client falls back to static catalog/full-text assets instead of trying to parse Vercel's SPA HTML as JSON. Do not point the deployed frontend at `localhost`.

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
