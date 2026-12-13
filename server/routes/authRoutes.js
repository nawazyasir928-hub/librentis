const express = require("express");
const bcrypt = require("bcryptjs");
const User = require("../models/User");
const { createRateLimiter, publicUser, signSession, setSessionCookie, clearSessionCookie, createRequireAuth } = require("../lib/auth");

function validEmail(value) {
  return typeof value === "string" && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function createAuthRouter(UserModel = User) {
  const router = express.Router();
  const authLimiter = createRateLimiter({ max: 12 });
  const requireAuth = createRequireAuth(UserModel);

router.post("/register", authLimiter, async (req, res, next) => {
  try {
    const name = typeof req.body.name === "string" ? req.body.name.trim() : "";
    const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const password = req.body.password;
    if (name.length < 2 || name.length > 100 || !validEmail(email) || typeof password !== "string" || password.length < 10 || password.length > 128) {
      return res.status(400).json({ message: "Enter a name, valid email, and password between 10 and 128 characters." });
    }
    const existing = await UserModel.findOne({ email }).lean();
    if (existing) return res.status(409).json({ message: "An account with that email already exists." });
    await UserModel.init();
    const passwordHash = await bcrypt.hash(password, 12);
    const isConfiguredAdmin = Boolean(process.env.ADMIN_EMAIL) && email === process.env.ADMIN_EMAIL.trim().toLowerCase();
    const user = await UserModel.create({ name, email, passwordHash, ...(isConfiguredAdmin ? { role: "admin" } : {}) });
    setSessionCookie(res, signSession(user));
    res.status(201).json({ user: publicUser(user) });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ message: "An account with that email already exists." });
    next(error);
  }
});

router.post("/login", authLimiter, async (req, res, next) => {
  try {
    const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const password = req.body.password;
    if (!validEmail(email) || typeof password !== "string" || password.length > 128) return res.status(400).json({ message: "Enter a valid email and password." });
    const user = await UserModel.findOne({ email }).select("+passwordHash");
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) return res.status(401).json({ message: "Email or password is incorrect." });
    setSessionCookie(res, signSession(user));
    res.json({ user: publicUser(user) });
  } catch (error) { next(error); }
});

router.get("/me", requireAuth, (req, res) => res.json({ user: publicUser(req.user) }));
router.post("/logout", (_req, res) => { clearSessionCookie(res); res.status(204).end(); });

return router;
}

module.exports = createAuthRouter();
module.exports.createAuthRouter = createAuthRouter;
