import { useQuery } from "@tanstack/react-query";
import { useRef, useState, type DragEvent } from "react";
import { Hero } from "@/components/Hero";
import { Library } from "@/components/Library";
import { Nav } from "@/components/Nav";
import { fetchHealth, fetchJobs } from "@/lib/api";
import { useUpload } from "@/lib/useUpload";

const GLOW =
  "radial-gradient(ellipse 34% 30% at 86% 18%, rgba(233,182,107,.16), transparent 70%), radial-gradient(ellipse 60% 50% at 80% 32%, rgba(233,182,107,.04), transparent 70%)";

export function App() {
  const jobs = useQuery({
    queryKey: ["jobs"],
    queryFn: fetchJobs,
    // Every 1.5 s while something is queued or running; a slow heartbeat otherwise.
    refetchInterval: (q) => (q.state.data?.some((j) => j.status === "queued" || j.status === "running") ? 1500 : 5000),
  });
  const health = useQuery({ queryKey: ["health"], queryFn: fetchHealth, refetchInterval: 5000, retry: false });
  const upload = useUpload();

  // The whole page is the drop zone; the hero shows the "let go" state.
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);
  const hasFiles = (e: DragEvent) => e.dataTransfer.types.includes("Files");
  const busy = upload.state.kind === "uploading" || upload.state.kind === "checking";

  const list = jobs.data;
  const running = list?.some((j) => j.status === "running") ?? false;
  const apiOnline = health.isError ? false : health.data;

  return (
    <div
      className="min-h-screen"
      onDragEnter={(e) => {
        if (!hasFiles(e) || busy) return;
        depth.current += 1;
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!hasFiles(e) || busy) return;
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) setDragging(false);
      }}
      onDragOver={(e) => {
        if (hasFiles(e)) e.preventDefault();
      }}
      onDrop={(e) => {
        e.preventDefault();
        depth.current = 0;
        setDragging(false);
        if (!busy) void upload.start(e.dataTransfer.files);
      }}
    >
      {/* A faint lamp-like amber glow in the top-right corner, behind the nav and hero. */}
      <div style={{ background: GLOW }}>
        <header className="px-[clamp(22px,4vw,56px)] pt-9">
          <Nav apiOnline={apiOnline} busy={running} />
        </header>
        <Hero upload={upload.state} dragging={dragging} nextSplit={(list?.length ?? 0) + 1} onPick={(f) => void upload.start(f)} />
      </div>
      <main>
        <Library jobs={list} error={jobs.isError && !list ? jobs.error : null} />
      </main>
    </div>
  );
}
