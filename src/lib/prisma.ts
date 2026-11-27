import { PrismaClient } from '@prisma/client'
import { Pool } from 'pg'
import { PrismaPg } from '@prisma/adapter-pg'
import dns from 'dns'

// Force IPv4 resolution for Supabase pooler on Vercel to prevent ENETUNREACH
dns.setDefaultResultOrder('ipv4first')

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
  pool: Pool | undefined
}

const isBuild = process.env.NEXT_PHASE === 'phase-production-build';
let connectionString = process.env.DATABASE_URL || process.env.DIRECT_URL;

// Vercel build containers often fail to route to the pooler's transaction port
// (6543) via IPv6, so the build uses the direct URL. Only the build: `CI` is
// also set at runtime on some hosts, which silently moved live traffic onto
// session mode and exhausted the pooler (EAUTHTIMEOUT, 15 s requests).
if (isBuild && process.env.DIRECT_URL) {
  connectionString = process.env.DIRECT_URL;
}

// Serverless functions must use Supabase's transaction pooler (port 6543).
// Session mode (5432) holds a pooler client per connection and runs out under load.
if (!isBuild && connectionString && /pooler\.supabase\.com:5432\//.test(connectionString)) {
  connectionString = connectionString.replace(/pooler\.supabase\.com:5432\//, 'pooler.supabase.com:6543/');
}

if (!connectionString) {
  if (process.env.NODE_ENV === 'test' || process.env.CI_TEST || process.argv.some(a => a.includes('test'))) {
    connectionString = 'postgresql://postgres:postgres@localhost:5432/dummy_test_db';
  } else {
    throw new Error(
      'Missing DATABASE_URL or DIRECT_URL environment variable. ' +
      'Database connection cannot be established.',
    );
  }
}

const pool = globalForPrisma.pool ?? new Pool({
  connectionString,
  // Few connections per serverless instance, so many instances never exhaust the pooler.
  max: 2,
  idleTimeoutMillis: 10_000,
  // Fail fast on a stuck connection instead of hanging the request for 15 s+.
  connectionTimeoutMillis: 5_000,
  keepAlive: true,
})

if (!globalForPrisma.pool && !isBuild) {
  // One line per cold start, host and port only (never credentials), to confirm the mode in logs.
  try {
    const u = new URL(connectionString!)
    console.info(`[db] pool -> ${u.hostname}:${u.port || '5432'} (${u.port === '6543' ? 'transaction' : 'session/direct'} mode)`)
  } catch { /* ignore */ }
}
const adapter = new PrismaPg(pool)

export const prisma = globalForPrisma.prisma ?? new PrismaClient({ adapter })

globalForPrisma.prisma = prisma
globalForPrisma.pool = pool

export default prisma
