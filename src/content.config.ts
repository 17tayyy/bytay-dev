import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';
import { TOPICS } from './utils/topics';

const blog = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/blog' }),
  schema: z.object({
    title: z.string(),
    date: z.coerce.date(),
    updated: z.coerce.date().optional(),
    description: z.string(),
    tags: z.array(z.enum(TOPICS)).default([]),
    draft: z.boolean().default(false),
    // Optional per-post OG image. Can be an absolute URL or a /public-relative path.
    image: z.string().optional(),
    // Alt text for the cover illustration at src/assets/blog/<slug>/cover.svg.
    coverAlt: z.string().optional(),
  }),
});

const about = defineCollection({
  loader: glob({ pattern: 'about.md', base: './src/content' }),
  schema: z.object({}),
});

export const collections = { blog, about };
