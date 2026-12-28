import { useQueryClient } from "@tanstack/react-query";
import type { Job } from "@banana/shared";
import { useCallback, useRef, useState } from "react";
import { uploadSong } from "./api";
import { precheckFile } from "./format";

export type UploadState =
  | { kind: "idle" }
  | { kind: "uploading"; name: string; loaded: number; total: number }
  /** Bytes are sent; the API is probing and converting the file before it answers. */
  | { kind: "checking"; name: string }
  /** The job exists; /split hasn't moved on to it yet. */
  | { kind: "finished"; job: Job }
  | { kind: "error"; message: string };

export function useUpload() {
  const queryClient = useQueryClient();
  const [state, setState] = useState<UploadState>({ kind: "idle" });
  const busy = useRef(false);

  const start = useCallback(
    async (files: FileList | File[] | null) => {
      const list = files ? Array.from(files) : [];
      if (list.length === 0 || busy.current) return;
      if (list.length > 1) {
        setState({ kind: "error", message: "Drop one song at a time." });
        return;
      }
      const file = list[0]!;
      const problem = precheckFile(file);
      if (problem) {
        setState({ kind: "error", message: problem });
        return;
      }
      busy.current = true;
      setState({ kind: "uploading", name: file.name, loaded: 0, total: file.size });
      try {
        const job = await uploadSong(file, ({ loaded, total }) =>
          setState(loaded >= total ? { kind: "checking", name: file.name } : { kind: "uploading", name: file.name, loaded, total }),
        );
        // List the job right away; a poll already under way wouldn't include it.
        await queryClient.cancelQueries({ queryKey: ["jobs"] });
        queryClient.setQueryData<Job[]>(["jobs"], (old) => old && [job, ...old.filter((j) => j.id !== job.id)]);
        setState({ kind: "finished", job });
      } catch (err) {
        setState({ kind: "error", message: err instanceof Error ? err.message : String(err) });
      } finally {
        busy.current = false;
        await queryClient.invalidateQueries({ queryKey: ["jobs"] });
      }
    },
    [queryClient],
  );

  /** Forget a finished or failed upload. One in progress carries on. */
  const dismiss = useCallback(() => {
    if (!busy.current) setState({ kind: "idle" });
  }, []);

  /** Forget a finished upload whose song was deleted. */
  const forget = useCallback((id: string) => {
    setState((old) => (old.kind === "finished" && old.job.id === id ? { kind: "idle" } : old));
  }, []);

  return { state, start, dismiss, forget };
}
