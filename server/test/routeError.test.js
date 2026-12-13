const test = require("node:test");
const assert = require("node:assert/strict");
const { respondRouteError } = require("../lib/routeError");

test("route errors use client statuses and avoid exposing internal details", () => {
  const respond = (error, fallback) => {
    let status;
    let body;
    const res = { status(value) { status = value; return this; }, json(value) { body = value; return this; } };
    respondRouteError(res, error, fallback);
    return { status, body };
  };
  assert.equal(respond({ name: "CastError", message: "private database detail" }, 500).status, 400);
  assert.equal(respond({ name: "ValidationError" }, 500).status, 400);
  assert.equal(respond({ code: 11000 }, 400).status, 409);
  assert.equal(respond({ message: "secret connection detail" }, 500).body.message, "The server could not complete this request.");
});
