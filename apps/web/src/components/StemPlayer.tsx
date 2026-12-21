import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { formatTime } from "@/lib/format";

// Only one preview plays at a time: starting one pauses the last.
let current: HTMLAudioElement | null = null;

type Props = { src: string; label: string };

export function StemPlayer({ src, label }: Props) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);

  useEffect(() => {
    const a = audio.current;
    return () => {
      if (a && current === a) current = null;
    };
  }, []);

  const toggle = () => {
    const a = audio.current;
    if (!a) return;
    if (a.paused) {
      if (current && current !== a) current.pause();
      current = a;
      void a.play();
    } else {
      a.pause();
    }
  };

  const played = duration > 0 ? (time / duration) * 100 : 0;

  return (
    <div className="flex min-w-0 items-center gap-5">
      <audio
        ref={audio}
        src={src}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
        onDurationChange={(e) => setDuration(e.currentTarget.duration)}
      />
      <Button variant="round" size="icon" className="size-10 shrink-0" onClick={toggle} aria-label={`${playing ? "Pause" : "Play"} ${label}`}>
        <svg viewBox="0 0 12 12" aria-hidden="true" className="size-3 fill-current">
          {playing ? <path d="M2 1h3v10H2zM7 1h3v10H7z" /> : <path d="M2 1l9 5-9 5z" />}
        </svg>
      </Button>
      <input
        type="range"
        className="seek min-w-0 flex-1"
        min={0}
        max={duration || 0}
        step={0.1}
        value={time}
        disabled={!duration}
        aria-label={`Seek in ${label}`}
        aria-valuetext={`${formatTime(time)} of ${formatTime(duration)}`}
        style={{ ["--played" as string]: `${played}%` }}
        onChange={(e) => {
          const a = audio.current;
          if (!a) return;
          a.currentTime = Number(e.currentTarget.value);
          setTime(a.currentTime);
        }}
      />
      <span className="w-24 shrink-0 text-right font-serif text-base tabular-nums">
        {formatTime(time)} <span className="text-ink/55">/ {formatTime(duration)}</span>
      </span>
    </div>
  );
}
