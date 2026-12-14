# Librentis API reference

Base path: `/api`. The backend listens on port 51843 for local development; the Vite proxy and Docker Nginx expose same-origin API paths to the browser. JSON list endpoints omit `fullText`; detail endpoints return the full record, including locally stored text. No endpoint in this document requires Atlas.

## Catalog reads

| Method and path | Access | Behavior |
|---|---|---|
| `GET /api/books` | Public | Books; supports `q`/`search`, exact `category`, `isNew`, `trending`, saved `ids`, `fullTextAvailable`, `sortBy`, `order`, `page`, and `limit`. |
| `GET /api/books/categories` | Public | Distinct sorted book categories for filters. |
| `GET /api/books/:id` | Public | One book with full text. Invalid Mongo ID returns 400; missing record returns 404. |
| `GET /api/ebooks` | Public | EBooks; supports search, exact category, full-text availability, sorting, and pagination. |
| `GET /api/ebooks/categories` | Public | Distinct sorted eBook categories for filters. |
| `GET /api/ebooks/:id` | Public | One eBook with full text. |
| `GET /api/research-papers` | Public | Research papers; supports search, exact subject, full-text availability, sorting, and pagination. |
| `GET /api/research-papers/subjects` | Public | Distinct sorted paper subjects for filters. |
| `GET /api/research-papers/:id` | Public | One paper with full text. |
| `GET /api/authors` | Public | Derived author directory; supports `q`/`search` and pagination. |
| `GET /api/authors/profile?name=...` | Public | Author directory entry with matching Books/EBooks. |
| `GET /api/authors/:id` | Public | Stored Author metadata record. |

List endpoints return JSON arrays. `X-Total-Count` and `X-Page` are set for lists; `X-Page-Size` is present when pagination is requested. These headers are exposed to browser clients by CORS. If either `page` or `limit` is supplied, the default limit is 50 and the maximum is 100. Without pagination parameters, the current implementation returns the full matching list. Authors are grouped, counted, filtered, and paged by a MongoDB aggregation; Books, EBooks, and Research Papers use filtered MongoDB queries with `skip`/`limit`.

## Catalog mutations

`POST`, `PUT /:id`, and `DELETE /:id` are available for `/api/books`, `/api/ebooks`, `/api/research-papers`, and `/api/authors`. They require a signed-in admin session. Schema validation failures return 400, duplicate indexed identifiers return 409, malformed IDs return 400, and missing records return 404. Error responses avoid returning internal database details.

## Authentication and personal library

| Method and path | Access | Behavior |
|---|---|---|
| `POST /api/auth/register` | Public, rate limited | Creates a user with a bcrypt password hash; validates name, email, and password length. |
| `POST /api/auth/login` | Public, rate limited | Verifies credentials and sets a signed HttpOnly session cookie. |
| `GET /api/auth/me` | Session | Returns the current public user. |
| `POST /api/auth/logout` | Public | Clears the session cookie. |
| `GET /api/users/me/library` | Session | Reads favorites, reading list, and reviews. |
| `PUT /api/users/me/library` | Session | Validates and saves those values on the current User document. |

Catalog mutation routes require `role: admin`. Configure `ADMIN_EMAIL` before registration if a local admin account is needed. Do not use a production account for local tests.

## Health and realtime

`GET /health` returns HTTP 200 with `{"status":"ok","database":"connected"}` when Mongoose is connected, otherwise HTTP 503. Socket.IO shares the backend origin at `/socket.io/`; clients begin with polling and upgrade to WebSocket when available. Successful catalog mutations broadcast a `library:activity` event to connected clients.

## Local examples

```powershell
Invoke-RestMethod http://127.0.0.1:51843/health
Invoke-WebRequest http://127.0.0.1:5174/api/books
Invoke-WebRequest 'http://127.0.0.1:5174/api/books?page=1&limit=50'
```

These examples only read from the local MongoDB. Do not run write examples against the preserved catalogue.
