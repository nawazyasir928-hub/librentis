const test = require("node:test");
const assert = require("node:assert/strict");
const { buildListQuery, readSort, readPage } = require("../lib/listQuery");

test("search input is escaped and exact filters are allowlisted", () => {
  const filter = buildListQuery({ query: { q: "A.*", category: "History", ignored: "x" } }, { searchFields: ["title"], exactFields: ["category"] });
  assert.equal(filter.$or[0].title.source, "A\\.\\*");
  assert.equal(filter.category.source, "^History$");
  assert.equal(Object.hasOwn(filter, "ignored"), false);
});

test("pagination clamps page size and sort chooses only allowlisted fields", () => {
  assert.deepEqual(readPage({ query: { page: "0", limit: "5000" } }), { page: 1, limit: 100, skip: 0 });
  assert.deepEqual(readSort({ query: { sortBy: "__proto__", order: "asc" } }, { title: "title" }, { field: "title", direction: -1 }), { title: 1 });
  assert.deepEqual(readSort({ query: {} }, { title: "title" }, { field: "title", direction: 1 }), { title: 1 });
});

test("boolean and numeric identity filters only accept explicit values", () => {
  const filter = buildListQuery({ query: { isNew: "true", trending: "0", ids: "1,2,3" } }, {
    searchFields: ["title"],
    booleanFields: ["isNew", "trending"],
    idField: "originalId",
  });
  assert.deepEqual(filter, { isNew: true, trending: false, originalId: { $in: [1, 2, 3] } });
  const invalidIds = buildListQuery({ query: { ids: "1,nope" } }, { searchFields: ["title"], idField: "originalId" });
  assert.deepEqual(invalidIds, { originalId: { $in: [] } });
});
