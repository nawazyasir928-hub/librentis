
const mongoose = require("mongoose");

const ebookSchema = new mongoose.Schema(
  {
    openLibraryId: {
      type: String,
      required: true,
      unique: true
    },
    title: {
      type: String,
      required: true,
      trim: true
    },
    author: {
      type: String,
      default: "Unknown Author"
    },
    year: {
      type: mongoose.Schema.Types.Mixed,
      default: "Not available"
    },
    cover: {
      type: String,
      default: ""
    },
    category: {
      type: String,
      default: "General"
    },
    subjects: {
      type: [String],
      default: []
    },
    fullText: {
      type: String,
      default: ""
    },
    fullTextAvailable: {
      type: Boolean,
      default: false
    },
    contentSource: {
      type: String,
      default: ""
    },
    contentLicense: {
      type: String,
      default: ""
    },
    rightsStatus: {
      type: String,
      default: "pending-review"
    },
    readUrl: {
      type: String,
      default: ""
    }
  },
  { timestamps: true }
);

module.exports = mongoose.model("EBook", ebookSchema);
