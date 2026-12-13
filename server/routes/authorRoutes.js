const express = require("express");
const router = express.Router();
const Author = require("../models/Author");
const Book = require("../models/Book");
const EBook = require("../models/EBook");
const { createRequireAuth, requireRole } = require("../lib/auth");
const requireAdmin = [createRequireAuth(require("../models/User")), requireRole("admin")];
const { readPage, setPageHeaders } = require("../lib/listQuery");
const { respondRouteError } = require("../lib/routeError");
const { publishLibraryActivity } = require("../lib/realtime");

const normalizeName = (value) => value.trim().replace(/\s+/g, " ").toLocaleLowerCase();
const isAvailableAuthor = (value) => {
  if (typeof value !== "string") return false;
  const name = normalizeName(value);
  return name.length > 0 && !["unknown", "unknown author", "anonymous", "n/a", "na", "none"].includes(name);
};

const publicBook = (book, type) => {
  const catalogItem = { ...book };
  delete catalogItem.fullText;
  return { ...catalogItem, type };
};

async function getDirectory() {
  const [books, ebooks, storedAuthors] = await Promise.all([
    Book.find().select("-fullText").sort({ title: 1 }).lean(),
    EBook.find().select("-fullText").sort({ title: 1 }).lean(),
    Author.find().select("name photo bio").lean(),
  ]);

  const storedByName = new Map();
  for (const author of storedAuthors) {
    if (isAvailableAuthor(author.name)) {
      const key = normalizeName(author.name);
      const existing = storedByName.get(key) || {};
      const biography = author.bio && !/featured in the Librentis digital library|explore this author/i.test(author.bio)
        ? author.bio
        : "";
      storedByName.set(key, {
        photo: existing.photo || author.photo || "",
        bio: existing.bio || biography,
      });
    }
  }

  const authors = new Map();
  const addItem = (item, type) => {
    if (!isAvailableAuthor(item.author) || !item.title?.trim()) return;
    const name = item.author.trim().replace(/\s+/g, " ");
    const key = normalizeName(name);
    if (!authors.has(key)) {
      authors.set(key, { key, name, books: [], ebooks: [] });
    }
    authors.get(key)[type].push(publicBook(item, type === "books" ? "book" : "ebook"));
  };

  books.forEach((book) => addItem(book, "books"));
  ebooks.forEach((ebook) => addItem(ebook, "ebooks"));

  return [...authors.values()]
    .map((author) => {
      const metadata = storedByName.get(author.key) || {};
      const count = author.books.length + author.ebooks.length;
      return {
        ...author,
        photo: metadata.photo || "",
        bio: metadata.bio || "",
        bookCount: count,
        totalCount: count,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

// GET the live directory, derived only from Books and EBooks.
router.get("/", async (req, res) => {
  try {
    const page = readPage(req);
    const search = typeof req.query.search === "string" ? req.query.search.trim().slice(0, 120).toLocaleLowerCase() : typeof req.query.q === "string" ? req.query.q.trim().slice(0, 120).toLocaleLowerCase() : "";
    let authors = await getDirectory();
    if (search) authors = authors.filter((author) => author.name.toLocaleLowerCase().includes(search) || author.bio.toLocaleLowerCase().includes(search));
    const total = authors.length;
    if (page.limit) authors = authors.slice(page.skip, page.skip + page.limit);
    setPageHeaders(res, total, page);
    res.json(authors.map((author) => ({
      key: author.key,
      name: author.name,
      photo: author.photo,
      bio: author.bio,
      bookCount: author.bookCount,
      totalCount: author.totalCount,
    })));
  } catch (error) {
    respondRouteError(res, error);
  }
});

// GET one live author profile with the matching catalog records.
router.get("/profile", async (req, res) => {
  try {
    const requestedName = typeof req.query.name === "string" ? req.query.name : "";
    if (!isAvailableAuthor(requestedName)) {
      return res.status(400).json({ message: "A valid author name is required" });
    }
    const key = normalizeName(requestedName);
    const author = (await getDirectory()).find((entry) => entry.key === key);
    if (!author) return res.status(404).json({ message: "Author not found" });
    res.json(author);
  } catch (error) {
    respondRouteError(res, error);
  }
});

// Retain the existing Author CRUD endpoints for compatibility with admin clients.
router.get("/:id", async (req, res) => {
  try {
    const author = await Author.findById(req.params.id);
    if (!author) return res.status(404).json({ message: "Author not found" });
    res.json(author);
  } catch (error) {
    respondRouteError(res, error);
  }
});

router.post("/", ...requireAdmin, async (req, res) => {
  try {
    const author = await Author.create(req.body);
    publishLibraryActivity({ action: "created", resource: "author", id: author._id, title: author.name });
    res.status(201).json(author);
  } catch (error) {
    respondRouteError(res, error, 400);
  }
});

router.put("/:id", ...requireAdmin, async (req, res) => {
  try {
    const author = await Author.findByIdAndUpdate(req.params.id, req.body, { new: true, runValidators: true });
    if (!author) return res.status(404).json({ message: "Author not found" });
    publishLibraryActivity({ action: "updated", resource: "author", id: author._id, title: author.name });
    res.json(author);
  } catch (error) {
    respondRouteError(res, error, 400);
  }
});

router.delete("/:id", ...requireAdmin, async (req, res) => {
  try {
    const author = await Author.findByIdAndDelete(req.params.id);
    if (!author) return res.status(404).json({ message: "Author not found" });
    publishLibraryActivity({ action: "deleted", resource: "author", id: author._id, title: author.name });
    res.json({ message: "Author deleted successfully" });
  } catch (error) {
    respondRouteError(res, error);
  }
});

module.exports = router;
