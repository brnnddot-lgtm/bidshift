import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { neon } from "@neondatabase/serverless";

if (existsSync(".env.local")) {
  process.loadEnvFile(".env.local");
}

const connectionUrl =
  process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;

if (!connectionUrl) {
  console.error(
    "Missing DATABASE_URL (or DATABASE_URL_UNPOOLED) in .env.local or environment."
  );
  process.exit(1);
}

const sql = neon(connectionUrl);
const migrationsDir = path.resolve(process.cwd(), "migrations");
const files = readdirSync(migrationsDir)
  .filter((name) => name.endsWith(".sql"))
  .sort();

function splitSqlStatements(content) {
  return content
    .split(";")
    .map((stmt) =>
      stmt
        .split("\n")
        .filter((line) => !line.trimStart().startsWith("--"))
        .join("\n")
        .trim()
    )
    .filter((stmt) => stmt.length > 0);
}

async function main() {
  await sql.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  const appliedRows = await sql.query(
    "SELECT filename FROM schema_migrations ORDER BY filename ASC"
  );
  const applied = new Set(appliedRows.map((row) => row.filename));

  for (const file of files) {
    if (applied.has(file)) {
      console.log(`Skipping already applied migration: ${file}`);
      continue;
    }

    const fullPath = path.join(migrationsDir, file);
    const content = readFileSync(fullPath, "utf8");
    const statements = splitSqlStatements(content);

    for (const statement of statements) {
      await sql.query(statement);
    }

    await sql.query(
      "INSERT INTO schema_migrations (filename) VALUES ($1) ON CONFLICT (filename) DO NOTHING",
      [file]
    );
    console.log(`Applied migration: ${file}`);
  }

  console.log("Database migrations complete.");
}

main().catch((err) => {
  console.error(
    "Migration failed:",
    err instanceof Error ? err.message : "Unknown database error"
  );
  process.exit(1);
});
