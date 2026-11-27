import { defineField, defineType } from 'sanity';

export const releaseNoteType = defineType({
  name: 'releaseNote', title: 'Changelog entry', type: 'document',
  fields: [
    defineField({ name: 'title', title: 'Title', type: 'string', validation: rule => rule.required() }),
    defineField({ name: 'publishedAt', title: 'Release date', type: 'datetime', validation: rule => rule.required() }),
    defineField({ name: 'summary', title: 'Summary', type: 'text', validation: rule => rule.required() }),
    defineField({ name: 'fixes', title: 'Fixes', type: 'array', of: [{ type: 'string' }] }),
    defineField({ name: 'deploymentUrl', title: 'Verified production deployment', type: 'url', validation: rule => rule.required() }),
  ],
});
