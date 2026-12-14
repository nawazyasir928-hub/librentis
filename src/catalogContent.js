import { apiFetch } from "./apiClient.js";

const catalogSources = {
  books: { api: "books", catalog: "books.json", files: "books", searchFields: ["title", "author", "category", "description", "isbn"] },
  ebooks: { api: "ebooks", catalog: "ebooks.json", files: "ebooks", searchFields: ["title", "author", "category", "subjects"] },
  papers: { api: "research-papers", catalog: "research-papers.json", files: "research-papers", searchFields: ["title", "author", "subject", "description"] },
  authors: { api: "authors", catalog: "authors.json", searchFields: ["name", "bio"] },
};

function canUseStaticCatalogFallback() {
  return import.meta.env?.VITE_ALLOW_STATIC_CATALOG_FALLBACK === "true";
}

function filterStaticRecords(records, source, { search, filters, sortBy, order }) {
  let result = records.filter((record) => {
    if (search) {
      const needle = search.toLocaleLowerCase();
      const searchable = source.searchFields.map((field) => record[field]).flat().join(" ").toLocaleLowerCase();
      if (!searchable.includes(needle)) return false;
    }
    return Object.entries(filters).every(([field, value]) => {
      if (field === "ids") return value.map(String).includes(String(record.originalId));
      if (Array.isArray(value)) return value.map(String).includes(String(record[field]));
      return String(record[field]).toLocaleLowerCase() === String(value).toLocaleLowerCase();
    });
  });
  if (sortBy) {
    result = [...result].sort((left, right) => {
      const a = left[sortBy];
      const b = right[sortBy];
      const comparison = typeof a === "number" && typeof b === "number"
        ? a - b
        : String(a ?? "").localeCompare(String(b ?? ""), undefined, { numeric: true, sensitivity: "base" });
      return order === "desc" ? -comparison : comparison;
    });
  }
  return result;
}

/** Prefer the live backend catalog; permit static snapshots only in dev or by explicit opt-in. */
export async function loadCatalogPage(type, { page = 1, limit = 50, search = "", filters = {}, sortBy = "", order = "asc" } = {}) {
  const source = catalogSources[type];
  if (!source) throw new Error(`Unknown catalog type: ${type}`);
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.max(0, Math.min(100, Number(limit) || 0));
  const params = new URLSearchParams();
  if (safeLimit) {
    params.set("page", String(safePage));
    params.set("limit", String(safeLimit));
  }
  if (search.trim()) params.set("search", search.trim());
  for (const [field, value] of Object.entries(filters)) {
    if (value !== undefined && value !== null && value !== "") params.set(field, Array.isArray(value) ? value.join(",") : String(value));
  }
  if (sortBy) params.set("sortBy", sortBy);
  if (order) params.set("order", order);

  try {
    const response = await apiFetch(`/api/${source.api}${params.size ? `?${params}` : ""}`);
    if (!response.ok) throw new Error(`The ${type} API returned HTTP ${response.status}.`);
    const records = await response.json();
    if (!Array.isArray(records)) throw new Error(`The ${type} API returned an invalid catalog.`);
    return {
      records,
      total: Number(response.headers.get("X-Total-Count")) || records.length,
      page: Number(response.headers.get("X-Page")) || safePage,
      pageSize: Number(response.headers.get("X-Page-Size")) || records.length,
    };
  } catch (apiError) {
    if (!canUseStaticCatalogFallback()) {
      throw new Error(`The live ${type} catalog could not be loaded: ${apiError.message}`);
    }
    const response = await fetch(`/catalog/${source.catalog}`);
    if (!response.ok) {
      throw new Error(`The ${type} API and static catalog are unavailable: ${apiError.message}`);
    }
    const allRecords = await response.json();
    if (!Array.isArray(allRecords)) throw new Error(`The static ${type} catalog is invalid.`);
    const records = filterStaticRecords(allRecords, source, { search: search.trim(), filters, sortBy, order });
    const start = safeLimit ? (safePage - 1) * safeLimit : 0;
    return { records: safeLimit ? records.slice(start, start + safeLimit) : records, total: records.length, page: safePage, pageSize: safeLimit || records.length };
  }
}

export async function loadCatalogList(type) {
  return (await loadCatalogPage(type, { limit: 0 })).records;
}

function sameIdentity(record, identity) {
  const expected = String(identity);
  return [record?._id, record?.id, record?.originalId, record?.sourceId, record?.openLibraryId]
    .some((value) => value !== undefined && String(value) === expected);
}

async function findCatalogRecord(type, identity) {
  const source = catalogSources[type];
  if (!source) throw new Error(`Unknown catalog type: ${type}`);
  const response = await fetch(`/catalog/${source.catalog}`);
  if (!response.ok) throw new Error("The static catalog could not be loaded.");
  const records = await response.json();
  return records.find((record) => sameIdentity(record, identity)) || null;
}

async function readStaticFullText(type, identity) {
  const source = catalogSources[type];
  const response = await fetch(`/fulltext/${source.files}/${encodeURIComponent(identity)}.json.gz`);
  if (!response.ok) return null;
  if (/\btext\/html\b/i.test(response.headers.get("content-type") || "")) return null;

  const bytes = new Uint8Array(await response.arrayBuffer());
  // Vercel's SPA rewrite can return index.html with HTTP 200 for an absent asset.
  const prefix = new TextDecoder().decode(bytes.subarray(0, 32)).trimStart().toLowerCase();
  if (prefix.startsWith("<!doctype html") || prefix.startsWith("<html")) return null;

  const isGzip = bytes[0] === 0x1f && bytes[1] === 0x8b;
  let jsonBytes = bytes;
  if (isGzip) {
    if (typeof DecompressionStream !== "function") {
      throw new Error("This browser does not support reading compressed Librentis text files.");
    }
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    jsonBytes = new Uint8Array(await new Response(stream).arrayBuffer());
  }

  const record = JSON.parse(new TextDecoder().decode(jsonBytes));
  if (String(record?._id || "") !== String(identity)) {
    throw new Error("The exported full-text file does not match the requested catalog record.");
  }
  return record;
}

/** Load a catalog detail without requiring a running API in the deployed frontend. */
export async function loadCatalogDetail(type, identity, fallbackRecord = null) {
  const source = catalogSources[type];
  if (!source) throw new Error(`Unknown catalog type: ${type}`);

  let apiRecord = null;
  try {
    const response = await apiFetch(`/api/${source.api}/${encodeURIComponent(identity)}`);
    if (response.ok) apiRecord = await response.json();
  } catch {
    // Static catalog and exported full-text files are the production fallback.
  }

  let catalogRecord = fallbackRecord;
  if (!catalogRecord || !sameIdentity(catalogRecord, identity)) {
    if (canUseStaticCatalogFallback()) {
      try {
        catalogRecord = await findCatalogRecord(type, identity);
      } catch {
        catalogRecord = null;
      }
    }
  }

  const metadata = { ...(catalogRecord || {}), ...(apiRecord || {}) };
  if (typeof metadata.fullText === "string" && metadata.fullText.trim()) return metadata;

  if (canUseStaticCatalogFallback()) {
    try {
      const staticContent = await readStaticFullText(type, identity);
      if (staticContent && typeof staticContent.fullText === "string" && staticContent.fullText.trim()) {
        return { ...metadata, ...staticContent };
      }
    } catch (error) {
      console.error("Static full-text file could not be read:", error);
    }
  }

  if (Object.keys(metadata).length) return { ...metadata, fullText: "" };
  throw new Error("This catalog record is not available in the local catalog files.");
}
