const test = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const { getJwtSecret, signSession, COOKIE_NAME, createRequireAuth, requireRole } = require("../lib/auth");
const express = require("express");
const { createAuthRouter } = require("../routes/authRoutes");
const { createUserRouter } = require("../routes/userRoutes");

test("JWT secret validation rejects missing and short secrets", () => {
  const original = process.env.AUTH_JWT_SECRET;
  delete process.env.AUTH_JWT_SECRET;
  assert.throws(() => getJwtSecret(), { status: 503 });
  process.env.AUTH_JWT_SECRET = "too-short";
  assert.throws(() => getJwtSecret(), { status: 503 });
  if (original === undefined) delete process.env.AUTH_JWT_SECRET;
  else process.env.AUTH_JWT_SECRET = original;
});

test("authenticated library API round-trips favorites, reading list, and reviews in memory", async (t) => {
  const originalSecret = process.env.AUTH_JWT_SECRET;
  process.env.AUTH_JWT_SECRET = "isolated-library-round-trip-secret-with-enough-entropy";
  const user = {
    _id: "memory-library-user",
    role: "user",
    favoriteBookIds: [],
    readingListBookIds: [],
    reviews: [],
    async save() {},
  };
  const app = express();
  app.use(express.json());
  app.use("/api/users", createUserRouter({ findById: async (id) => id === user._id ? user : null }));
  const server = app.listen(0, "127.0.0.1");
  t.after(() => {
    server.close();
    if (originalSecret === undefined) delete process.env.AUTH_JWT_SECRET;
    else process.env.AUTH_JWT_SECRET = originalSecret;
  });
  await new Promise((resolve) => server.once("listening", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const cookie = require("../lib/auth").signSession(user);
  const request = (method, body) => fetch(`${origin}/api/users/me/library`, { method, headers: { Cookie: `librentis_session=${cookie}`, ...(body ? { "Content-Type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const saved = await request("PUT", { favorites: ["book-7"], readingList: ["book-9"], reviews: [{ bookId: "book-7", rating: 5, text: "Helpful review" }] });
  assert.equal(saved.status, 200);
  const reloaded = await request("GET");
  const library = await reloaded.json();
  assert.deepEqual(library.favorites, ["book-7"]);
  assert.deepEqual(library.readingList, ["book-9"]);
  assert.equal(library.reviews[0].text, "Helpful review");
});

test("signed session has issuer, audience, subject, and expiry", () => {
  const original = process.env.AUTH_JWT_SECRET;
  process.env.AUTH_JWT_SECRET = "a-test-only-random-secret-with-adequate-length";
  const token = signSession({ _id: "safe-test-id", role: "user" });
  const payload = jwt.verify(token, process.env.AUTH_JWT_SECRET, { issuer: "librentis", audience: "librentis-web" });
  assert.equal(payload.sub, "safe-test-id");
  assert.equal(payload.role, "user");
  if (original === undefined) delete process.env.AUTH_JWT_SECRET;
  else process.env.AUTH_JWT_SECRET = original;
});

test("protected route rejects requests without a session cookie", async () => {
  const middleware = createRequireAuth({ findById: async () => null });
  const req = { headers: {}, ip: "test", socket: {} };
  let status = 200;
  let body;
  const res = { status(value) { status = value; return this; }, json(value) { body = value; return this; } };
  let nextCalled = false;
  await middleware(req, res, () => { nextCalled = true; });
  assert.equal(status, 401);
  assert.equal(body.message, "Sign in is required.");
  assert.equal(nextCalled, false);
  assert.equal(COOKIE_NAME, "librentis_session");
});

test("catalog role check denies normal users and permits an admin", () => {
  const middleware = requireRole("admin");
  const resultFor = (role) => {
    const req = { user: { role } };
    let status = 200;
    let body;
    let nextCalled = false;
    const res = { status(value) { status = value; return this; }, json(value) { body = value; return this; } };
    middleware(req, res, () => { nextCalled = true; });
    return { status, body, nextCalled };
  };
  assert.equal(resultFor("user").status, 403);
  assert.equal(resultFor("user").nextCalled, false);
  assert.equal(resultFor("admin").nextCalled, true);
});

test("registration, login, authenticated session, and logout work with an in-memory user model", async (t) => {
  const originalSecret = process.env.AUTH_JWT_SECRET;
  const originalAdmin = process.env.ADMIN_EMAIL;
  process.env.AUTH_JWT_SECRET = "an-isolated-auth-flow-test-secret-with-32-characters";
  delete process.env.ADMIN_EMAIL;
  const users = new Map();
  const FakeUser = {
    async init() {},
    findOne({ email }) {
      return {
        lean: async () => users.get(email) || null,
        select: async () => users.get(email) || null,
      };
    },
    async create(fields) {
      const user = { ...fields, _id: "memory-user-1", role: fields.role || "user" };
      users.set(fields.email, user);
      return user;
    },
    async findById(id) { return [...users.values()].find((user) => user._id === id) || null; },
  };
  const app = express();
  app.use(express.json());
  app.use("/api/auth", createAuthRouter(FakeUser));
  const server = app.listen(0, "127.0.0.1");
  t.after(() => {
    server.close();
    if (originalSecret === undefined) delete process.env.AUTH_JWT_SECRET;
    else process.env.AUTH_JWT_SECRET = originalSecret;
    if (originalAdmin === undefined) delete process.env.ADMIN_EMAIL;
    else process.env.ADMIN_EMAIL = originalAdmin;
  });
  await new Promise((resolve) => server.once("listening", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const post = (path, data) => fetch(`${origin}/api/auth/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });

  const registration = await post("register", { name: "Test Reader", email: "reader@example.test", password: "correct horse battery staple" });
  assert.equal(registration.status, 201);
  const registered = await registration.json();
  assert.equal(registered.user.email, "reader@example.test");
  assert.equal(Object.hasOwn(registered.user, "passwordHash"), false);
  const stored = users.get("reader@example.test");
  assert.notEqual(stored.passwordHash, "correct horse battery staple");
  assert.equal((await post("register", { name: "Test Reader", email: "reader@example.test", password: "correct horse battery staple" })).status, 409);
  assert.equal((await post("login", { email: "reader@example.test", password: "incorrect password" })).status, 401);

  const login = await post("login", { email: "READER@example.test", password: "correct horse battery staple" });
  assert.equal(login.status, 200);
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const session = await fetch(`${origin}/api/auth/me`, { headers: { Cookie: cookie } });
  assert.equal(session.status, 200);
  assert.equal((await session.json()).user.id, "memory-user-1");
  const logout = await post("logout", {});
  assert.equal(logout.status, 204);
  assert.match(logout.headers.get("set-cookie"), /Max-Age=0/);
  assert.equal((await fetch(`${origin}/api/auth/me`)).status, 401);
});
