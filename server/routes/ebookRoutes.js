const express = require("express");
const EBook = require("../models/EBook");
const User = require("../models/User");
const { createRequireAuth, requireRole } = require("../lib/auth");
const { buildListQuery, readSort, readPage, setPageHeaders } = require("../lib/listQuery");
const { respondRouteError } = require("../lib/routeError");
const { publishLibraryActivity } = require("../lib/realtime");

function createEBookRouter(EBookModel = EBook, UserModel = User) {
const router = express.Router();
const requireAdmin = [createRequireAuth(UserModel), requireRole("admin")];

// GET all E-Books without full text
router.get("/", async (req, res) => {
  try {
    const filter = buildListQuery(req, { searchFields: ["title", "author", "category", "subjects"] , exactFields: ["category"] });
    const page = readPage(req);
    const query = EBookModel.find(filter)
      .select({ fullText: 0 })
      .sort(readSort(req, { title: "title", author: "author", year: "year" }, { field: "title", direction: 1 }));
    if (page.limit) query.skip(page.skip).limit(page.limit);
    const [ebooks, total] = await Promise.all([query.lean(), EBookModel.countDocuments(filter)]);

    console.log("E-Books returned:", ebooks.length);
    setPageHeaders(res, total, page);
    res.json(ebooks);
  } catch (error) {
    respondRouteError(res, error);
  }
});

router.get("/categories", async (_req, res) => {
  try {
    const categories = await EBookModel.distinct("category", { category: { $type: "string", $ne: "" } });
    res.json(categories.sort((left, right) => left.localeCompare(right)));
  } catch (error) {
    respondRouteError(res, error);
  }
});

// GET single E-Book with full text
router.get("/:id", async (req, res) => {
  try {
    const ebook = await EBookModel.findById(req.params.id);

    if (!ebook) {
      return res.status(404).json({ message: "E-Book not found" });
    }

    res.json(ebook);
  } catch (error) {
    respondRouteError(res, error);
  }
});

// ADD E-Book
router.post("/", ...requireAdmin, async (req, res) => {
  try {
    const ebook = await EBookModel.create(req.body);
    publishLibraryActivity({ action: "created", resource: "ebook", id: ebook._id, title: ebook.title });
    res.status(201).json(ebook);
  } catch (error) {
    respondRouteError(res, error, 400);
  }
});

// UPDATE E-Book
router.put("/:id", ...requireAdmin, async (req, res) => {
  try {
    const ebook = await EBookModel.findByIdAndUpdate(
      req.params.id,
      req.body,
      { returnDocument: "after", runValidators: true }
    );

    if (!ebook) {
      return res.status(404).json({ message: "E-Book not found" });
    }

    publishLibraryActivity({ action: "updated", resource: "ebook", id: ebook._id, title: ebook.title });
    res.json(ebook);
  } catch (error) {
    respondRouteError(res, error, 400);
  }
});

// DELETE E-Book
router.delete("/:id", ...requireAdmin, async (req, res) => {
  try {
    const ebook = await EBookModel.findByIdAndDelete(req.params.id);

    if (!ebook) {
      return res.status(404).json({ message: "E-Book not found" });
    }

    publishLibraryActivity({ action: "deleted", resource: "ebook", id: ebook._id, title: ebook.title });
    res.json({ message: "E-Book deleted successfully" });
  } catch (error) {
    respondRouteError(res, error);
  }
});

return router;
}

module.exports = createEBookRouter();
module.exports.createEBookRouter = createEBookRouter;
