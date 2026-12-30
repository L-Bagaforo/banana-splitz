import { ALLOWED_EXTENSIONS, MAX_DURATION_SEC, MAX_UPLOAD_BYTES } from "@banana/shared";
import { useRef, useState, type DragEvent } from "react";
import { Arrow, Button } from "@/components/ui/button";
import { pad2 } from "@/lib/format";
import { HeroWave } from "./HeroWave";

type Props = { nextSplit: number; onPick: (files: FileList | null) => void };

const ACCEPT = ALLOWED_EXTENSIONS.map((e) => `.${e}`).join(",");
const LIMITS = `${ALLOWED_EXTENSIONS.join(" · ")} — ${MAX_UPLOAD_BYTES / 1024 / 1024}\u00a0MB, ${MAX_DURATION_SEC / 60}\u00a0min`;

const hasFiles = (e: DragEvent) => e.dataTransfer.types.includes("Files");

export function DropZone({ nextSplit, onPick }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  // Moving over a child fires enter and leave too, so count them.
  const depth = useRef(0);

  return (
    <div
      className={`flex min-h-95 flex-col justify-between gap-10 border p-[clamp(22px,3vw,40px)] transition-colors duration-250 ${dragging ? "border-ink bg-ink/3" : "border-ink/40"}`}
      onDragEnter={(e) => {
        if (!hasFiles(e)) return;
        depth.current += 1;
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!hasFiles(e)) return;
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) setDragging(false);
      }}
      onDragOver={(e) => {
        if (hasFiles(e)) e.preventDefault();
      }}
      onDrop={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        depth.current = 0;
        setDragging(false);
        onPick(e.dataTransfer.files);
      }}
    >
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        className="hidden"
        onChange={(e) => {
          onPick(e.currentTarget.files);
          e.currentTarget.value = "";
        }}
      />
      <h1 className="font-serif text-[clamp(36px,4vw,54px)] leading-none">
        {dragging ? (
          <>
            Let go <em className="text-ink/62">to split it.</em>
          </>
        ) : (
          <>
            Split <em>{pad2(nextSplit)}</em>
          </>
        )}
      </h1>
      <div className="h-24">
        <HeroWave raised={dragging} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-7 gap-y-5">
        <span className="label leading-relaxed text-ink/62">{dragging ? "One song at a time" : LIMITS}</span>
        <Button variant="outline" size="lg" onClick={() => input.current?.click()}>
          Drop a song <Arrow />
        </Button>
      </div>
    </div>
  );
}
