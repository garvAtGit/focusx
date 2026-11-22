import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { requireAdmin } from '@/app/actions/admin-actions';
import { StudioClient } from './StudioClient';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function StudioPage() {
  try { await requireAdmin('VIEW'); }
  catch { redirect('/admin/login?returnUrl=%2Fstudio'); }
  return <StudioClient />;
}
