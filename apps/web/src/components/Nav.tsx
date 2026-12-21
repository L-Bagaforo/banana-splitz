type Props = { apiOnline: boolean | undefined; busy: boolean };

export function Nav({ apiOnline, busy }: Props) {
  const status = apiOnline === false ? "API offline" : busy ? "Separating" : "GPU ready";
  return (
    <nav aria-label="Main" className="label flex flex-wrap items-center gap-x-11 gap-y-3 max-sm:gap-x-5">
      <span className="text-ink">Banana Splitz</span>
      <span aria-hidden="true" className="h-3.5 w-px bg-ink/40" />
      <a href="#split" className="text-ink transition-colors duration-250">
        New split
      </a>
      <a href="#library" className="text-ink/62 transition-colors duration-250 hover:text-ink">
        Library
      </a>
      <span className="ml-auto flex items-center gap-2.5 text-ink/62" role="status">
        {status}
        {apiOnline !== false && (
          <span className="meter flex h-2.5 items-end gap-0.5" data-active={busy} aria-hidden="true">
            <i style={{ height: "40%", animationDelay: "-.3s" }} />
            <i style={{ height: "100%", animationDelay: "-.7s" }} />
            <i style={{ height: "65%", animationDelay: "-.1s" }} />
          </span>
        )}
      </span>
    </nav>
  );
}
