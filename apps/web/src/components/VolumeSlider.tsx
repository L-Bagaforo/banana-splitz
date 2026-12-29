import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

type Props = { label: string; volume: number; disabled?: boolean; className?: string; onChange: (volume: number) => void };

/** A volume from 0 to 1, as a hairline that is brighter up to a small upright handle. */
export function VolumeSlider({ label, volume, disabled = false, className, onChange }: Props) {
  const percent = Math.round(volume * 100);
  return (
    <input
      type="range"
      min={0}
      max={100}
      value={percent}
      disabled={disabled}
      aria-label={label}
      aria-valuetext={`${percent}%`}
      title={`${label}: ${percent}%`}
      className={cn("volume", className)}
      style={{ "--volume": `${percent}%` } as CSSProperties}
      onChange={(e) => onChange(Number(e.target.value) / 100)}
    />
  );
}
