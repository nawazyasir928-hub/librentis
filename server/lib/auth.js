const jwt = require("jsonwebtoken");

const COOKIE_NAME = "librentis_session";
const SESSION_SECONDS = 7 * 24 * 60 * 60;

function getJwtSecret() {
  const secret = process.env.AUTH_JWT_SECRET;
  if (!secret || secret.length < 32) {
    const error = new Error("Authentication is not configured. Set AUTH_JWT_SECRET to a random value of at least 32 characters.");
    error.status = 503;
    throw error;
  }
  return secret;
}

function signSession(user) {
  return jwt.sign(
    { role: user.role || "user" },
    getJwtSecret(),
    { subject: String(user._id || user.id), issuer: "librentis", audience: "librentis-web", expiresIn: SESSION_SECONDS }
  );
}

function cookieOptions() {
  const secure = process.env.COOKIE_SECURE === "true" || (process.env.NODE_ENV === "production" && process.env.COOKIE_SECURE !== "false");
  return `Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_SECONDS}${secure ? "; Secure" : ""}`;
}

function setSessionCookie(res, token) {
  res.append("Set-Cookie", `${COOKIE_NAME}=${encodeURIComponent(token)}; ${cookieOptions()}`);
}

function clearSessionCookie(res) {
  const secure = process.env.COOKIE_SECURE === "true" || (process.env.NODE_ENV === "production" && process.env.COOKIE_SECURE !== "false");
  res.append("Set-Cookie", `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? "; Secure" : ""}`);
}

function readCookie(req, key) {
  const header = req.headers.cookie || "";
  for (const item of header.split(";")) {
    const [name, ...value] = item.trim().split("=");
    if (name === key) {
      try { return decodeURIComponent(value.join("=")); } catch { return ""; }
    }
  }
  return "";
}

function createRequireAuth(User) {
  return async function requireAuth(req, res, next) {
    try {
      const token = readCookie(req, COOKIE_NAME);
      if (!token) return res.status(401).json({ message: "Sign in is required." });
      const payload = jwt.verify(token, getJwtSecret(), { issuer: "librentis", audience: "librentis-web" });
      const user = await User.findById(payload.sub);
      if (!user) return res.status(401).json({ message: "The session is no longer valid." });
      req.user = user;
      next();
    } catch (error) {
      if (error.status === 503) return res.status(503).json({ message: error.message });
      if (error.name === "TokenExpiredError" || error.name === "JsonWebTokenError" || error.name === "CastError") {
        return res.status(401).json({ message: "Sign in again to continue." });
      }
      next(error);
    }
  };
}

function requireRole(role) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ message: "Sign in is required." });
    if (req.user.role !== role) return res.status(403).json({ message: "You do not have permission to change library records." });
    next();
  };
}

function createRateLimiter({ windowMs = 15 * 60 * 1000, max = 10 } = {}) {
  const buckets = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const key = req.ip || req.socket.remoteAddress || "unknown";
    let bucket = buckets.get(key);
    if (!bucket || now - bucket.startedAt >= windowMs) {
      bucket = { startedAt: now, count: 0 };
      buckets.set(key, bucket);
    }
    bucket.count += 1;
    if (bucket.count > max) {
      res.set("Retry-After", String(Math.ceil((windowMs - (now - bucket.startedAt)) / 1000)));
      return res.status(429).json({ message: "Too many authentication attempts. Try again later." });
    }
    if (buckets.size > 10000) {
      for (const [address, value] of buckets) if (now - value.startedAt >= windowMs) buckets.delete(address);
    }
    next();
  };
}

function publicUser(user) {
  return { id: String(user._id || user.id), name: user.name, email: user.email, role: user.role || "user" };
}

module.exports = { COOKIE_NAME, getJwtSecret, signSession, setSessionCookie, clearSessionCookie, createRequireAuth, requireRole, createRateLimiter, publicUser };
