// prisma.config.ts
import "dotenv/config";
import { defineConfig, env } from "prisma/config";

const runtimeUrl = env("DATABASE_URL");

// Supabase's transaction pooler (port 6543) is correct for the application's
// runtime queries, but the Prisma schema engine used by `db push` can hang on
// it. Supabase's session pooler on the same host (port 5432) supports schema
// operations, so use that for CLI commands only. The app still connects with
// DATABASE_URL through prismaClient.js.
const cliUrl = process.env.DIRECT_URL
  ? new URL(process.env.DIRECT_URL)
  : new URL(runtimeUrl);

if (
  !process.env.DIRECT_URL &&
  cliUrl.hostname.endsWith("pooler.supabase.com") &&
  cliUrl.port === "6543"
) {
  cliUrl.port = "5432";
}

const cliDatabaseUrl = cliUrl.toString();

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: cliDatabaseUrl,
  },
});
