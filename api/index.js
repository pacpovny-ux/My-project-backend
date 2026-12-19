// Vercel serverless entry point. Locally, use `npm run dev` (src/server.js) instead.
import app from "../src/app.js";
import { connectDB } from "../src/config/db.js";

export default async function handler(req, res) {
  try {
    await connectDB();
  } catch (err) {
    console.error("MongoDB connection failed:", err.message);
    return res.status(503).json({ message: "Database unavailable. Try again shortly." });
  }
  return app(req, res);
}
