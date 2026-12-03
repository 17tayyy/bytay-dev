const WORDS_PER_MINUTE = 220;

export function readingTime(body: string | undefined): string {
  if (!body) return "1 min read";
  // MDX posts: leave out import lines and component tags.
  const text = body.replace(/^import\s.*$/gm, "").replace(/<[A-Z][^>]*>/g, " ");
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  const minutes = Math.max(1, Math.ceil(words / WORDS_PER_MINUTE));
  return `${minutes} min read`;
}
