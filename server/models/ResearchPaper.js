
const mongoose = require("mongoose");

const researchPaperSchema = new mongoose.Schema(
  {
    sourceId: {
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
      default: "Unknown"
    },

    subject: {
      type: String,
      default: "Computer Science"
    },

    year: {
      type: mongoose.Schema.Types.Mixed,
      default: "N/A"
    },

    image: {
      type: String,
      default: ""
    },

    description: {
      type: String,
      default: ""
    },

    fullText: {
      type: String,
      required: true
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
      enum: ["public-domain", "open-access", "licensed", "unavailable"],
      default: "unavailable"
    }
  },
  { timestamps: true }
);

module.exports = mongoose.model("ResearchPaper", researchPaperSchema);
