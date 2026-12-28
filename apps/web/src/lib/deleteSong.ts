import type { Job } from "@banana/shared";
import type { QueryClient } from "@tanstack/react-query";
import { requestDelete } from "./api";

/** Deletes a song for good and takes it off the job list at once. Rejects with an Error whose message is for the page. */
export async function deleteSong(queryClient: QueryClient, id: string): Promise<void> {
  await requestDelete(id);
  // A poll already under way may still have the song.
  await queryClient.cancelQueries({ queryKey: ["jobs"] });
  queryClient.setQueryData<Job[]>(["jobs"], (old) => old?.filter((j) => j.id !== id));
}
