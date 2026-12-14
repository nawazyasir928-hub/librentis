
const express = require("express");
const Book = require("../models/Book");
const User = require("../models/User");
const { createRequireAuth, requireRole } = require("../lib/auth");
const { buildListQuery, readSort, readPage, setPageHeaders } = require("../lib/listQuery");
const { respondRouteError } = require("../lib/routeError");
const { publishLibraryActivity } = require("../lib/realtime");

function createBookRouter(BookModel = Book, UserModel = User) {
const router = express.Router();
const requireAdmin = [createRequireAuth(UserModel), requireRole("admin")];

// GET all books WITHOUT full text
router.get("/", async (req, res) => {
  try {
    const filter = buildListQuery(req, { searchFields: ["title", "author", "category", "description", "isbn"], exactFields: ["category"], booleanFields: ["isNew", "trending"], idField: "originalId" });
    const page = readPage(req);
    const query = BookModel.find(filter)
      .select("-fullText")
      .sort(readSort(req, { title: "title", author: "author", year: "year", rating: "rating", originalId: "originalId" }, { field: "originalId", direction: 1 }));
    if (page.limit) query.skip(page.skip).limit(page.limit);
    const [books, total] = await Promise.all([query.lean(), BookModel.countDocuments(filter)]);

    setPageHeaders(res, total, page);
    res.json(books);
  } catch (error) {
    respondRouteError(res, error);
  }
});

router.get("/categories", async (_req, res) => {
  try {
    const categories = await BookModel.distinct("category", { category: { $type: "string", $ne: "" } });
    res.json(categories.sort((left, right) => left.localeCompare(right)));
  } catch (error) {
    respondRouteError(res, error);
  }
});

// GET single book WITH full text
router.get("/:id", async (req, res) => {
  try {
    const book = await BookModel.findById(req.params.id).lean();

    if (!book) {
      return res.status(404).json({ message: "Book not found" });
    }

    res.json(book);
  } catch (error) {
    respondRouteError(res, error);
  }
});

// ADD book
router.post("/", ...requireAdmin, async (req, res) => {
  try {
    const book = await BookModel.create(req.body);
    publishLibraryActivity({ action: "created", resource: "book", id: book._id, title: book.title });
    res.status(201).json(book);
  } catch (error) {
    respondRouteError(res, error, 400);
  }
});

// UPDATE book
router.put("/:id", ...requireAdmin, async (req, res) => {
  try {
    const book = await BookModel.findByIdAndUpdate(
      req.params.id,
      req.body,
      { returnDocument: "after", runValidators: true }
    );

    if (!book) {
      return res.status(404).json({ message: "Book not found" });
    }

    publishLibraryActivity({ action: "updated", resource: "book", id: book._id, title: book.title });
    res.json(book);
  } catch (error) {
    respondRouteError(res, error, 400);
  }
});

// DELETE book
router.delete("/:id", ...requireAdmin, async (req, res) => {
  try {
    const book = await BookModel.findByIdAndDelete(req.params.id);

    if (!book) {
      return res.status(404).json({ message: "Book not found" });
    }

    publishLibraryActivity({ action: "deleted", resource: "book", id: book._id, title: book.title });
    res.json({ message: "Book deleted successfully" });
  } catch (error) {
    respondRouteError(res, error);
  }
});

return router;
}

module.exports = createBookRouter();
module.exports.createBookRouter = createBookRouter;
