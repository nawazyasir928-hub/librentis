
const express = require("express");
const http = require("node:http");
const mongoose = require("mongoose");
mongoose.set("autoIndex", false);
const cors = require("cors");
const path = require("path");
const { createRealtimeServer } = require("./lib/realtime");
require("dotenv").config({ path: path.join(__dirname, ".env") });

const app = express();

// Middleware
const allowedOrigins = (process.env.CORS_ORIGINS || "http://localhost:5174,http://127.0.0.1:5174").split(",").map((origin) => origin.trim()).filter(Boolean);
const httpServer = http.createServer(app);
const io = createRealtimeServer(httpServer, allowedOrigins);
app.disable("x-powered-by");
app.use((req, res, next) => {
  res.set("X-Content-Type-Options", "nosniff");
  res.set("X-Frame-Options", "SAMEORIGIN");
  res.set("Referrer-Policy", "strict-origin-when-cross-origin");
  next();
});
app.use(cors({ origin(origin, callback) { if (!origin || allowedOrigins.includes(origin)) return callback(null, true); const error = new Error("Origin is not allowed by CORS."); error.status = 403; return callback(error); }, credentials: true, exposedHeaders: ["X-Total-Count", "X-Page", "X-Page-Size"] }));
app.use(express.json({ limit: "1mb" }));

// Import routes
const bookRoutes = require("./routes/bookRoutes");
const ebookRoutes = require("./routes/ebookRoutes");
const researchPaperRoutes = require("./routes/researchPaperRoutes");
const authorRoutes = require("./routes/authorRoutes");

// API routes
app.use("/api/books", bookRoutes);
app.use("/api/ebooks", ebookRoutes);
app.use("/api/research-papers", researchPaperRoutes);
app.use("/api/authors", authorRoutes);
app.use("/api/auth", require("./routes/authRoutes"));
app.use("/api/users", require("./routes/userRoutes"));

// Home route
app.get("/", (req, res) => {
  res.send("Librentis Backend is Running!");
});

app.get("/health", (_req, res) => res.status(mongoose.connection.readyState === 1 ? 200 : 503).json({ status: mongoose.connection.readyState === 1 ? "ok" : "unavailable", database: mongoose.connection.readyState === 1 ? "connected" : "disconnected" }));
app.use((error, _req, res, _next) => {
  const status = Number(error.status) || (error.type === "entity.parse.failed" ? 400 : 500);
  if (status >= 500) console.error("Request failed:", error.message);
  res.status(status).json({ message: status >= 500 ? "The server could not complete this request." : error.message });
});

// MongoDB connection
const PORT = Number(process.env.PORT) || 5000;
const mongoUri = process.env.MONGO_URI;
if (!mongoUri) {
  console.error("MONGO_URI is required; refusing to start without a database connection.");
  process.exitCode = 1;
} else {
  const runtimeUri = process.env.RUNNING_IN_DOCKER === "1" ? mongoUri.replace(/@(localhost|127\.0\.0\.1)(?=[:/])/i, "@host.docker.internal").replace(/^mongodb:\/\/(localhost|127\.0\.0\.1)(?=[:/])/i, "mongodb://host.docker.internal") : mongoUri;

mongoose
  .connect(runtimeUri, { serverSelectionTimeoutMS: 10000 })
  .then(() => {
    console.log(`MongoDB connected to configured database: ${mongoose.connection.name}`);

    httpServer.listen(PORT, () => {
      console.log(`Librentis Server running on port ${PORT}`);
    });
  })
  .catch((error) => { console.error("MongoDB connection failed:", error.message); process.exit(1); });
}

async function shutdown(signal) {
  console.log(`${signal} received; closing server and database connection.`);
  await new Promise((resolve) => io.close(resolve));
  await mongoose.disconnect();
  process.exit(0);
}
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
