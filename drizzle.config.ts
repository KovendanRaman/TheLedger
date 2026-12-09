import { existsSync } from "node:fs";
import type { Config } from "drizzle-kit";

// Node 22 loads env files natively (no dotenv needed). Skipped in CI/Vercel,
// where DATABASE_URL comes from the environment.
if (existsSync(".env.local")) process.loadEnvFile(".env.local");

export default {
  schema: "./src/backend/lib/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL!,
  },
} satisfies Config;
