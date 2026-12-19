import mongoose from "mongoose";
import { env } from "./env.js";

mongoose.set("strictQuery", true);

mongoose.connection.on("error", (err) => console.error("MongoDB error:", err.message));
mongoose.connection.on("disconnected", () => console.warn("MongoDB disconnected"));

// Reuses one connection. On serverless, warm invocations skip reconnecting.
let connecting = null;
export async function connectDB() {
  if (mongoose.connection.readyState === 1) return;
  if (!connecting) {
    connecting = mongoose
      .connect(env.MONGODB_URI, { serverSelectionTimeoutMS: 10000, maxPoolSize: 10 })
      .then(() => console.log(`MongoDB connected (${mongoose.connection.name})`))
      .catch((err) => {
        connecting = null;
        throw err;
      });
  }
  await connecting;
}

export function setupGracefulShutdown(server) {
  let closing = false;
  const shutdown = async (signal) => {
    if (closing) return;
    closing = true;
    console.log(`${signal} received. Shutting down...`);
    const force = setTimeout(() => {
      console.error("Forced shutdown after timeout");
      process.exit(1);
    }, 10000);
    force.unref();
    try {
      await new Promise((resolve) => server.close(resolve));
      await mongoose.connection.close(false);
      console.log("Shutdown complete");
      process.exit(0);
    } catch (err) {
      console.error("Error during shutdown:", err);
      process.exit(1);
    }
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}
