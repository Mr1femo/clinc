/**
 * Greenfield-only database bootstrap (S4 Option B).
 *
 * Applies the current prisma/schema.prisma to an EMPTY database via `db push`,
 * then records the legacy migration folders as already applied so future
 * `prisma migrate deploy` only runs NEW migrations.
 *
 * Does NOT:
 * - rename or edit existing migration SQL
 * - touch the live `mcos` database
 * - rewrite history on already-applied environments
 *
 * Required:
 *   ALLOW_GREENFIELD_BOOTSTRAP=true
 *   DATABASE_URL=postgresql://…/<new_empty_db>
 *
 * Forbidden database names: mcos (and aliases below).
 */
const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const { URL } = require("url");
const { PrismaClient } = require("@prisma/client");

const prismaDir = __dirname;
const migrationsDir = path.join(prismaDir, "migrations");
const apiRoot = path.join(prismaDir, "..");

const FORBIDDEN_DB_NAMES = new Set(["mcos", "mcos_prod", "production", "prod"]);

function fail(msg) {
  console.error(`[greenfield-bootstrap] ${msg}`);
  process.exit(1);
}

function run(cmd, args, extraEnv = {}) {
  console.log(`[greenfield-bootstrap] $ ${cmd} ${args.join(" ")}`);
  const r = spawnSync(cmd, args, {
    cwd: apiRoot,
    env: { ...process.env, ...extraEnv },
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  if (r.stdout) process.stdout.write(r.stdout);
  if (r.stderr) process.stderr.write(r.stderr);
  if (r.status !== 0) {
    fail(`Command failed (${r.status}): ${cmd} ${args.join(" ")}`);
  }
}

function databaseNameFromUrl(raw) {
  try {
    const u = new URL(raw);
    const name = decodeURIComponent(u.pathname.replace(/^\//, "").split("/")[0] || "");
    return name.split("?")[0];
  } catch {
    fail("DATABASE_URL is not a valid URL");
  }
}

function listMigrationNames() {
  return fs
    .readdirSync(migrationsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .filter((n) => fs.existsSync(path.join(migrationsDir, n, "migration.sql")))
    .sort();
}

async function assertDatabaseEmpty(databaseUrl) {
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  try {
    const tables = await prisma.$queryRawUnsafe(
      `SELECT tablename FROM pg_catalog.pg_tables WHERE schemaname = 'public' ORDER BY tablename`,
    );
    if (Array.isArray(tables) && tables.length > 0) {
      fail(
        `Refusing: public schema is not empty (${tables.length} table(s)). ` +
          "Greenfield bootstrap is for brand-new empty databases only. " +
          "Never use it to overwrite an existing database.",
      );
    }
  } finally {
    await prisma.$disconnect();
  }
}

async function main() {
  if (process.env.ALLOW_GREENFIELD_BOOTSTRAP !== "true") {
    fail(
      "Refusing to run. Set ALLOW_GREENFIELD_BOOTSTRAP=true only for a disposable/new empty database. " +
        "Never use this against an existing production database.",
    );
  }

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) fail("DATABASE_URL is required");

  const dbName = databaseNameFromUrl(databaseUrl);
  if (!dbName) fail("Could not parse database name from DATABASE_URL");
  if (FORBIDDEN_DB_NAMES.has(dbName.toLowerCase())) {
    fail(
      `Refusing database name "${dbName}". Greenfield bootstrap must never target live/legacy DBs ` +
        `(blocked: ${[...FORBIDDEN_DB_NAMES].join(", ")}).`,
    );
  }

  const migrations = listMigrationNames();
  if (!migrations.length) fail("No migration folders found under prisma/migrations");

  console.log(`[greenfield-bootstrap] Target database: ${dbName}`);
  console.log(`[greenfield-bootstrap] Will baseline ${migrations.length} legacy migrations after db push`);
  console.log(
    "[greenfield-bootstrap] WARNING: Never point this at an existing production database with data.",
  );

  await assertDatabaseEmpty(databaseUrl);

  // Apply current schema.prisma (single source of truth — no hand-maintained squashed SQL).
  run("npx", ["prisma", "db", "push", "--skip-generate"], {
    DATABASE_URL: databaseUrl,
  });

  // Record legacy chain as applied on THIS database only (does not run migration SQL).
  for (const name of migrations) {
    run("npx", ["prisma", "migrate", "resolve", "--applied", name], {
      DATABASE_URL: databaseUrl,
    });
  }

  run("npx", ["prisma", "migrate", "status"], { DATABASE_URL: databaseUrl });

  console.log("[greenfield-bootstrap] Done.");
  console.log(
    "[greenfield-bootstrap] Next (optional seed on empty DB): npm run seed -w api  (ALLOW_SEED_WIPE not required)",
  );
  console.log(
    "[greenfield-bootstrap] Existing environments must keep using: npx prisma migrate deploy (legacy history).",
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
