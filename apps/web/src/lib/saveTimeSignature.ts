import type { Job, TimeSignature } from "@banana/shared";
import type { QueryClient } from "@tanstack/react-query";
import { requestTimeSignature } from "./api";

/** Saves the user's time signature, or null for the detected one, and updates the job list at once. Rejects with an Error whose message is for the page. */
export async function saveTimeSignature(queryClient: QueryClient, id: string, value: TimeSignature | null): Promise<void> {
  const update = async (change: (job: Job) => Job) => {
    // A poll already under way may still have the other value.
    await queryClient.cancelQueries({ queryKey: ["jobs"] });
    queryClient.setQueryData<Job[]>(["jobs"], (old) => old?.map((j) => (j.id === id ? change(j) : j)));
  };
  const before = queryClient.getQueryData<Job[]>(["jobs"])?.find((j) => j.id === id)?.timeSignature ?? null;
  try {
    const saved = await requestTimeSignature(id, value);
    await update(() => saved);
  } catch (err) {
    // The API lists the new value while it tries to write it, so a poll may have brought it here.
    await update((job) => ({ ...job, timeSignature: before }));
    throw err;
  }
}
