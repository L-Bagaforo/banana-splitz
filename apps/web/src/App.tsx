import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect } from "react";
import { Redirect, useLocation, useSearch } from "wouter";
import { Fade } from "@/components/Fade";
import { Hero } from "@/components/Hero";
import { Library } from "@/components/Library";
import { Nav } from "@/components/Nav";
import { Split } from "@/components/Split";
import { fetchHealth, fetchJobs } from "@/lib/api";
import { deleteSong } from "@/lib/deleteSong";
import { isActive } from "@/lib/split";
import { useUnseen } from "@/lib/useUnseen";
import { useUpload } from "@/lib/useUpload";

const GLOW =
  "radial-gradient(ellipse 34% 30% at 86% 18%, rgba(233,182,107,.16), transparent 70%), radial-gradient(ellipse 60% 50% at 80% 32%, rgba(233,182,107,.04), transparent 70%)";

export function App() {
  const [location] = useLocation();
  const search = useSearch();
  const path = location.replace(/(.)\/+$/, "$1");

  const queryClient = useQueryClient();
  const jobs = useQuery({
    queryKey: ["jobs"],
    queryFn: fetchJobs,
    // Every 1.5 s while something is queued or running; a slow heartbeat otherwise.
    refetchInterval: (q) => (q.state.data?.some(isActive) ? 1500 : 5000),
  });
  const health = useQuery({ queryKey: ["health"], queryFn: fetchHealth, refetchInterval: 5000, retry: false });
  // Held here, above the pages, so an upload carries on when the page changes.
  const upload = useUpload();
  const { unseen, markSeen } = useUnseen(jobs.data);
  useBlockStrayDrops();

  const { forget } = upload;
  const remove = useCallback(
    async (id: string) => {
      await deleteSong(queryClient, id);
      forget(id);
      markSeen([id]);
    },
    [queryClient, forget, markSeen],
  );

  const list = jobs.data;
  const jobsFailed = jobs.isError && !list;
  const running = list?.some((j) => j.status === "running") ?? false;
  const apiOnline = health.isError ? false : health.data;
  const toTop = useCallback(() => window.scrollTo(0, 0), []);

  return (
    // A page marked `data-full-height` gets what the nav leaves of the window, and scrolls by itself.
    <div className="relative isolate min-h-screen has-data-full-height:flex has-data-full-height:h-dvh has-data-full-height:min-h-0 has-data-full-height:flex-col">
      {/* A faint lamp-like amber glow in the top-right corner, behind the nav and page. */}
      <div aria-hidden="true" className="absolute inset-x-0 top-0 -z-10 h-[min(900px,100vh)]" style={{ background: GLOW }} />
      <header className="px-[clamp(22px,4vw,56px)] pt-9">
        <Nav path={path} apiOnline={apiOnline} busy={running} />
      </header>
      <main className="has-data-full-height:min-h-0 has-data-full-height:flex-1 has-data-full-height:pt-6">
        <Fade id={path} onSwap={toTop}>
          {page()}
        </Fade>
      </main>
    </div>
  );

  function page() {
    switch (path) {
      case "/":
        return <Hero />;
      case "/split":
        return (
          <Split
            search={search}
            jobs={list}
            jobsFailed={jobsFailed}
            upload={upload.state}
            unseen={unseen}
            onPick={(files) => void upload.start(files)}
            onDismiss={upload.dismiss}
            onSeen={markSeen}
          />
        );
      case "/library":
        return <Library jobs={list} failed={jobsFailed} openFirst={new URLSearchParams(search).get("job")} onSeen={markSeen} onDelete={remove} />;
      default:
        return <Redirect to="/" replace />;
    }
  }
}

/** A file dropped outside the drop zone does nothing; without this the browser would open it. */
function useBlockStrayDrops() {
  useEffect(() => {
    const block = (e: globalThis.DragEvent) => {
      // The drop zone has already handled its own events.
      if (e.defaultPrevented || !e.dataTransfer?.types.includes("Files")) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "none";
    };
    window.addEventListener("dragover", block);
    window.addEventListener("drop", block);
    return () => {
      window.removeEventListener("dragover", block);
      window.removeEventListener("drop", block);
    };
  }, []);
}
