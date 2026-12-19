/** "Thinking…" with three pulsing dots (still when reduced motion is on). */
export function ThinkingDots() {
  return (
    <span role="status" className="inline-flex items-center gap-2 text-muted-foreground">
      <span aria-hidden="true" className="inline-flex gap-1">
        {[0, 150, 300].map((delay) => (
          <span
            key={delay}
            className="size-1.5 animate-pulse rounded-full bg-primary motion-reduce:animate-none"
            style={{ animationDelay: `${delay}ms` }}
          />
        ))}
      </span>
      <span className="sw-shiny">Thinking…</span>
    </span>
  );
}
