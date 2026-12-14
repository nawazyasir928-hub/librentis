# Librentis system architecture

## Scope and execution modes

Librentis uses a React/Vite single-page frontend, an Express API backed by Mongoose, and the existing MongoDB database `librentis`. Local development serves Vite on port 5174 and Express on port 51843. Vite forwards `/api` and `/socket.io` to Express. The backend reads `MONGO_URI`; local configuration points to `mongodb://127.0.0.1:27017/librentis`.

The optional Compose setup runs a separate MongoDB 8 service, Express on container port 5000, and Nginx on port 80. The backend connects only to `mongodb://mongodb:27017/librentis_docker_sandbox`; it does not use the host database URI from the local environment file. MongoDB has no host port mapping and no persistent volume, so its catalogue is isolated and disposable. The frontend and backend are published on configurable host ports (8080 and 5000 by default); Nginx forwards `/api`, `/health`, and `/socket.io` to Express.

```mermaid
flowchart LR
  Browser[React browser app]
  Vite[Vite :5174]
  API[Express and Socket.IO :51843]
  Mongo[(Ephemeral MongoDB container / librentis_docker_sandbox)]
  Nginx[Nginx container :8080]
  ContainerAPI[Backend container :5000]

  Browser -->|HTTP /api and Socket.IO| Vite
  Vite --> API
  API --> Mongo
  Browser -->|containerized mode| Nginx
  Nginx -->|/api, /health, /socket.io| ContainerAPI
  ContainerAPI -->|private Compose network| Mongo
```

## Frontend components

`src/main.jsx` mounts the React application in `src/App.jsx`. `App.jsx` owns top-level navigation, catalog views, authentication state, saved-library state, detail routes, and readers. `src/apiClient.js` centralizes JSON API requests and Socket.IO origin selection. `src/catalogContent.js` loads filtered catalog pages and details and permits static snapshots only when explicitly enabled. `src/ebookReaderUtils.js` paginates reader text and finds in-text matches.

```mermaid
classDiagram
  class App {
    +catalogPage
    +searchAndFilter()
    +openDetail()
    +openReader()
  }
  class ApiClient {
    +apiFetch(path)
    +socketEndpoint
  }
  class CatalogContent {
    +loadCatalogList(type)
    +loadCatalogDetail(type,id)
  }
  class ExpressApplication {
    +mountRoutes()
    +health()
  }
  class CatalogRoutes {
    +list()
    +detail()
    +create()
    +update()
    +delete()
  }
  class AuthMiddleware {
    +requireAuth()
    +requireRole(role)
  }
  class RealtimeServer {
    +publishLibraryActivity(event)
  }
  App ..> CatalogContent
  App ..> ApiClient
  CatalogContent ..> ApiClient
  ExpressApplication --> CatalogRoutes
  CatalogRoutes --> AuthMiddleware : protects writes
  CatalogRoutes --> RealtimeServer : publishes changes
```

The frontend does not select a hosted API by default. Local Vite requests use same-origin paths and its configured local proxy. The Nginx container also serves the app and API from one browser origin.

## Backend components and data model

`server/index.js` loads environment configuration, connects Mongoose before listening, mounts routes, configures CORS/security headers, exposes `/health`, and shuts down the Socket.IO and MongoDB connections on process termination. Route modules cover books, eBooks, research papers, authors, authentication, and the signed-in user's saved library.

```mermaid
erDiagram
  BOOK {
    ObjectId _id
    Number originalId UK
    String title
    String author
    String category
    String fullText
    Boolean fullTextAvailable
  }
  EBOOK {
    ObjectId _id
    String openLibraryId UK
    String title
    String author
    String category
    String fullText
    Boolean fullTextAvailable
  }
  RESEARCH_PAPER {
    ObjectId _id
    String sourceId UK
    String title
    String author
    String subject
    String fullText
  }
  AUTHOR {
    ObjectId _id
    String name
    String photo
    String bio
  }
  USER {
    ObjectId _id
    String email UK
    String passwordHash
    String role
    String[] favoriteBookIds
    String[] readingListBookIds
    Review[] reviews
  }
  REVIEW {
    String bookId
    Number rating
    String text
    Date createdAt
  }
  BOOK }o..o{ AUTHOR : "author name; directory is derived"
  EBOOK }o..o{ AUTHOR : "author name; directory is derived"
  USER ||--o{ REVIEW : "embedded review array"
```

Catalog records live in four collections: `books`, `ebooks`, `researchpapers`, and `authors`. `GET /api/authors` and `/profile` derive the public directory from Books/EBooks and use stored Author documents for optional bio/photo metadata. The schemas do not define Mongoose document references between these collections; author matching uses normalized names. User favorites, reading-list IDs, and reviews are stored on User documents.

## Authentication and authorization

Passwords are hashed with bcryptjs. A signed JWT contains issuer, audience, subject, role, and expiry claims and is stored in an HttpOnly, SameSite=Lax cookie. HTTPS deployments can enable the Secure cookie attribute. Catalog create/update/delete routes require a session and the `admin` role. `ADMIN_EMAIL` may grant that role during registration. Authentication endpoints have an in-memory rate limiter; it is per process and is not a distributed rate limiter.

## Realtime flow

The frontend creates a Socket.IO connection on `/socket.io/`. Socket.IO starts with polling and attempts a WebSocket upgrade, so a failed upgrade retains a working connection. The backend emits `library:activity` after successful catalog create/update/delete operations. Clients update their live-activity status and notification state without refreshing.

```mermaid
sequenceDiagram
  participant A as Admin browser
  participant API as Express route
  participant DB as MongoDB
  participant IO as Socket.IO server
  participant R as Reader browser
  A->>API: Authenticated catalog mutation
  API->>DB: Create/update/delete
  DB-->>API: Successful result
  API->>IO: Publish library:activity
  IO-->>A: Activity event
  IO-->>R: Activity event
```

## Container network and health

Compose defines MongoDB, backend, and frontend services on a private service network. MongoDB has a health check; the backend waits for it before starting, and reports healthy only while Mongoose is connected. The frontend depends on backend health and has an Nginx health check. Backend secrets come from the ignored local `server/.env`, while Compose overrides `MONGO_URI` with the Mongo service address. No credentials are embedded in Dockerfiles or Compose. The MongoDB container uses no volume and never imports the preserved local catalogue. The Compose configuration can be validated with `docker compose config --quiet`; running it requires Docker Engine and the MongoDB image.

## CI

`.github/workflows/ci.yml` runs on pushes and pull requests targeting `main`. It installs each lockfile, runs Oxlint, executes backend tests, and builds the frontend. It does not deploy or publish artifacts. The React-specific Oxlint plugin stalls on the existing large `src/App.jsx`, so CI runs core Oxlint rules on all frontend source and the configured React/OXC checks on the remaining source files; `App.jsx` is separately covered by production build and browser runtime checks.
