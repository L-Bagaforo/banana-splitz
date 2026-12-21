export function Hairline({ value, label }: { value: number; label: string }) {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return (
    <span role="progressbar" aria-label={label} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="relative block h-px bg-ink/18">
      <span className="absolute top-[-1px] left-0 h-[3px] bg-ink transition-[width] duration-300" style={{ width: `${pct}%` }} />
    </span>
  );
}
