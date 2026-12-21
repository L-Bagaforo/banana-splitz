import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { uploadSong } from "./api";
import { precheckFile } from "./format";

export type UploadState =
  | { kind: "idle" }
  | { kind: "uploading"; name: string; loaded: number; total: number }
  /** Bytes are sent; the API is probing and converting the file before it answers. */
  | { kind: "checking"; name: string }
  | { kind: "error"; message: string };

export function useUpload() {
  const queryClient = useQueryClient();
  const [state, setState] = useState<UploadState>({ kind: "idle" });

  const start = useCallback(
    async (files: FileList | File[] | null) => {
      const list = files ? Array.from(files) : [];
      if (list.length === 0) return;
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
      setState({ kind: "uploading", name: file.name, loaded: 0, total: file.size });
      try {
        await uploadSong(file, ({ loaded, total }) =>
          setState(loaded >= total ? { kind: "checking", name: file.name } : { kind: "uploading", name: file.name, loaded, total }),
        );
        setState({ kind: "idle" });
      } catch (err) {
        setState({ kind: "error", message: err instanceof Error ? err.message : String(err) });
      } finally {
        await queryClient.invalidateQueries({ queryKey: ["jobs"] });
      }
    },
    [queryClient],
  );

  return { state, start };
}
