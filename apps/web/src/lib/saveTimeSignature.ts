import type { Job, TimeSignature } from "@banana/shared";
import type { QueryClient } from "@tanstack/react-query";
import { requestTimeSignature } from "./api";

/** Saves the user's time signature, or null for the detected one, and updates the job list at once. Rejects with an Error whose message is for the page. */
export async function saveTimeSignature(queryClient: QueryClient, id: string, value: TimeSignature | null): Promise<void> {
  const saved = await requestTimeSignature(id, value);
  // A poll already under way may still have the old one.
  await queryClient.cancelQueries({ queryKey: ["jobs"] });
  queryClient.setQueryData<Job[]>(["jobs"], (old) => old?.map((j) => (j.id === id ? saved : j)));
}
