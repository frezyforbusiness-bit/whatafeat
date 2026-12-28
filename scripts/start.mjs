/**
 * Entry point of the container: check the settings, bring the database up to
 * date, then start the app. If a step fails the process stops and the host
 * keeps the previous version online.
 */
import { existsSync } from "node:fs";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { storageConfig } from "../lib/storage-config.ts";

const env = process.env;

function missingSettings() {
  const missing = ["DATABASE_URL", "AUTH_SECRET", "AUTH_GOOGLE_ID", "AUTH_GOOGLE_SECRET"].filter(
    (key) => !env[key]?.trim(),
  );
  if (!storageConfig()) missing.push("the file bucket (BUCKET, ENDPOINT, ACCESS_KEY_ID, SECRET_ACCESS_KEY)");
  if (!env.NEXT_PUBLIC_APP_URL?.trim()) missing.push("a public domain, or NEXT_PUBLIC_APP_URL");
  if (env.PAYMENTS_ENABLED === "1") {
    missing.push(...["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "CRON_SECRET"].filter((key) => !env[key]?.trim()));
  }
  return missing;
}

async function migrateDatabase() {
  const client = new pg.Client({ connectionString: env.DATABASE_URL });
  await client.connect();
  try {
    // Two copies starting together must not migrate at the same time.
    await client.query("select pg_advisory_lock(727274)");
    await migrate(drizzle(client), { migrationsFolder: "drizzle" });
  } finally {
    await client.end();
  }
}

async function main() {
  if (!existsSync("demo-build")) {
    if (!env.NEXT_PUBLIC_APP_URL?.trim() && env.RAILWAY_PUBLIC_DOMAIN) {
      env.NEXT_PUBLIC_APP_URL = `https://${env.RAILWAY_PUBLIC_DOMAIN}`;
    }
    const missing = missingSettings();
    if (missing.length) {
      console.error(`Whatafeat cannot start. Missing settings:\n${missing.map((m) => `  - ${m}`).join("\n")}`);
      console.error("See docs/GO_LIVE.md.");
      process.exit(1);
    }
    // Behind a proxy the app cannot see its own address; Google sign-in needs it.
    env.AUTH_URL ??= env.NEXT_PUBLIC_APP_URL;
    await migrateDatabase();
    console.log("Database is up to date.");
  }
  env.HOSTNAME = "0.0.0.0";
  const server = "./server.js";
  await import(server);
}

main().catch((error) => {
  console.error("Whatafeat could not start.", error);
  process.exit(1);
});
