#!/usr/bin/env node
/**
 * Vercel build. For a Live Production deploy it also checks the settings and
 * applies pending database migrations. Any failure stops the deploy, so the
 * version already online stays up. Demo and preview deploys only build.
 */
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const REQUIRED = [
  "DATABASE_URL",
  "AUTH_SECRET",
  "AUTH_GOOGLE_ID",
  "AUTH_GOOGLE_SECRET",
  "BLOB_READ_WRITE_TOKEN",
  "BLOB_PRIVATE_READ_WRITE_TOKEN",
];

export async function migrateDatabase(url) {
  const { Pool, neonConfig } = await import("@neondatabase/serverless");
  const { drizzle } = await import("drizzle-orm/neon-serverless");
  const { migrate } = await import("drizzle-orm/neon-serverless/migrator");
  if (typeof WebSocket === "undefined") neonConfig.webSocketConstructor = (await import("ws")).default;
  const pool = new Pool({ connectionString: url });
  try {
    await migrate(drizzle(pool), { migrationsFolder: "drizzle" });
  } finally {
    await pool.end();
  }
}

async function main() {
  const live = process.env.VERCEL_ENV === "production" && process.env.NEXT_PUBLIC_DEMO === "0";
  const missing = live ? REQUIRED.filter((key) => !process.env[key]?.trim()) : [];
  if (missing.length) {
    console.error(`Live deploy stopped. Missing in Vercel → Settings → Environment Variables (Production):`);
    for (const key of missing) console.error(`  - ${key}`);
    process.exit(1);
  }

  const build = spawnSync("npm", ["run", "build"], { stdio: "inherit" });
  if (build.status !== 0) process.exit(build.status ?? 1);

  if (live) {
    console.log("Applying database migrations…");
    await migrateDatabase(process.env.DATABASE_URL_UNPOOLED?.trim() || process.env.DATABASE_URL);
    console.log("Database is up to date.");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error("Live deploy stopped: database migration failed.", error);
    process.exit(1);
  });
}
