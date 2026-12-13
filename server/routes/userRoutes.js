const express = require("express");
const User = require("../models/User");
const { createRequireAuth } = require("../lib/auth");

function createUserRouter(UserModel = User) {
const router = express.Router();
const requireAuth = createRequireAuth(UserModel);
router.use(requireAuth);

router.get("/me/library", (req, res) => res.json({ favorites: req.user.favoriteBookIds || [], readingList: req.user.readingListBookIds || [], reviews: req.user.reviews || [] }));
router.put("/me/library", async (req, res, next) => {
  try {
    const { favorites, readingList, reviews } = req.body || {};
    const ids = (value) => Array.isArray(value) && value.length <= 5000 && value.every((id) => typeof id === "string" && id.length <= 100);
    if (!ids(favorites) || !ids(readingList) || !Array.isArray(reviews) || reviews.length > 1000) return res.status(400).json({ message: "Library data is invalid." });
    const cleanReviews = reviews.map((review) => ({ bookId: String(review.bookId || "").slice(0, 100), rating: Number(review.rating), text: String(review.text || "").slice(0, 5000) })).filter((review) => review.bookId && Number.isInteger(review.rating) && review.rating >= 1 && review.rating <= 5 && review.text);
    req.user.favoriteBookIds = [...new Set(favorites)];
    req.user.readingListBookIds = [...new Set(readingList)];
    req.user.reviews = cleanReviews;
    await req.user.save();
    res.json({ favorites: req.user.favoriteBookIds, readingList: req.user.readingListBookIds, reviews: req.user.reviews });
  } catch (error) { next(error); }
});
return router;
}

module.exports = createUserRouter();
module.exports.createUserRouter = createUserRouter;
