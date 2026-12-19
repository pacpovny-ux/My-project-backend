import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import User from "../models/User.js";
import { ApiError, asyncHandler } from "./error.middleware.js";

// Only HS256 is accepted. This blocks "alg: none" and algorithm-confusion attacks.
export const ACCESS_ALGORITHM = "HS256";

export const requireAuth = asyncHandler(async (req, _res, next) => {
  const header = req.get("authorization") || "";
  const [scheme, token] = header.split(" ");
  if (scheme !== "Bearer" || !token) throw new ApiError(401, "Authentication required");

  let payload;
  try {
    payload = jwt.verify(token, env.JWT_ACCESS_SECRET, { algorithms: [ACCESS_ALGORITHM] });
  } catch (err) {
    if (err instanceof jwt.TokenExpiredError) throw new ApiError(401, "Access token expired", "TOKEN_EXPIRED");
    throw new ApiError(401, "Invalid access token");
  }

  const user = await User.findById(payload.sub);
  if (!user) throw new ApiError(401, "Account no longer exists");
  req.user = user;
  next();
});
