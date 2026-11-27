import prisma from '@/lib/prisma';

export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return Response.json({ status: 'UP' }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return Response.json({ status: 'DOWN' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
