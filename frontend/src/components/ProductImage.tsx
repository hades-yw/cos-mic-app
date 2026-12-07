/** Product photo, or nothing when the item has none. Plain <img> so any image host or SVG works. */
export function ProductImage({ src, className = "size-16" }: { src?: string | null; className?: string }) {
  if (!src) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" loading="lazy" className={`${className} shrink-0 rounded-lg border object-cover`} />
  );
}
