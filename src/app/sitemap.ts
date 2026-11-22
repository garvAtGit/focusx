import type { MetadataRoute } from 'next';
import prisma from '@/lib/prisma';
import { client } from '@/sanity/lib/client';
import { FOCUSX_URL, localityPath } from '@/lib/public-seo';

export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // A failed source must fail the request, rather than publish an incomplete
  // sitemap that silently removes indexed libraries or posts.
  const [libraries, posts, releases] = await Promise.all([
    prisma.library.findMany({ where: { kycStatus: 'APPROVED' }, select: { id: true, city: true, locality: true, updatedAt: true } }),
    client.fetch<Array<{ slug: string; updatedAt: string }>>('*[_type == "post" && defined(slug.current) && !(_id in path("drafts.**")) && (!defined(publishedAt) || publishedAt <= now())]{"slug":slug.current,"updatedAt":_updatedAt}'),
    client.fetch<Array<{ updatedAt: string }>>('*[_type == "releaseNote" && !(_id in path("drafts.**")) && defined(deploymentUrl) && publishedAt <= now()] | order(_updatedAt desc)[0...1]{"updatedAt":_updatedAt}'),
  ]);
  const updated = libraries.reduce((latest, row) => row.updatedAt > latest ? row.updatedAt : latest, new Date('2026-11-21T22:10:08.856Z'));
  const paths = ['/', '/libraries', '/about', '/contact', '/privacy', '/delete-account', '/blog', '/changelog', '/status'];
  const routes: MetadataRoute.Sitemap = paths.map(path => ({ url: FOCUSX_URL + (path === '/' ? '' : path), lastModified: path === '/changelog' && releases[0] ? releases[0].updatedAt : updated }));
  const locations = new Map<string, Date>();
  for (const library of libraries) {
    routes.push({ url: FOCUSX_URL + '/library/' + encodeURIComponent(library.id), lastModified: library.updatedAt });
    if (!library.city) continue;
    for (const path of [localityPath(library.city), ...(library.locality ? [localityPath(library.city, library.locality)] : [])]) {
      if (!locations.has(path) || locations.get(path)! < library.updatedAt) locations.set(path, library.updatedAt);
    }
  }
  for (const [path, date] of locations) routes.push({ url: FOCUSX_URL + path, lastModified: date });
  for (const post of posts) routes.push({ url: FOCUSX_URL + '/blog/' + encodeURIComponent(post.slug), lastModified: post.updatedAt });
  return routes;
}
