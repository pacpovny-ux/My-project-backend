import { env } from "./config/env.js";
import { connectDB, setupGracefulShutdown } from "./config/db.js";
import app from "./app.js";

process.on("unhandledRejection", (reason) => {
  console.error("Unhandled rejection:", reason);
});

try {
  await connectDB();
} catch (err) {
  console.error("Could not connect to MongoDB:", err.message);
  console.error("Check MONGODB_URI and that your IP is allowed in Atlas Network Access.");
  process.exit(1);
}

const server = app.listen(env.PORT, () => {
  console.log(`TaskFlow API listening on http://localhost:${env.PORT} (${env.NODE_ENV})`);
});
setupGracefulShutdown(server);
