import { Link } from "wouter";

type Props = { path: string; apiOnline: boolean | undefined; busy: boolean };

const PAGES = [
  { href: "/split", name: "Split" },
  { href: "/library", name: "Library" },
];

export function Nav({ path, apiOnline, busy }: Props) {
  const status = apiOnline === false ? "API offline" : busy ? "Separating" : "GPU ready";
  return (
    <nav aria-label="Main" className="label mx-auto grid max-w-page grid-cols-[1fr_auto_1fr] items-center gap-x-6 gap-y-5 max-sm:grid-cols-[1fr_auto]">
      <Link href="/" className="justify-self-start text-ink" aria-current={path === "/" ? "page" : undefined}>
        Banana Splitz
      </Link>
      {/* On phones the page links get a line of their own, under the brand and the status. */}
      <div className="flex gap-x-11 max-sm:order-last max-sm:col-span-2 max-sm:justify-center">
        {PAGES.map(({ href, name }) => (
          <Link
            key={href}
            href={href}
            aria-current={path === href ? "page" : undefined}
            className="text-ink/62 transition-colors duration-250 hover:text-ink aria-[current=page]:text-ink"
          >
            {name}
          </Link>
        ))}
      </div>
      <span className="flex items-center gap-2.5 justify-self-end text-ink/62" role="status">
        {status}
        {apiOnline !== false && (
          <span className="meter flex h-2.5 items-end gap-0.5" data-busy={busy} aria-hidden="true">
            <i style={{ height: "40%", animationDelay: "-.3s" }} />
            <i style={{ height: "100%", animationDelay: "-.7s" }} />
            <i style={{ height: "65%", animationDelay: "-.1s" }} />
          </span>
        )}
      </span>
    </nav>
  );
}
