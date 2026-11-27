import { client } from '@/sanity/lib/client';
import type { Metadata } from 'next';

export const revalidate = 300;
export const metadata: Metadata = {
  title: 'Changelog', description: 'Dated FocusX releases and fixes.',
  alternates: { canonical: 'https://www.focusx.in/changelog' },
};

type ReleaseNote = { _id: string; title: string; summary: string; publishedAt: string; fixes: string[] | null };

export default async function ChangelogPage() {
  let notes: ReleaseNote[] = [];
  let available = true;
  try {
    notes = await client.fetch<ReleaseNote[]>(`*[_type == "releaseNote" && !(_id in path("drafts.**")) && defined(deploymentUrl) && publishedAt <= now()] | order(publishedAt desc) [0...100] {_id, title, summary, publishedAt, fixes}`, {}, { next: { revalidate: 300 } });
  } catch { available = false; }
  // Reuses the existing blog reading column; dated sections follow the Linear
  // changelog pattern. No new motion, fonts, icons, or decorative components.
  return <section className="container mx-auto px-6 py-10 md:px-10 md:py-16 max-w-[680px] text-slate-900">
    <h1 className="text-4xl font-semibold tracking-tight mb-4">Changelog</h1>
    <p className="text-base text-slate-700 mb-12">FocusX releases and fixes.</p>
    {!available && <p role="status">Release notes are temporarily unavailable.</p>}
    {available && notes.length === 0 && <p>No published release notes yet.</p>}
    {notes.map(note => <article key={note._id} className="py-8 border-t border-slate-200 space-y-4">
      <time dateTime={note.publishedAt} className="text-sm text-slate-700">{new Date(note.publishedAt).toLocaleDateString('en-IN', { dateStyle: 'long', timeZone: 'Asia/Kolkata' })}</time>
      <h2 className="text-2xl font-semibold">{note.title}</h2>
      <p className="leading-7">{note.summary}</p>
      {Boolean(note.fixes?.length) && <><h3 className="font-semibold">Fixes</h3><ul className="list-disc pl-5 space-y-2">{note.fixes?.map((fix, index) => <li key={index}>{fix}</li>)}</ul></>}
    </article>)}
  </section>;
}
