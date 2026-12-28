import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "./schema";

let cached: ReturnType<typeof drizzle<typeof schema>> | null = null;

export function hasDatabase() {
  return Boolean(process.env.DATABASE_URL);
}

export function getDb() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL is not set. See docs/GO_LIVE.md.");
  }
  if (!cached) {
    const pool = new Pool({ connectionString: url, max: 10 });
    // An idle connection dropped by the server must not crash the process.
    pool.on("error", (error) => console.error("Idle database connection lost", error));
    cached = drizzle(pool, { schema });
  }
  return cached;
}

export type Database = ReturnType<typeof getDb>;
