const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const http = require("node:http");
const { io: createClient } = require("socket.io-client");
const { createRealtimeServer } = require("../lib/realtime");
const { createBookRouter } = require("../routes/bookRoutes");
const { signSession } = require("../lib/auth");

test("two Socket.IO clients receive a book-created event from the admin catalog route", async (t) => {
  const originalSecret = process.env.AUTH_JWT_SECRET;
  process.env.AUTH_JWT_SECRET = "socket-integration-test-secret-with-enough-entropy";
  const admin = { _id: "memory-admin", name: "Test Admin", email: "admin@example.test", role: "admin" };
  const FakeBook = {
    async create(fields) { return { ...fields, _id: "test-book-1" }; },
  };
  const FakeUser = { async findById(id) { return id === admin._id ? admin : null; } };

  const app = express();
  app.use(express.json());
  app.use("/api/books", createBookRouter(FakeBook, FakeUser));

  const server = http.createServer(app);
  const socketServer = createRealtimeServer(server, ["http://localhost:5174"]);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const clients = [
    createClient(origin, { transports: ["websocket"], reconnection: false, extraHeaders: { Origin: "http://localhost:5174" } }),
    createClient(origin, { transports: ["websocket"], reconnection: false, extraHeaders: { Origin: "http://localhost:5174" } }),
  ];

  t.after(async () => {
    clients.forEach((client) => client.disconnect());
    await new Promise((resolve) => socketServer.close(resolve));
    if (originalSecret === undefined) delete process.env.AUTH_JWT_SECRET;
    else process.env.AUTH_JWT_SECRET = originalSecret;
  });

  await Promise.all(clients.map((client) => new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Socket.IO client connection timed out")), 5000);
    client.once("connect", () => { clearTimeout(timeout); resolve(); });
    client.once("connect_error", (error) => { clearTimeout(timeout); reject(error); });
  })));

  const untrustedClient = createClient(origin, {
    transports: ["websocket"],
    reconnection: false,
    extraHeaders: { Origin: "https://untrusted.invalid" },
  });
  const rejected = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Untrusted origin was not rejected")), 5000);
    untrustedClient.once("connect_error", (error) => { clearTimeout(timeout); resolve(error); });
    untrustedClient.once("connect", () => { clearTimeout(timeout); resolve(null); });
  });
  untrustedClient.close();
  assert.ok(rejected, "untrusted browser origin must not connect");

  const unauthorized = await fetch(`${origin}/api/books`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: "Unauthorized Test", author: "Test Author", originalId: 2 }),
  });
  assert.equal(unauthorized.status, 401, "catalog writes remain protected by the existing session requirement");

  const received = clients.map((client) => new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Client did not receive catalog activity")), 5000);
    client.once("library:activity", (payload) => { clearTimeout(timeout); resolve(payload); });
  }));
  const token = signSession(admin);
  const response = await fetch(`${origin}/api/books`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: `librentis_session=${token}` },
    body: JSON.stringify({ title: "Socket.IO Integration Test", author: "Test Author", originalId: 1 }),
  });
  assert.equal(response.status, 201);

  const [first, second] = await Promise.all(received);
  assert.deepEqual(first, second);
  assert.equal(first.action, "created");
  assert.equal(first.resource, "book");
  assert.equal(first.title, "Socket.IO Integration Test");
  assert.ok(Number.isFinite(Date.parse(first.occurredAt)));
});
