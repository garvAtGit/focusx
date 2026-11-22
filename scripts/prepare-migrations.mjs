import { Pool } from "pg"

const CORE_TABLES = [
  "Booking",
  "CheckinLog",
  "Library",
  "Plan",
  "Query",
  "Relay",
  "Seat",
  "StandaloneLocker",
  "User",
]

const connectionString = process.env.DIRECT_URL || process.env.DATABASE_URL
if (!connectionString) {
  throw new Error("DIRECT_URL or DATABASE_URL is required to prepare migrations")
}

const pool = new Pool({ connectionString, max: 1 })

try {
  const { rows: tableRows } = await pool.query(
    `
      SELECT "table_name"
      FROM information_schema.tables
      WHERE "table_schema" = 'public'
        AND "table_name" = ANY($1::text[])
    `,
    [CORE_TABLES],
  )

  if (tableRows.length === 0) {
    console.log("Fresh database detected; Prisma will apply all migrations.")
  } else if (tableRows.length !== CORE_TABLES.length) {
    throw new Error(
      `Refusing to baseline a partial legacy schema: found ${tableRows.length}/${CORE_TABLES.length} core tables`,
    )
  } else {
    const { rows: historyTableRows } = await pool.query(`
      SELECT 1
      FROM information_schema.tables
      WHERE "table_schema" = 'public'
        AND "table_name" = '_prisma_migrations'
      LIMIT 1
    `)

    let successfulMigrations = 0
    if (historyTableRows.length > 0) {
      const { rows } = await pool.query(`
        SELECT COUNT(*)::int AS "count"
        FROM "_prisma_migrations"
        WHERE "finished_at" IS NOT NULL
          AND "rolled_back_at" IS NULL
      `)
      successfulMigrations = rows[0]?.count ?? 0
    }

    if (successfulMigrations === 0) {
      throw new Error("Legacy schema requires a verified backup, restored rehearsal and schema diff before an explicit baseline. No migrations were marked applied.")
    } else {
      console.log("Existing Prisma migration history detected; no baseline needed.")
    }
  }
} finally {
  await pool.end()
}
