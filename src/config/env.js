import "dotenv/config";
import { z } from "zod";

const schema = z
  .object({
    NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
    PORT: z.coerce.number().int().positive().default(5000),
    MONGODB_URI: z
      .string({ required_error: "MONGODB_URI is required" })
      .min(1)
      .refine((v) => /^mongodb(\+srv)?:\/\//.test(v), "MONGODB_URI must start with mongodb:// or mongodb+srv://"),
    CLIENT_URL: z.string({ required_error: "CLIENT_URL is required" }).url("CLIENT_URL must be a valid URL"),
    JWT_ACCESS_SECRET: z.string({ required_error: "JWT_ACCESS_SECRET is required" }).min(32, "JWT_ACCESS_SECRET must be at least 32 characters"),
    JWT_REFRESH_SECRET: z.string({ required_error: "JWT_REFRESH_SECRET is required" }).min(32, "JWT_REFRESH_SECRET must be at least 32 characters"),
    GOOGLE_CLIENT_ID: z.string({ required_error: "GOOGLE_CLIENT_ID is required" }).min(1, "GOOGLE_CLIENT_ID is required"),
  })
  .refine((v) => v.JWT_ACCESS_SECRET !== v.JWT_REFRESH_SECRET, {
    message: "JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be different",
    path: ["JWT_REFRESH_SECRET"],
  });

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid environment configuration:");
  for (const issue of parsed.error.issues) {
    console.error(`  - ${issue.path.join(".") || "env"}: ${issue.message}`);
  }
  console.error("Copy .env.example to .env and fill in the missing values.");
  process.exit(1);
}

export const env = {
  ...parsed.data,
  CLIENT_URL: parsed.data.CLIENT_URL.replace(/\/+$/, ""),
  isProd: parsed.data.NODE_ENV === "production",
};
