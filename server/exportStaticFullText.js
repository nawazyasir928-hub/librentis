const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const mongoose = require("mongoose");
const dotenv = require("dotenv");

dotenv.config({ path: path.join(__dirname, ".env"), quiet: true });
mongoose.set("autoIndex", false);

const outputRoot = path.resolve(__dirname, "../public/fulltext");
const collections = [
  { model: require("./models/Book"), folder: "books", allowedRights: ["public-domain"] },
  { model: require("./models/EBook"), folder: "ebooks", allowedRights: ["public-domain"] },
  { model: require("./models/ResearchPaper"), folder: "research-papers", allowedRights: ["open-access"] },
];

async function main() {
  if (!process.argv.includes("--write")) {
    throw new Error("This read-only export requires explicit --write. It never writes to MongoDB.");
  }
  if (!process.env.MONGO_URI) throw new Error("MONGO_URI is not configured.");
  if (fs.existsSync(outputRoot) && fs.readdirSync(outputRoot).length) {
    throw new Error(`Refusing to overwrite existing export files in ${outputRoot}. Move or back up that folder manually before retrying.`);
  }

  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000, autoIndex: false });
  const summary = { database: mongoose.connection.name, output: outputRoot, collections: {}, totalFiles: 0, totalBytes: 0 };

  try {
    for (const { model, folder, allowedRights } of collections) {
      const directory = path.join(outputRoot, folder);
      fs.mkdirSync(directory, { recursive: true });
      const filter = {
        rightsStatus: { $in: allowedRights },
        fullText: { $type: "string", $ne: "" },
      };
      let count = 0;
      let bytesWritten = 0;
      const cursor = model.find(filter)
        .select("_id title author subject category year fullText contentSource contentLicense rightsStatus")
        .lean()
        .cursor();

      for await (const record of cursor) {
        const payload = JSON.stringify({
          _id: String(record._id),
          title: record.title,
          author: record.author,
          subject: record.subject,
          category: record.category,
          year: record.year,
          fullText: record.fullText,
          fullTextAvailable: true,
          contentSource: record.contentSource,
          contentLicense: record.contentLicense,
          rightsStatus: record.rightsStatus,
        });
        const compressed = zlib.gzipSync(Buffer.from(payload, "utf8"), { level: 9 });
        const file = path.join(directory, `${record._id}.json.gz`);
        const handle = await fs.promises.open(file, "wx");
        try {
          await handle.writeFile(compressed);
        } finally {
          await handle.close();
        }
        count += 1;
        bytesWritten += compressed.length;
      }

      summary.collections[folder] = { records: count, compressedBytes: bytesWritten, rightsIncluded: allowedRights };
      summary.totalFiles += count;
      summary.totalBytes += bytesWritten;
    }

    console.log(JSON.stringify(summary, null, 2));
  } finally {
    await mongoose.disconnect();
  }
}

main().catch(async (error) => {
  console.error(`Static full-text export failed: ${error.message}`);
  await mongoose.disconnect().catch(() => {});
  process.exitCode = 1;
});
