import rateLimit from "express-rate-limit";

const make = (windowMs, limit, message) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { message },
  });

// General limiter for the whole API.
export const apiLimiter = make(15 * 60 * 1000, 600, "Too many requests. Please slow down.");

// Strict limiter for credential endpoints: register, login, google, forgot-password.
export const authLimiter = make(15 * 60 * 1000, 20, "Too many attempts. Try again in 15 minutes.");

// Token refresh happens in the background, so it gets a higher ceiling.
export const refreshLimiter = make(15 * 60 * 1000, 100, "Too many refresh attempts. Try again later.");
