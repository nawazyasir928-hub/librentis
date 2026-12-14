
const mongoose = require("mongoose");

const bookSchema = new mongoose.Schema(
  {
    originalId: {
      type: Number,
      required: true,
      unique: true,
    },

    title: {
      type: String,
      required: true,
      trim: true,
    },

    author: {
      type: String,
      required: true,
    },

    category: {
      type: String,
      default: "General",
    },

    isbn: {
      type: String,
      default: "",
    },

    description: {
      type: String,
      default: "",
    },

    rating: {
      type: Number,
      default: 0,
    },

    year: {
      type: Number,
      default: null,
    },

    pages: {
      type: Number,
      default: null,
    },

    color: {
      type: String,
      default: "",
    },

    isNew: {
      type: Boolean,
      default: false,
    },

    trending: {
      type: Boolean,
      default: false,
    },

    cover: {
      type: String,
      default: "",
    },

    // Actual complete book content
    fullText: {
      type: String,
      default: "",
    },

    fullTextAvailable: {
      type: Boolean,
      default: false,
    },

    contentSource: {
      type: String,
      default: "",
    },

    contentLicense: {
      type: String,
      default: "",
    },

    rightsStatus: {
      type: String,
      enum: ["public-domain", "open-access", "licensed", "unavailable"],
      default: "unavailable",
    },

    // Retained for backward compatibility; internal reader won't use it.
    readUrl: {
      type: String,
      default: "",
    },
  },
  { timestamps: true, suppressReservedKeysWarning: true }
);

module.exports = mongoose.model("Book", bookSchema);
