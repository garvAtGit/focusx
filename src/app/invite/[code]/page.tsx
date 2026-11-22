import type { Metadata } from 'next';
import prisma from '@/lib/prisma';

const PLAY_PACKAGE = 'in.focusx.www.twa';

type Props = { params: Promise<{ code: string }> };

function clean(code: string) {
  return decodeURIComponent(code).trim().toLowerCase().replace(/^@/, '').replace(/[^a-z0-9._]/g, '').slice(0, 64);
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const code = clean((await params).code);
  return {
    title: `Join @${code} on FocusX`,
    description: 'Book your study space and check in with FocusX.',
    robots: { index: false },
  };
}

/**
 * Invite link: focusx.in/invite/<username>.
 *  - With the app installed (and verified app links), Android opens the app
 *    directly at this path and the app records the referral.
 *  - Otherwise this page sends people to Google Play with the code in the
 *    install referrer, which the app reads on first launch.
 */
export default async function InvitePage({ params }: Props) {
  const code = clean((await params).code);
  const inviter = code
    ? await prisma.user.findFirst({ where: { username: code }, select: { name: true, displayName: true, profilePhotoUrl: true } }).catch(() => null)
    : null;
  const referrer = encodeURIComponent(`utm_source=invite&utm_medium=referral&utm_campaign=${code}`);
  const playUrl = `https://play.google.com/store/apps/details?id=${PLAY_PACKAGE}&referrer=${referrer}`;
  const name = inviter?.displayName || inviter?.name?.split(' ')[0] || (code ? `@${code}` : 'A friend');

  return (
    <main style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#F8FAFC', padding: 24 }}>
      <div style={{ maxWidth: 380, width: '100%', textAlign: 'center' }}>
        {inviter?.profilePhotoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={inviter.profilePhotoUrl} alt="" width={88} height={88} style={{ borderRadius: 44, objectFit: 'cover', margin: '0 auto 20px' }} />
        ) : null}
        <p style={{ color: '#475569', fontSize: 15, margin: 0 }}>{code ? `@${code}` : ''}</p>
        <h1 style={{ color: '#0F172A', fontSize: 28, lineHeight: 1.2, margin: '8px 0 12px', fontWeight: 700 }}>{name} invited you to FocusX</h1>
        <p style={{ color: '#334155', fontSize: 16, lineHeight: 1.5, margin: '0 0 28px' }}>Book a seat at a study space near you and check in with your phone.</p>
        <a href={playUrl} style={{ display: 'block', background: '#0F172A', color: '#FFFFFF', padding: '16px 20px', borderRadius: 999, fontWeight: 600, textDecoration: 'none' }}>
          Get FocusX on Google Play
        </a>
      </div>
    </main>
  );
}
