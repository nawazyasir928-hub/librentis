const express = require("express");
const Author = require("../models/Author");
const Book = require("../models/Book");
const EBook = require("../models/EBook");
const User = require("../models/User");
const { createRequireAuth, requireRole } = require("../lib/auth");
const { readPage, setPageHeaders, escapeRegex } = require("../lib/listQuery");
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

function createAuthorRouter(AuthorModel = Author, BookModel = Book, EBookModel = EBook, UserModel = User) {
const router = express.Router();
const requireAdmin = [createRequireAuth(UserModel), requireRole("admin")];

function normalizedAggregationName(field, lowercase = false) {
  let input = { $trim: { input: field } };
  for (const whitespace of ["\t", "\n", "\r"]) {
    input = { $replaceAll: { input, find: whitespace, replacement: " " } };
  }
  const words = {
    $filter: {
      input: { $split: [input, " "] },
      as: "word",
      cond: { $ne: ["$$word", ""] },
    },
  };
  const collapsed = {
    $reduce: {
      input: words,
      initialValue: "",
      in: { $cond: [{ $eq: ["$$value", ""] }, "$$this", { $concat: ["$$value", " ", "$$this"] }] },
    },
  };
  return lowercase ? { $toLower: collapsed } : collapsed;
}

function catalogAuthorStages() {
  return [
    { $match: { author: { $type: "string" }, title: { $type: "string", $ne: "" } } },
    { $project: { name: normalizedAggregationName("$author"), key: normalizedAggregationName("$author", true) } },
    { $match: { key: { $nin: ["", "unknown", "unknown author", "anonymous", "n/a", "na", "none"] } } },
  ];
}

async function getDirectory({ page, search = "" }) {
  const safeSearch = search.trim().slice(0, 120);
  const searchExpression = safeSearch ? new RegExp(safeSearch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") : null;
  const dataStages = [
    { $sort: { name: 1, _id: 1 } },
    ...(page.limit ? [{ $skip: page.skip }, { $limit: page.limit }] : []),
    { $project: { _id: 0, key: "$_id", name: 1, photo: { $ifNull: ["$metadata.photo", ""] }, bio: { $ifNull: ["$metadata.bio", ""] }, bookCount: "$bookCount", totalCount: "$bookCount" } },
  ];
  const pipeline = [
    ...catalogAuthorStages(),
    { $unionWith: { coll: EBookModel.collection.name, pipeline: catalogAuthorStages() } },
    { $group: { _id: "$key", name: { $first: "$name" }, bookCount: { $sum: 1 } } },
    {
      $lookup: {
        from: AuthorModel.collection.name,
        let: { key: "$_id" },
        pipeline: [
          { $match: { name: { $type: "string" } } },
          { $addFields: { normalizedName: normalizedAggregationName("$name", true) } },
          { $match: { $expr: { $eq: ["$normalizedName", "$$key"] } } },
          { $project: { _id: 0, photo: 1, bio: 1 } },
          { $limit: 1 },
        ],
        as: "storedMetadata",
      },
    },
    { $addFields: { metadata: { $arrayElemAt: ["$storedMetadata", 0] } } },
    ...(searchExpression ? [{ $match: { $or: [{ name: searchExpression }, { "metadata.bio": searchExpression }] } }] : []),
    { $facet: { total: [{ $count: "count" }], data: dataStages } },
  ];
  const [result] = await BookModel.aggregate(pipeline);
  return {
    authors: result?.data || [],
    total: result?.total?.[0]?.count || 0,
  };
}

// GET the live directory, derived only from Books and EBooks.
router.get("/", async (req, res) => {
  try {
    const page = readPage(req);
    const search = typeof req.query.search === "string" ? req.query.search.trim().slice(0, 120).toLocaleLowerCase() : typeof req.query.q === "string" ? req.query.q.trim().slice(0, 120).toLocaleLowerCase() : "";
    const result = await getDirectory({ page, search });
    setPageHeaders(res, result.total, page);
    res.json(result.authors);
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
    const pattern = new RegExp(`^${key.split(" ").map(escapeRegex).join("\\s+")}$`, "i");
    const [books, ebooks, storedAuthors] = await Promise.all([
      BookModel.find({ author: pattern }).select("-fullText").sort({ title: 1 }).lean(),
      EBookModel.find({ author: pattern }).select("-fullText").sort({ title: 1 }).lean(),
      AuthorModel.find({ name: pattern }).select("name photo bio").lean(),
    ]);
    if (!books.length && !ebooks.length) return res.status(404).json({ message: "Author not found" });
    const metadata = storedAuthors.reduce((value, author) => {
      const bio = author.bio && !/featured in the Librentis digital library|explore this author/i.test(author.bio) ? author.bio : "";
      return { photo: value.photo || author.photo || "", bio: value.bio || bio };
    }, { photo: "", bio: "" });
    const name = (books[0]?.author || ebooks[0]?.author || requestedName).trim().replace(/\s+/g, " ");
    const bookCount = books.length + ebooks.length;
    res.json({
      key,
      name,
      books: books.map((book) => publicBook(book, "book")),
      ebooks: ebooks.map((ebook) => publicBook(ebook, "ebook")),
      photo: metadata.photo,
      bio: metadata.bio,
      bookCount,
      totalCount: bookCount,
    });
  } catch (error) {
    respondRouteError(res, error);
  }
});

// Retain the existing Author CRUD endpoints for compatibility with admin clients.
router.get("/:id", async (req, res) => {
  try {
    const author = await AuthorModel.findById(req.params.id);
    if (!author) return res.status(404).json({ message: "Author not found" });
    res.json(author);
  } catch (error) {
    respondRouteError(res, error);
  }
});

router.post("/", ...requireAdmin, async (req, res) => {
  try {
    const author = await AuthorModel.create(req.body);
    publishLibraryActivity({ action: "created", resource: "author", id: author._id, title: author.name });
    res.status(201).json(author);
  } catch (error) {
    respondRouteError(res, error, 400);
  }
});

router.put("/:id", ...requireAdmin, async (req, res) => {
  try {
    const author = await AuthorModel.findByIdAndUpdate(req.params.id, req.body, { returnDocument: "after", runValidators: true });
    if (!author) return res.status(404).json({ message: "Author not found" });
    publishLibraryActivity({ action: "updated", resource: "author", id: author._id, title: author.name });
    res.json(author);
  } catch (error) {
    respondRouteError(res, error, 400);
  }
});

router.delete("/:id", ...requireAdmin, async (req, res) => {
  try {
    const author = await AuthorModel.findByIdAndDelete(req.params.id);
    if (!author) return res.status(404).json({ message: "Author not found" });
    publishLibraryActivity({ action: "deleted", resource: "author", id: author._id, title: author.name });
    res.json({ message: "Author deleted successfully" });
  } catch (error) {
    respondRouteError(res, error);
  }
});

return router;
}

module.exports = createAuthorRouter();
module.exports.createAuthorRouter = createAuthorRouter;
