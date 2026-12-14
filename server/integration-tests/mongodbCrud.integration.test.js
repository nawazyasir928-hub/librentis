const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const http = require("node:http");
const mongoose = require("mongoose");
const Book = require("../models/Book");
const EBook = require("../models/EBook");
const ResearchPaper = require("../models/ResearchPaper");
const Author = require("../models/Author");
const { createBookRouter } = require("../routes/bookRoutes");
const { createEBookRouter } = require("../routes/ebookRoutes");
const { createResearchPaperRouter } = require("../routes/researchPaperRoutes");
const { createAuthorRouter } = require("../routes/authorRoutes");
const { signSession } = require("../lib/auth");

const TEST_DATABASE_PREFIX = "librentis_crud_test_";
const models = [Book, EBook, ResearchPaper, Author];
const admin = { _id: "mongodb-integration-admin", role: "admin" };
const reader = { _id: "mongodb-integration-reader", role: "user" };
const users = new Map([[admin._id, admin], [reader._id, reader]]);
const TestUser = { async findById(id) { return users.get(id) || null; } };

function getSafeTestUri() {
  const value = process.env.MONGO_TEST_URI;
  assert.ok(value, "Set MONGO_TEST_URI to a dedicated local disposable MongoDB database URI.");

  let uri;
  try {
    uri = new URL(value);
  } catch {
    assert.fail("MONGO_TEST_URI must be a valid MongoDB URI.");
  }
  assert.ok(["mongodb:", "mongodb+srv:"].includes(uri.protocol), "MONGO_TEST_URI must use mongodb://.");
  assert.ok(uri.protocol === "mongodb:", "Hosted/SRV MongoDB URIs are forbidden for integration tests.");
  assert.ok(["127.0.0.1", "localhost", "::1"].includes(uri.hostname), "MONGO_TEST_URI must point to this machine only.");
  assert.equal(uri.username, "", "Credentials are not needed for the local test database.");
  assert.equal(uri.password, "", "Credentials are not needed for the local test database.");
  const databaseName = decodeURIComponent(uri.pathname.replace(/^\//, ""));
  assert.match(databaseName, /^librentis_crud_test_[a-z0-9_-]{6,}$/i, `Refusing database '${databaseName}'. Use a unique name beginning '${TEST_DATABASE_PREFIX}'.`);
  assert.equal(uri.search, "", "MONGO_TEST_URI must not include connection options.");

  console.log(`MongoDB integration target verified: host=${uri.hostname}, database=${databaseName}`);
  return value;
}

const app = express();
app.use(express.json());
app.use("/api/books", createBookRouter(Book, TestUser));
app.use("/api/ebooks", createEBookRouter(EBook, TestUser));
app.use("/api/research-papers", createResearchPaperRouter(ResearchPaper, TestUser));
app.use("/api/authors", createAuthorRouter(Author, Book, EBook, TestUser));

let server;
let origin;
let adminCookie;
let readerCookie;
const originalSecret = process.env.AUTH_JWT_SECRET;

test.before(async () => {
  const uri = getSafeTestUri();
  process.env.AUTH_JWT_SECRET = "mongodb-crud-integration-secret-at-least-32-characters";
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000, autoIndex: true });
  assert.match(mongoose.connection.name, /^librentis_crud_test_[a-z0-9_-]{6,}$/i);
  assert.equal(mongoose.connection.host, new URL(uri).hostname);

  await Promise.all(models.map((model) => model.init()));
  server = http.createServer(app);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  origin = `http://127.0.0.1:${server.address().port}`;
  adminCookie = `librentis_session=${signSession(admin)}`;
  readerCookie = `librentis_session=${signSession(reader)}`;
});

test.afterEach(async () => {
  if (mongoose.connection.readyState === 1) {
    await Promise.all(models.map((model) => model.deleteMany({})));
    const remaining = await Promise.all(models.map((model) => model.countDocuments()));
    assert.deepEqual(remaining, [0, 0, 0, 0], "Test documents must be removed after each test.");
  }
});

test.after(async () => {
  if (server?.listening) await new Promise((resolve) => server.close(resolve));
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  if (originalSecret === undefined) delete process.env.AUTH_JWT_SECRET;
  else process.env.AUTH_JWT_SECRET = originalSecret;
});

function request(method, path, body, cookie = adminCookie) {
  return fetch(`${origin}${path}`, {
    method,
    headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

test("Books CRUD persists through MongoDB and enforces admin writes", async () => {
  assert.equal((await request("POST", "/api/books", { title: "Denied Book", author: "Reader", originalId: 990001 }, "")).status, 401);
  assert.equal((await request("POST", "/api/books", { title: "Denied Book", author: "Reader", originalId: 990001 }, readerCookie)).status, 403);
  const createdResponse = await request("POST", "/api/books", { title: "Mongo Test Book", author: "Mongo Test Author", originalId: 990001, fullText: "Persisted book text" });
  assert.equal(createdResponse.status, 201);
  const created = await createdResponse.json();
  assert.equal(await Book.countDocuments({ _id: created._id }), 1);
  assert.equal((await request("GET", `/api/books/${created._id}`, undefined, "")).status, 200);
  const updatedResponse = await request("PUT", `/api/books/${created._id}`, { title: "Updated Mongo Test Book" });
  assert.equal(updatedResponse.status, 200);
  assert.equal((await updatedResponse.json()).title, "Updated Mongo Test Book");
  assert.equal((await Book.findById(created._id)).title, "Updated Mongo Test Book");
  assert.equal((await request("DELETE", `/api/books/${created._id}`)).status, 200);
  assert.equal(await Book.countDocuments({ _id: created._id }), 0);
});

test("E-Books CRUD persists through MongoDB", async () => {
  const createdResponse = await request("POST", "/api/ebooks", { title: "Mongo Test E-Book", author: "Mongo Test Author", openLibraryId: "OL-MONGO-990002" });
  assert.equal(createdResponse.status, 201);
  const created = await createdResponse.json();
  assert.equal(await EBook.countDocuments({ _id: created._id }), 1);
  assert.equal((await request("GET", `/api/ebooks/${created._id}`)).status, 200);
  const updatedResponse = await request("PUT", `/api/ebooks/${created._id}`, { title: "Updated Mongo Test E-Book" });
  assert.equal(updatedResponse.status, 200);
  assert.equal((await updatedResponse.json()).title, "Updated Mongo Test E-Book");
  assert.equal((await request("DELETE", `/api/ebooks/${created._id}`)).status, 200);
  assert.equal(await EBook.countDocuments({ _id: created._id }), 0);
});

test("Research Papers CRUD persists through MongoDB", async () => {
  const fields = { sourceId: "mongo-test-paper-990003", title: "Mongo Test Research Paper", fullText: "Persisted research text" };
  assert.equal((await request("POST", "/api/research-papers", fields, readerCookie)).status, 403);
  const createdResponse = await request("POST", "/api/research-papers", fields);
  assert.equal(createdResponse.status, 201);
  const created = await createdResponse.json();
  assert.equal(await ResearchPaper.countDocuments({ _id: created._id }), 1);
  assert.equal((await request("GET", `/api/research-papers/${created._id}`)).status, 200);
  const updatedResponse = await request("PUT", `/api/research-papers/${created._id}`, { title: "Updated Mongo Test Paper" });
  assert.equal(updatedResponse.status, 200);
  assert.equal((await updatedResponse.json()).title, "Updated Mongo Test Paper");
  assert.equal((await request("DELETE", `/api/research-papers/${created._id}`)).status, 200);
  assert.equal(await ResearchPaper.countDocuments({ _id: created._id }), 0);
});

test("Authors CRUD persists through MongoDB", async () => {
  const createdResponse = await request("POST", "/api/authors", { name: "Mongo Test Author", bio: "Integration test author" });
  assert.equal(createdResponse.status, 201);
  const created = await createdResponse.json();
  assert.equal(await Author.countDocuments({ _id: created._id }), 1);
  assert.equal((await request("GET", `/api/authors/${created._id}`, undefined, "")).status, 200);
  const updatedResponse = await request("PUT", `/api/authors/${created._id}`, { name: "Updated Mongo Test Author" });
  assert.equal(updatedResponse.status, 200);
  assert.equal((await updatedResponse.json()).name, "Updated Mongo Test Author");
  assert.equal((await request("DELETE", `/api/authors/${created._id}`)).status, 200);
  assert.equal(await Author.countDocuments({ _id: created._id }), 0);
});

test("catalog APIs paginate filtered results and report accurate totals", async () => {
  await Book.create([
    { title: "Alpha Novel", author: "Page Author", category: "Novel", originalId: 991001, isNew: true },
    { title: "Beta Novel", author: "Page Author", category: "Novel", originalId: 991002 },
    { title: "Gamma History", author: "Page Author", category: "History", originalId: 991003 },
  ]);
  await EBook.create([
    { title: "Alpha E-Book", author: "Page Author", openLibraryId: "OL-PAGE-991001", category: "Fiction", subjects: ["Novel"] },
    { title: "Beta E-Book", author: "Page Author", openLibraryId: "OL-PAGE-991002", category: "History" },
  ]);
  await ResearchPaper.create([
    { title: "Alpha Paper", sourceId: "page-paper-991001", fullText: "Paper text", subject: "Computing", year: 2025 },
    { title: "Beta Paper", sourceId: "page-paper-991002", fullText: "Paper text", subject: "Computing", year: 2024 },
    { title: "Gamma Paper", sourceId: "page-paper-991003", fullText: "Paper text", subject: "Biology", year: 2023 },
  ]);

  const bookResponse = await request("GET", "/api/books?page=2&limit=1&category=Novel&sortBy=title&order=asc");
  assert.equal(bookResponse.status, 200);
  assert.equal(bookResponse.headers.get("x-total-count"), "2");
  assert.equal(bookResponse.headers.get("x-page"), "2");
  assert.equal(bookResponse.headers.get("x-page-size"), "1");
  assert.deepEqual((await bookResponse.json()).map((record) => record.title), ["Beta Novel"]);
  const filteredBooks = await request("GET", "/api/books?page=1&limit=10&isNew=true");
  assert.deepEqual((await filteredBooks.json()).map((record) => record.title), ["Alpha Novel"]);

  const ebookResponse = await request("GET", "/api/ebooks?page=2&limit=1&category=Fiction&sortBy=title&order=asc");
  assert.equal(ebookResponse.headers.get("x-total-count"), "1");
  assert.deepEqual((await ebookResponse.json()).map((record) => record.title), []);
  const eBookPage = await request("GET", "/api/ebooks?page=1&limit=1&search=Page%20Author&sortBy=title&order=asc");
  assert.equal(eBookPage.headers.get("x-total-count"), "2");
  assert.deepEqual((await eBookPage.json()).map((record) => record.title), ["Alpha E-Book"]);

  const paperResponse = await request("GET", "/api/research-papers?page=2&limit=1&subject=Computing&sortBy=title&order=asc");
  assert.equal(paperResponse.headers.get("x-total-count"), "2");
  assert.deepEqual((await paperResponse.json()).map((record) => record.title), ["Beta Paper"]);
});

test("Authors directory aggregates in MongoDB before applying page, search and metadata", async () => {
  await Book.create([
    { title: "Alpha Book", author: "Alpha Person", originalId: 992001 },
    { title: "Beta Book", author: "Beta Person", originalId: 992002 },
  ]);
  await EBook.create([
    { title: "Alpha E-Book", author: "alpha   person", openLibraryId: "OL-AUTHOR-992001" },
    { title: "Gamma E-Book", author: "Gamma Person", openLibraryId: "OL-AUTHOR-992003" },
  ]);
  await Author.create({ name: "Alpha Person", photo: "https://example.invalid/alpha.jpg", bio: "A database directory test biography." });

  const firstPage = await request("GET", "/api/authors?page=1&limit=1");
  assert.equal(firstPage.status, 200, await firstPage.clone().text());
  assert.equal(firstPage.headers.get("x-total-count"), "3");
  const [alpha] = await firstPage.json();
  assert.equal(alpha.key, "alpha person");
  assert.equal(alpha.bookCount, 2);
  assert.equal(alpha.photo, "https://example.invalid/alpha.jpg");
  const profileResponse = await request("GET", "/api/authors/profile?name=alpha%20person");
  assert.equal(profileResponse.status, 200);
  const profile = await profileResponse.json();
  assert.equal(profile.books.length, 1);
  assert.equal(profile.ebooks.length, 1);
  assert.equal(profile.bookCount, 2);
  assert.equal(Object.hasOwn(profile.books[0], "fullText"), false);
  assert.equal(Object.hasOwn(profile.ebooks[0], "fullText"), false);
  const secondPage = await request("GET", "/api/authors?page=2&limit=1");
  assert.equal(secondPage.headers.get("x-total-count"), "3");
  assert.equal((await secondPage.json())[0].name, "Beta Person");
  const search = await request("GET", "/api/authors?page=1&limit=1&search=directory%20test%20biography");
  assert.equal(search.headers.get("x-total-count"), "1");
  assert.equal((await search.json())[0].name, "Alpha Person");
});
