import { getCollection, type CollectionEntry } from "astro:content";

export type Post = CollectionEntry<"blog">;

export async function getPosts(): Promise<Post[]> {
  const posts = await getCollection("blog", ({ data }) => (import.meta.env.PROD ? !data.draft : true));
  return posts.sort((a, b) => b.data.date.valueOf() - a.data.date.valueOf());
}

export const postHref = (post: Post) => `/blog/${post.id}/`;

export function formatDate(date: Date, month: "short" | "long" = "short"): string {
  return date.toLocaleDateString("en-GB", { day: "numeric", month, year: "numeric" });
}
