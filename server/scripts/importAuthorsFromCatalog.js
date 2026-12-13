const path = require("node:path");
const mongoose = require("mongoose");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });

const Author = require("../models/Author");
const Book = require("../models/Book");
const EBook = require("../models/EBook");

const normalizeName = (value) => value.trim().replace(/\s+/g, " ").toLocaleLowerCase();

function isAvailableAuthor(value) {
  if (typeof value !== "string") return false;
  const name = normalizeName(value);
  return name.length > 0 && !["unknown", "unknown author", "anonymous", "n/a", "na", "none"].includes(name);
}

function requireLocalLibraryDatabase(uri) {
  let parsed;
  try {
    parsed = new URL(uri);
  } catch {
    throw new Error("MONGO_URI is not a valid MongoDB URI.");
  }

  if (!["localhost", "127.0.0.1"].includes(parsed.hostname.toLowerCase())) {
    throw new Error("Refusing to run: author import is restricted to local MongoDB.");
  }
  if (parsed.pathname.replace(/^\//, "") !== "librentis") {
    throw new Error("Refusing to run: MONGO_URI must target the librentis database.");
  }
}

async function main() {
  const uri = process.env.MONGO_URI;
  if (!uri) throw new Error("MONGO_URI is required.");
  requireLocalLibraryDatabase(uri);

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });

  const [books, ebooks, existingAuthors] = await Promise.all([
    Book.find().select("author title").sort({ title: 1 }).lean(),
    EBook.find().select("author title").sort({ title: 1 }).lean(),
    Author.find().select("name").lean(),
  ]);

  const authors = new Map();
  const addCatalogItems = (items) => {
    for (const item of items) {
      if (!isAvailableAuthor(item.author) || typeof item.title !== "string" || !item.title.trim()) continue;
      const name = item.author.trim().replace(/\s+/g, " ");
      const key = normalizeName(name);
      if (!authors.has(key)) authors.set(key, { name, titles: [] });
      authors.get(key).titles.push(item.title.trim());
    }
  };

  // Keep the same canonical spelling and deduplication as the public Authors API.
  addCatalogItems(books);
  addCatalogItems(ebooks);

  const existingNames = new Set(
    existingAuthors.filter((author) => typeof author.name === "string").map((author) => normalizeName(author.name))
  );
  const pending = [...authors.entries()].filter(([key]) => !existingNames.has(key));
  const operations = pending.map(([, author]) => ({
    updateOne: {
      filter: { name: author.name },
      update: {
        $setOnInsert: {
          name: author.name,
          photo: "",
          bio: "",
          books: author.titles,
          bookCount: author.titles.length,
        },
      },
      upsert: true,
    },
  }));

  if (operations.length) await Author.bulkWrite(operations, { ordered: false });

  const [finalCount, finalNames] = await Promise.all([
    Author.countDocuments(),
    Author.find().distinct("name"),
  ]);
  const finalKeys = new Set(finalNames.filter((name) => typeof name === "string").map(normalizeName));
  const missing = [...authors.keys()].filter((key) => !finalKeys.has(key));

  console.log(JSON.stringify({
    sourceCatalogAuthors: authors.size,
    existingAuthorDocuments: existingAuthors.length,
    attemptedSafeUpserts: operations.length,
    finalAuthorDocuments: finalCount,
    catalogAuthorsPersisted: authors.size - missing.length,
    missingCatalogAuthors: missing.length,
  }));

  if (missing.length) throw new Error("Some catalog authors were not persisted.");
}

main()
  .catch((error) => {
    console.error(`Author import failed: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
