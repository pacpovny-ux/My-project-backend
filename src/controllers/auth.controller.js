import crypto from "node:crypto";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { OAuth2Client } from "google-auth-library";
import { z } from "zod";
import { env } from "../config/env.js";
import User from "../models/User.js";
import RefreshToken from "../models/RefreshToken.js";
import { ApiError, asyncHandler } from "../middleware/error.middleware.js";
import { ACCESS_ALGORITHM } from "../middleware/auth.middleware.js";

const BCRYPT_COST = 12;
const ACCESS_TTL = "15m";
const REFRESH_TTL_SECONDS = 7 * 24 * 60 * 60;
const COOKIE_NAME = "refreshToken";

const googleClient = new OAuth2Client(env.GOOGLE_CLIENT_ID);
// Used to keep login timing the same whether or not the email exists.
const DUMMY_HASH = bcrypt.hashSync("taskflow-timing-equalizer", BCRYPT_COST);

const sha256 = (v) => crypto.createHash("sha256").update(v).digest("hex");

// ---------- cookies & tokens ----------
const cookieOptions = {
  httpOnly: true,
  sameSite: "lax",
  secure: env.isProd,
  path: "/api/auth",
};
const setRefreshCookie = (res, token) =>
  res.cookie(COOKIE_NAME, token, { ...cookieOptions, maxAge: REFRESH_TTL_SECONDS * 1000 });
const clearRefreshCookie = (res) => res.clearCookie(COOKIE_NAME, cookieOptions);

const signAccessToken = (userId) =>
  jwt.sign({}, env.JWT_ACCESS_SECRET, { subject: String(userId), expiresIn: ACCESS_TTL, algorithm: ACCESS_ALGORITHM });

async function issueSession(req, res, user) {
  const refreshToken = jwt.sign({}, env.JWT_REFRESH_SECRET, {
    subject: String(user._id),
    expiresIn: REFRESH_TTL_SECONDS,
    algorithm: ACCESS_ALGORITHM,
    jwtid: crypto.randomUUID(),
  });
  await RefreshToken.create({
    user: user._id,
    tokenHash: sha256(refreshToken),
    expiresAt: new Date(Date.now() + REFRESH_TTL_SECONDS * 1000),
    userAgent: (req.get("user-agent") || "").slice(0, 255),
  });
  setRefreshCookie(res, refreshToken);
  return signAccessToken(user._id);
}

// ---------- validation ----------
const emailField = z.string().trim().toLowerCase().email("Enter a valid email address").max(254);

const registerSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  email: emailField,
  password: z.string().min(8, "Password must be at least 8 characters").max(128),
});

const loginSchema = z.object({
  email: emailField,
  password: z.string().min(1, "Password is required").max(128),
});

const googleSchema = z
  .object({ idToken: z.string().min(10).optional(), credential: z.string().min(10).optional() })
  .refine((v) => v.idToken || v.credential, { message: "idToken is required", path: ["idToken"] });

const forgotSchema = z.object({ email: emailField });

const profileSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    avatar: z
      .string()
      .trim()
      .max(2048)
      .refine((v) => v === "" || /^https?:\/\//i.test(v), "Avatar must be an http(s) URL")
      .optional(),
    preferences: z
      .object({
        theme: z.enum(["light", "dark", "system"]).optional(),
        compactMode: z.boolean().optional(),
        emailNotifications: z.boolean().optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

// ---------- handlers ----------
export const register = asyncHandler(async (req, res) => {
  const { name, email, password } = registerSchema.parse(req.body);

  if (await User.exists({ email })) throw new ApiError(409, "An account with this email already exists");

  const user = await User.create({
    name,
    email,
    password: await bcrypt.hash(password, BCRYPT_COST),
    authProvider: "local",
  });
  const accessToken = await issueSession(req, res, user);
  res.status(201).json({ user, accessToken });
});

export const login = asyncHandler(async (req, res) => {
  const { email, password } = loginSchema.parse(req.body);

  const user = await User.findOne({ email }).select("+password");
  const ok = await bcrypt.compare(password, user?.password || DUMMY_HASH);
  if (!user || !user.password || !ok) throw new ApiError(401, "Invalid email or password");

  const accessToken = await issueSession(req, res, user);
  res.json({ user, accessToken });
});

export const googleAuth = asyncHandler(async (req, res) => {
  const body = googleSchema.parse(req.body);
  const idToken = body.idToken || body.credential;

  let payload;
  try {
    const ticket = await googleClient.verifyIdToken({ idToken, audience: env.GOOGLE_CLIENT_ID });
    payload = ticket.getPayload();
  } catch {
    throw new ApiError(401, "Invalid Google credential");
  }
  if (!payload?.sub || !payload.email || !payload.email_verified) {
    throw new ApiError(401, "Google account email is not verified");
  }

  const email = payload.email.toLowerCase();
  let user = await User.findOne({ googleId: payload.sub }).select("+password");

  if (!user) {
    user = await User.findOne({ email }).select("+password");
    if (user) {
      // Link Google to the existing email/password account instead of duplicating it.
      if (user.googleId && user.googleId !== payload.sub) {
        throw new ApiError(409, "This email is linked to a different Google account");
      }
      user.googleId = payload.sub;
      user.authProvider = user.password ? "both" : "google";
      if (!user.avatar && payload.picture) user.avatar = payload.picture;
      await user.save();
    } else {
      user = await User.create({
        name: (payload.name || email.split("@")[0]).slice(0, 80),
        email,
        googleId: payload.sub,
        avatar: payload.picture || "",
        authProvider: "google",
      });
    }
  }

  const accessToken = await issueSession(req, res, user);
  res.json({ user, accessToken });
});

export const refresh = asyncHandler(async (req, res) => {
  const fail = (message) => {
    clearRefreshCookie(res);
    throw new ApiError(401, message);
  };

  const token = req.cookies?.[COOKIE_NAME];
  if (!token) fail("No refresh token");

  let payload;
  try {
    payload = jwt.verify(token, env.JWT_REFRESH_SECRET, { algorithms: [ACCESS_ALGORITHM] });
  } catch {
    fail("Invalid or expired refresh token");
  }

  const record = await RefreshToken.findOne({ tokenHash: sha256(token) });
  if (!record) fail("Session not found");

  if (record.revokedAt) {
    // A rotated token was presented again: assume theft and end every session for this user.
    await RefreshToken.deleteMany({ user: record.user });
    fail("Session is no longer valid");
  }
  if (record.expiresAt <= new Date()) fail("Session expired");

  const user = await User.findById(payload.sub);
  if (!user) fail("Account no longer exists");

  record.revokedAt = new Date();
  await record.save();

  const accessToken = await issueSession(req, res, user);
  res.json({ user, accessToken });
});

export const logout = asyncHandler(async (req, res) => {
  const token = req.cookies?.[COOKIE_NAME];
  if (token) await RefreshToken.deleteOne({ tokenHash: sha256(token) });
  clearRefreshCookie(res);
  res.json({ message: "Logged out" });
});

export const getMe = asyncHandler(async (req, res) => {
  res.json({ user: req.user });
});

export const updateProfile = asyncHandler(async (req, res) => {
  const data = profileSchema.parse(req.body);

  const $set = {};
  if (data.name !== undefined) $set.name = data.name;
  if (data.avatar !== undefined) $set.avatar = data.avatar;
  for (const [k, v] of Object.entries(data.preferences || {})) $set[`preferences.${k}`] = v;
  if (Object.keys($set).length === 0) throw new ApiError(400, "No changes provided");

  const user = await User.findByIdAndUpdate(req.user._id, { $set }, { new: true, runValidators: true });
  res.json({ user });
});

// There is no mail service in this stack, so no email is sent. The response is identical
// whether or not the account exists, so the endpoint cannot be used to discover registered emails.
export const forgotPassword = asyncHandler(async (req, res) => {
  forgotSchema.parse(req.body);
  res.json({ message: "If an account exists for that email, a reset link has been sent." });
});
