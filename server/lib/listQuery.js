const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function readString(value, maxLength = 120) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLength);
}

function buildListQuery(req, { searchFields, exactFields = [], booleanFields = [], idField = "" }) {
  const filter = {};
  const search = readString(req.query.search || req.query.q);
  if (search) {
    const expression = new RegExp(escapeRegex(search), "i");
    filter.$or = searchFields.map((field) => ({ [field]: expression }));
  }
  for (const field of exactFields) {
    const value = readString(req.query[field], 80);
    if (value) filter[field] = new RegExp(`^${escapeRegex(value)}$`, "i");
  }
  for (const field of booleanFields) {
    const value = typeof req.query[field] === "string" ? req.query[field].toLowerCase() : "";
    if (["true", "1"].includes(value)) filter[field] = true;
    if (["false", "0"].includes(value)) filter[field] = false;
  }
  if (idField && typeof req.query.ids === "string") {
    const ids = req.query.ids.split(",").slice(0, 500);
    filter[idField] = { $in: ids.length && ids.every((id) => /^\d+$/.test(id)) ? ids.map(Number) : [] };
  }
  if (typeof req.query.fullTextAvailable === "string") {
    if (["true", "1"].includes(req.query.fullTextAvailable.toLowerCase())) filter.fullTextAvailable = true;
    if (["false", "0"].includes(req.query.fullTextAvailable.toLowerCase())) filter.fullTextAvailable = false;
  }
  return filter;
}

function readSort(req, allowed, fallback) {
  const key = readString(req.query.sortBy, 40);
  const field = Object.prototype.hasOwnProperty.call(allowed, key) ? allowed[key] : fallback.field;
  const direction = req.query.order === undefined
    ? fallback.direction
    : String(req.query.order).toLowerCase() === "asc" ? 1 : -1;
  return { [field]: direction };
}

function readPage(req) {
  const hasPage = req.query.page !== undefined || req.query.limit !== undefined;
  if (!hasPage) return { page: 1, limit: 0, skip: 0 };
  const pageValue = Number.parseInt(req.query.page, 10);
  const limitValue = Number.parseInt(req.query.limit, 10);
  const page = Number.isFinite(pageValue) ? Math.max(1, pageValue) : 1;
  const limit = Number.isFinite(limitValue) ? Math.min(100, Math.max(1, limitValue)) : 50;
  return { page, limit, skip: (page - 1) * limit };
}

function setPageHeaders(res, total, { page, limit }) {
  res.set("X-Total-Count", String(total));
  res.set("X-Page", String(page));
  if (limit) res.set("X-Page-Size", String(limit));
}

module.exports = { buildListQuery, readSort, readPage, setPageHeaders, escapeRegex };
