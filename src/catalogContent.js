import { apiFetch } from "./apiClient.js";

const catalogSources = {
  books: { api: "books", catalog: "books.json", files: "books" },
  ebooks: { api: "ebooks", catalog: "ebooks.json", files: "ebooks" },
  papers: { api: "research-papers", catalog: "research-papers.json", files: "research-papers" },
};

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

  const bytes = new Uint8Array(await response.arrayBuffer());
  const isGzip = bytes[0] === 0x1f && bytes[1] === 0x8b;
  let jsonBytes = bytes;
  if (isGzip) {
    if (typeof DecompressionStream !== "function") {
      throw new Error("This browser does not support reading compressed Librentis text files.");
    }
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    jsonBytes = new Uint8Array(await new Response(stream).arrayBuffer());
  }

  return JSON.parse(new TextDecoder().decode(jsonBytes));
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
    try {
      catalogRecord = await findCatalogRecord(type, identity);
    } catch {
      catalogRecord = null;
    }
  }

  const metadata = { ...(catalogRecord || {}), ...(apiRecord || {}) };
  if (typeof metadata.fullText === "string" && metadata.fullText.trim()) return metadata;

  try {
    const staticContent = await readStaticFullText(type, identity);
    if (staticContent && typeof staticContent.fullText === "string" && staticContent.fullText.trim()) {
      return { ...metadata, ...staticContent };
    }
  } catch (error) {
    console.error("Static full-text file could not be read:", error);
  }

  if (Object.keys(metadata).length) return { ...metadata, fullText: "" };
  throw new Error("This catalog record is not available in the local catalog files.");
}
