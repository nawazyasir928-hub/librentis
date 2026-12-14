const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const http = require("node:http");
const Book = require("../models/Book");
const EBook = require("../models/EBook");
const ResearchPaper = require("../models/ResearchPaper");
const Author = require("../models/Author");
const { createBookRouter } = require("../routes/bookRoutes");
const { createEBookRouter } = require("../routes/ebookRoutes");
const { createResearchPaperRouter } = require("../routes/researchPaperRoutes");
const { createAuthorRouter } = require("../routes/authorRoutes");
const { signSession } = require("../lib/auth");

function createMemoryModel(MongooseModel, { leanFind = false, uniqueField = "" } = {}) {
  const records = new Map();
  return {
    async create(fields) {
      if (uniqueField && [...records.values()].some((record) => record[uniqueField] === fields[uniqueField])) {
        const error = new Error("duplicate test identifier");
        error.code = 11000;
        throw error;
      }
      const document = new MongooseModel(fields);
      await document.validate();
      const record = document.toObject();
      records.set(String(record._id), record);
      return record;
    },
    findById(id) {
      const record = records.get(String(id)) || null;
      return leanFind ? { lean: async () => record } : Promise.resolve(record);
    },
    async findByIdAndUpdate(id, fields, options) {
      const current = records.get(String(id));
      if (!current) return null;
      const document = new MongooseModel({ ...current, ...fields, _id: current._id });
      if (options.runValidators) await document.validate();
      const updated = document.toObject();
      records.set(String(updated._id), updated);
      return updated;
    },
    async findByIdAndDelete(id) {
      const record = records.get(String(id)) || null;
      records.delete(String(id));
      return record;
    },
  };
}

test("Book and E-Book CRUD routes validate and authorize using isolated in-memory models", async (t) => {
  const originalSecret = process.env.AUTH_JWT_SECRET;
  process.env.AUTH_JWT_SECRET = "catalog-route-integration-secret-long-enough";
  const admin = { _id: "memory-admin", role: "admin" };
  const reader = { _id: "memory-reader", role: "user" };
  const users = new Map([[admin._id, admin], [reader._id, reader]]);
  const FakeUser = { async findById(id) { return users.get(id) || null; } };
  const FakeBook = createMemoryModel(Book, { leanFind: true, uniqueField: "originalId" });
  const FakeEBook = createMemoryModel(EBook, { uniqueField: "openLibraryId" });
  const app = express();
  app.use(express.json());
  app.use("/api/books", createBookRouter(FakeBook, FakeUser));
  app.use("/api/ebooks", createEBookRouter(FakeEBook, FakeUser));
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const adminCookie = `librentis_session=${signSession(admin)}`;
  const readerCookie = `librentis_session=${signSession(reader)}`;
  const request = (method, path, body, cookie = adminCookie) => fetch(`${origin}${path}`, {
    method,
    headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    if (originalSecret === undefined) delete process.env.AUTH_JWT_SECRET;
    else process.env.AUTH_JWT_SECRET = originalSecret;
  });

  assert.equal((await request("POST", "/api/books", { title: "Denied", author: "Reader", originalId: 901 }, "")).status, 401);
  assert.equal((await request("POST", "/api/ebooks", { title: "Denied", openLibraryId: "OL-DENIED" }, readerCookie)).status, 403);

  const bookCreate = await request("POST", "/api/books", { title: "Memory Book", author: "Test Author", originalId: 901, fullText: "test text" });
  assert.equal(bookCreate.status, 201);
  const book = await bookCreate.json();
  assert.equal((await request("POST", "/api/books", { title: "Duplicate Book", author: "Test Author", originalId: 901 })).status, 409);
  assert.equal((await request("GET", `/api/books/${book._id}`, undefined, "")).status, 200);
  assert.equal((await request("PUT", `/api/books/${book._id}`, { title: "" })).status, 400);
  const bookUpdate = await request("PUT", `/api/books/${book._id}`, { title: "Updated Memory Book" });
  assert.equal(bookUpdate.status, 200);
  assert.equal((await bookUpdate.json()).title, "Updated Memory Book");
  assert.equal((await request("DELETE", `/api/books/${book._id}`)).status, 200);
  assert.equal((await request("GET", `/api/books/${book._id}`)).status, 404);

  const ebookCreate = await request("POST", "/api/ebooks", { title: "Memory E-Book", openLibraryId: "OL-MEMORY-901", author: "Test Author" });
  assert.equal(ebookCreate.status, 201);
  const ebook = await ebookCreate.json();
  assert.equal((await request("POST", "/api/ebooks", { title: "Duplicate E-Book", openLibraryId: "OL-MEMORY-901" })).status, 409);
  assert.equal((await request("GET", `/api/ebooks/${ebook._id}`, undefined, "")).status, 200);
  assert.equal((await request("PUT", `/api/ebooks/${ebook._id}`, { title: "" })).status, 400);
  const ebookUpdate = await request("PUT", `/api/ebooks/${ebook._id}`, { title: "Updated Memory E-Book" });
  assert.equal(ebookUpdate.status, 200);
  assert.equal((await ebookUpdate.json()).title, "Updated Memory E-Book");
  assert.equal((await request("DELETE", `/api/ebooks/${ebook._id}`)).status, 200);
  assert.equal((await request("GET", `/api/ebooks/${ebook._id}`, undefined, "")).status, 404);
});

test("Research Paper and Author CRUD routes validate, reject duplicates, and enforce admin access", async (t) => {
  const originalSecret = process.env.AUTH_JWT_SECRET;
  process.env.AUTH_JWT_SECRET = "extended-catalog-route-integration-secret";
  const admin = { _id: "memory-admin-extended", role: "admin" };
  const reader = { _id: "memory-reader-extended", role: "user" };
  const users = new Map([[admin._id, admin], [reader._id, reader]]);
  const FakeUser = { async findById(id) { return users.get(id) || null; } };
  const FakePaper = createMemoryModel(ResearchPaper, { uniqueField: "sourceId" });
  const FakeAuthor = createMemoryModel(Author);
  const FakeBook = createMemoryModel(Book);
  const FakeEBook = createMemoryModel(EBook);
  const app = express();
  app.use(express.json());
  app.use("/api/research-papers", createResearchPaperRouter(FakePaper, FakeUser));
  app.use("/api/authors", createAuthorRouter(FakeAuthor, FakeBook, FakeEBook, FakeUser));
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const adminCookie = `librentis_session=${signSession(admin)}`;
  const readerCookie = `librentis_session=${signSession(reader)}`;
  const request = (method, path, body, cookie = adminCookie) => fetch(`${origin}${path}`, {
    method,
    headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    if (originalSecret === undefined) delete process.env.AUTH_JWT_SECRET;
    else process.env.AUTH_JWT_SECRET = originalSecret;
  });

  const paperFields = { sourceId: "test-paper-1", title: "Memory Research Paper", fullText: "Research content" };
  assert.equal((await request("POST", "/api/research-papers", paperFields, "")).status, 401);
  assert.equal((await request("POST", "/api/research-papers", paperFields, readerCookie)).status, 403);
  const paperResponse = await request("POST", "/api/research-papers", paperFields);
  assert.equal(paperResponse.status, 201);
  const paper = await paperResponse.json();
  assert.equal((await request("POST", "/api/research-papers", paperFields)).status, 409);
  assert.equal((await request("GET", `/api/research-papers/${paper._id}`, undefined, "")).status, 200);
  assert.equal((await request("PUT", `/api/research-papers/${paper._id}`, { title: "" })).status, 400);
  assert.equal((await request("PUT", `/api/research-papers/${paper._id}`, { title: "Updated Research Paper" })).status, 200);
  assert.equal((await request("DELETE", `/api/research-papers/${paper._id}`)).status, 200);
  assert.equal((await request("GET", `/api/research-papers/${paper._id}`)).status, 404);

  const authorResponse = await request("POST", "/api/authors", { name: "Memory Author" }, "");
  assert.equal(authorResponse.status, 401);
  const createdAuthor = await request("POST", "/api/authors", { name: "Memory Author" });
  assert.equal(createdAuthor.status, 201);
  const author = await createdAuthor.json();
  assert.equal((await request("GET", `/api/authors/${author._id}`, undefined, "")).status, 200);
  assert.equal((await request("PUT", `/api/authors/${author._id}`, { name: "" })).status, 400);
  assert.equal((await request("PUT", `/api/authors/${author._id}`, { name: "Updated Memory Author" })).status, 200);
  assert.equal((await request("DELETE", `/api/authors/${author._id}`)).status, 200);
  assert.equal((await request("GET", `/api/authors/${author._id}`)).status, 404);
});
