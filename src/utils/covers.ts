const covers = import.meta.glob<string>("/src/assets/blog/*/cover.svg", {
  query: "?raw",
  import: "default",
  eager: true,
});

export function coverSvg(postId: string): string | undefined {
  return covers[`/src/assets/blog/${postId}/cover.svg`]?.replace("<svg", '<svg preserveAspectRatio="xMidYMid slice"');
}
