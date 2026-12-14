
const express = require("express");
const ResearchPaper = require("../models/ResearchPaper");
const User = require("../models/User");
const { createRequireAuth, requireRole } = require("../lib/auth");
const { buildListQuery, readSort, readPage, setPageHeaders } = require("../lib/listQuery");
const { respondRouteError } = require("../lib/routeError");
const { publishLibraryActivity } = require("../lib/realtime");

function createResearchPaperRouter(PaperModel = ResearchPaper, UserModel = User) {
const router = express.Router();
const requireAdmin = [createRequireAuth(UserModel), requireRole("admin")];

// GET all research papers (without full text)
router.get("/", async (req, res) => {
  try {
    const filter = buildListQuery(req, { searchFields: ["title", "author", "subject", "description"], exactFields: ["subject"] });
    const page = readPage(req);
    const query = PaperModel.find(filter)
      .select("-fullText")
      .sort(readSort(req, { title: "title", author: "author", year: "year" }, { field: "year", direction: -1 }));
    if (page.limit) query.skip(page.skip).limit(page.limit);
    const [papers, total] = await Promise.all([query.lean(), PaperModel.countDocuments(filter)]);

    setPageHeaders(res, total, page);
    res.json(papers);
  } catch (error) {
    respondRouteError(res, error);
  }
});

router.get("/subjects", async (_req, res) => {
  try {
    const subjects = await PaperModel.distinct("subject", { subject: { $type: "string", $ne: "" } });
    res.json(subjects.sort((left, right) => left.localeCompare(right)));
  } catch (error) {
    respondRouteError(res, error);
  }
});

// GET single research paper (with complete full text)
router.get("/:id", async (req, res) => {
  try {
    const paper = await PaperModel.findById(req.params.id);

    if (!paper) {
      return res.status(404).json({
        message: "Research paper not found"
      });
    }

    res.json(paper);
  } catch (error) {
    respondRouteError(res, error);
  }
});

// ADD research paper
router.post("/", ...requireAdmin, async (req, res) => {
  try {
    const paper = await PaperModel.create(req.body);
    publishLibraryActivity({ action: "created", resource: "research-paper", id: paper._id, title: paper.title });
    res.status(201).json(paper);
  } catch (error) {
    respondRouteError(res, error, 400);
  }
});

// UPDATE research paper
router.put("/:id", ...requireAdmin, async (req, res) => {
  try {
    const paper = await PaperModel.findByIdAndUpdate(
      req.params.id,
      req.body,
      { returnDocument: "after", runValidators: true }
    );

    if (!paper) {
      return res.status(404).json({
        message: "Research paper not found"
      });
    }

    publishLibraryActivity({ action: "updated", resource: "research-paper", id: paper._id, title: paper.title });
    res.json(paper);
  } catch (error) {
    respondRouteError(res, error, 400);
  }
});

// DELETE research paper
router.delete("/:id", ...requireAdmin, async (req, res) => {
  try {
    const paper = await PaperModel.findByIdAndDelete(req.params.id);

    if (!paper) {
      return res.status(404).json({
        message: "Research paper not found"
      });
    }

    publishLibraryActivity({ action: "deleted", resource: "research-paper", id: paper._id, title: paper.title });
    res.json({
      message: "Research paper deleted successfully"
    });
  } catch (error) {
    respondRouteError(res, error);
  }
});

return router;
}

module.exports = createResearchPaperRouter();
module.exports.createResearchPaperRouter = createResearchPaperRouter;
