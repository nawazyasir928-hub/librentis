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

The deployed frontend requires an explicitly configured API origin. The client has no default hosted API, so a local build cannot silently connect to a cloud catalogue. `public/catalog/` remains available only when `VITE_ALLOW_STATIC_CATALOG_FALLBACK=true` is explicitly set. Item details use the API first. A static Vercel frontend cannot connect to the developer laptop's MongoDB or Express server.

For an intentional offline/static snapshot deployment, export only locally available full text with an explicit public-domain/open-access rights status:

```powershell
node server/exportStaticFullText.js --write
npm.cmd run build
```

The exporter is read-only against MongoDB. It writes compressed JSON documents under `public/fulltext/`, refuses to overwrite a non-empty export folder, and includes only `public-domain` books/eBooks and `open-access` research papers. It deliberately leaves records marked `unavailable` or candidate/unverified out of public static files. To explicitly use static snapshots, set `VITE_ALLOW_STATIC_CATALOG_FALLBACK=true` and ensure `public/catalog/` matches that snapshot. Leave it unset to require the configured API.

The Express API is required for current catalog data. It is deployed at `https://librentis.onrender.com`; configure these Vercel project environment variables for Production (and Preview if needed) when overriding the defaults:

- `VITE_API_BASE_URL`: the backend origin (for example, your explicitly chosen API host). The frontend appends its existing `/api/...` routes. `VITE_API_URL` is also accepted as an alias. Production does not choose a remote backend automatically.
- `VITE_SOCKET_URL`: the Socket.IO backend origin. Set this to the same backend origin unless realtime is hosted separately.

Configure the backend's `CORS_ORIGINS` with the exact Vercel site origin(s), `COOKIE_SECURE=true` for HTTPS, and the existing backend secrets/database environment values through the host's secret manager. Redeploy the frontend after changing Vite variables because they are embedded at build time. Do not point the deployed frontend at `localhost`.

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

Open **http://localhost:5174/**. Vite proxies `/api` and `/socket.io` to the full local Express catalogue on port 51843. Set `LIBRENTIS_LOCAL_API_ORIGIN` before starting Vite only when the backend uses another local port. Static catalogue fallback is disabled unless `VITE_ALLOW_STATIC_CATALOG_FALLBACK=true`, so a missing API cannot silently show stale catalogue snapshots. The backend health endpoint is **http://localhost:51843/health**. Stop each local server with Ctrl+C; MongoDB remains running as its Windows service.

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

Compose runs the frontend, backend, and a separate MongoDB 8 service under the `librentis-sandbox` project. The backend's Mongo URI is explicitly set to `mongodb://mongodb:27017/librentis_docker_sandbox`, which overrides the host catalogue URI from `server/.env`. The MongoDB service has no published host port and no persistent volume; its records are disposable and are not imported from the local catalogue. The backend waits for MongoDB health, and the frontend waits for backend health. Compose never connects to Atlas or the workstation MongoDB service.

The ignored `server/.env` file supplies backend secrets. Keep it local and do not put credentials into Compose YAML. Use alternate host ports when the existing app already occupies 8080 or 5000:

```powershell
$env:FRONTEND_HOST_PORT='18080'
$env:BACKEND_HOST_PORT='15001'
docker compose up --build -d
```

Open **http://localhost:18080/**. The frontend Nginx proxy forwards `/api`, `/health`, and `/socket.io` to the container backend. The sandbox catalogue starts empty; do not run seed/import scripts as part of startup.

To stop the isolated services without deleting their containers, run:

```powershell
docker compose stop
```

Start retained containers with `docker compose start`. Running `docker compose down` removes the sandbox containers and their disposable MongoDB data.

## Safe verification

```powershell
node scripts/inspectMongoReadOnly.cjs
node scripts/verifyLiveApis.mjs
npm.cmd run lint
cd server
npm.cmd test -- --experimental-test-coverage
cd ..
npm.cmd run build
docker compose config --quiet
```

`inspectMongoReadOnly.cjs` reports collection counts without writes. `verifyLiveApis.mjs` checks catalog/detail APIs and rejects unauthorized/invalid requests. Backend route CRUD tests use in-memory models and never modify the preserved database. Docker config validation does not start containers.

To run the normal backend suite without coverage output:

```powershell
cd server
npm.cmd test
```

`npm.cmd run lint` runs OXC core checks on all frontend source and the configured React/OXC checks on source excluding the large `src/App.jsx` and its archived copy. The React plugin stalls when analyzing that one large component; production build and browser runtime checks cover it.

## LHPK6019 assignment evidence

`.github/workflows/ci.yml` runs on pushes and pull requests targeting `main`. It uses Node.js 22.12.0, installs both lockfiles, runs Oxlint, the backend suite, and the frontend build. OXC core checks cover all source; the React/OXC configuration runs on source excluding the large App component due to the plugin stall described above.

The run-by-run test record is in `reports/testing-report.md`. The manual participant checklist is in `reports/manual-uat-checklist.md`; it is intentionally blank and has not been represented as completed. Lighthouse HTML and JSON reports are in `reports/lighthouse/` under `baseline/`, `after-initial-fixes/`, and `final/`.

Technical references: [system architecture and data model](docs/system-architecture.md), [API reference](docs/api.md), and [LHPK6019 requirements audit](docs/requirements-audit.md).

To demonstrate CI, push a commit to `main` or open a pull request targeting `main`, then select the **Librentis CI** workflow in the repository's **Actions** tab. The workflow has not run remotely; no files were staged or pushed.
