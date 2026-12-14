const base = process.env.API_ORIGIN || "http://127.0.0.1:51843";
const baseUrl = new URL(base);
const frontendOrigin = baseUrl.port === "5001" || baseUrl.port === "8080" ? "http://localhost:8080" : "http://localhost:5174";
const healthUrl = baseUrl.port === "5174" ? "http://127.0.0.1:51843/health" : `${base}/health`;
const resources = ["books", "ebooks", "research-papers", "authors"];
let expectedBookCount = 0;
for (const resource of resources) {
  const response = await fetch(`${base}/api/${resource}`);
  if (!response.ok) throw new Error(`${resource}: HTTP ${response.status}`);
  const rows = await response.json();
  console.log(`${resource}: HTTP ${response.status}, ${rows.length} records`);
  if (rows[0] && Object.hasOwn(rows[0], "fullText")) throw new Error(`${resource} list unexpectedly exposes fullText.`);
  if (resource === "books") expectedBookCount = rows.length;
  if (resource === "books" && rows[0]?._id) {
    const detail = await fetch(`${base}/api/books/${encodeURIComponent(rows[0]._id)}`);
    const book = await detail.json();
    if (!detail.ok || typeof book.fullText !== "string") throw new Error("Book full-text API did not return its text field.");
    console.log(`book detail/fullText: HTTP ${detail.status}, ${Buffer.byteLength(book.fullText)} bytes`);
  }
  if (["ebooks", "research-papers"].includes(resource) && rows[0]?._id) {
    const detail = await fetch(`${base}/api/${resource}/${encodeURIComponent(rows[0]._id)}`);
    const item = await detail.json();
    if (!detail.ok || typeof item.fullText !== "string") throw new Error(`${resource} detail API did not return its fullText field.`);
    console.log(`${resource} detail/fullText: HTTP ${detail.status}, ${Buffer.byteLength(item.fullText)} bytes`);
  }
}
const write = await fetch(`${base}/api/books`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
if (write.status !== 401) throw new Error(`Expected protected catalog write to return 401, received ${write.status}.`);
console.log(`unauthenticated catalog write: HTTP ${write.status}`);
const invalidId = await fetch(`${base}/api/books/not-a-valid-mongodb-id`);
if (invalidId.status !== 400) throw new Error(`Expected an invalid record identifier to return 400, received ${invalidId.status}.`);
console.log(`invalid resource ID: HTTP ${invalidId.status}`);
const userData = await fetch(`${base}/api/users/me/library`);
if (userData.status !== 401) throw new Error(`Expected user library to return 401, received ${userData.status}.`);
console.log(`unauthenticated user library: HTTP ${userData.status}`);
const session = await fetch(`${base}/api/auth/me`);
if (session.status !== 401) throw new Error(`Expected an anonymous session lookup to return 401, received ${session.status}.`);
const invalidSignup = await fetch(`${base}/api/auth/register`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
if (invalidSignup.status !== 400) throw new Error(`Expected invalid registration to return 400, received ${invalidSignup.status}.`);
console.log(`anonymous auth and registration validation: HTTP ${session.status}/${invalidSignup.status}`);
const paged = await fetch(`${base}/api/books?page=1&limit=1`);
const firstPage = await paged.json();
if (!paged.ok || firstPage.length !== 1 || paged.headers.get("x-total-count") !== String(expectedBookCount)) throw new Error("Book pagination headers or page results are incorrect.");
console.log(`book pagination/search API: HTTP ${paged.status}, 1 result of ${paged.headers.get("x-total-count")}`);
const health = await fetch(healthUrl);
const status = await health.json();
if (!health.ok || status.database !== "connected") throw new Error("Health check reports a disconnected database.");
console.log(`health: HTTP ${health.status}, database ${status.database}`);
const allowedCors = await fetch(healthUrl, { headers: { Origin: frontendOrigin } });
if (allowedCors.headers.get("access-control-allow-origin") !== frontendOrigin || allowedCors.headers.get("access-control-allow-credentials") !== "true") throw new Error("Configured frontend CORS access is missing.");
const deniedCors = await fetch(healthUrl, { headers: { Origin: "https://untrusted.invalid" } });
if (deniedCors.status !== 403) throw new Error(`Expected an untrusted origin to be denied, received ${deniedCors.status}.`);
console.log(`CORS allow/deny: HTTP ${allowedCors.status}/${deniedCors.status}`);
