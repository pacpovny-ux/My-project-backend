import { ZodError } from "zod";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";

export class ApiError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export function notFound(req, _res, next) {
  next(new ApiError(404, `Route not found: ${req.method} ${req.originalUrl}`));
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, _req, res, _next) {
  if (err instanceof ZodError) {
    return res.status(400).json({
      message: "Validation failed",
      errors: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }
  if (err instanceof ApiError) {
    return res.status(err.status).json({ message: err.message, ...(err.code && { code: err.code }) });
  }
  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ message: "Malformed JSON body" });
  }
  if (err.type === "entity.too.large") {
    return res.status(413).json({ message: "Request body too large" });
  }
  if (err instanceof mongoose.Error.CastError) {
    return res.status(400).json({ message: `Invalid ${err.path}` });
  }
  if (err instanceof mongoose.Error.ValidationError) {
    return res.status(400).json({
      message: "Validation failed",
      errors: Object.values(err.errors).map((e) => ({ path: e.path, message: e.message })),
    });
  }
  if (err?.code === 11000) {
    return res.status(409).json({ message: "A record with these details already exists" });
  }
  if (err instanceof jwt.TokenExpiredError) {
    return res.status(401).json({ message: "Token expired", code: "TOKEN_EXPIRED" });
  }
  if (err instanceof jwt.JsonWebTokenError) {
    return res.status(401).json({ message: "Invalid token" });
  }

  console.error(err);
  res.status(500).json({ message: env.isProd ? "Internal server error" : err.message || "Internal server error" });
}
