
const express = require("express");
const router = express.Router();
const ResearchPaper = require("../models/ResearchPaper");
const { createRequireAuth, requireRole } = require("../lib/auth");
const requireAdmin = [createRequireAuth(require("../models/User")), requireRole("admin")];
const { buildListQuery, readSort, readPage, setPageHeaders } = require("../lib/listQuery");
const { respondRouteError } = require("../lib/routeError");
const { publishLibraryActivity } = require("../lib/realtime");

// GET all research papers (without full text)
router.get("/", async (req, res) => {
  try {
    const filter = buildListQuery(req, { searchFields: ["title", "author", "subject", "description"], exactFields: ["subject"] });
    const page = readPage(req);
    const query = ResearchPaper.find(filter)
      .select("-fullText")
      .sort(readSort(req, { title: "title", author: "author", year: "year" }, { field: "year", direction: -1 }));
    if (page.limit) query.skip(page.skip).limit(page.limit);
    const [papers, total] = await Promise.all([query.lean(), ResearchPaper.countDocuments(filter)]);

    setPageHeaders(res, total, page);
    res.json(papers);
  } catch (error) {
    respondRouteError(res, error);
  }
});

// GET single research paper (with complete full text)
router.get("/:id", async (req, res) => {
  try {
    const paper = await ResearchPaper.findById(req.params.id);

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
    const paper = await ResearchPaper.create(req.body);
    publishLibraryActivity({ action: "created", resource: "research-paper", id: paper._id, title: paper.title });
    res.status(201).json(paper);
  } catch (error) {
    respondRouteError(res, error, 400);
  }
});

// UPDATE research paper
router.put("/:id", ...requireAdmin, async (req, res) => {
  try {
    const paper = await ResearchPaper.findByIdAndUpdate(
      req.params.id,
      req.body,
      { new: true, runValidators: true }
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
    const paper = await ResearchPaper.findByIdAndDelete(req.params.id);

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

module.exports = router;
