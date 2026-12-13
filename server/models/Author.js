const mongoose = require("mongoose");

const authorSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true
    },
    photo: {
      type: String,
      default: ""
    },
    bio: {
      type: String,
      default: ""
    },
    books: {
      type: [String],
      default: []
    },
    bookCount: {
      type: Number,
      default: 0
    }
  },
  { timestamps: true }
);

module.exports = mongoose.model("Author", authorSchema);