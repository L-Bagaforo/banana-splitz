import type { Job } from "@banana/shared";
import { QueryClient } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { deleteSong } from "../src/lib/deleteSong";

const song = (id: string) => ({ id }) as Job;
const answer = (res: Response) => vi.stubGlobal("fetch", vi.fn(async () => res));

function clientWith(...ids: string[]) {
  const client = new QueryClient();
  client.setQueryData(["jobs"], ids.map(song));
  const listed = () => client.getQueryData<Job[]>(["jobs"])?.map((j) => j.id);
  return { client, listed };
}

afterEach(() => vi.unstubAllGlobals());

it("asks the API to delete the song, then takes it off the list", async () => {
  answer(new Response(null, { status: 204 }));
  const { client, listed } = clientWith("a", "b");
  await deleteSong(client, "a");
  expect(fetch).toHaveBeenCalledWith("/jobs/a", { method: "DELETE" });
  expect(listed()).toEqual(["b"]);
});

it("treats a song that is already gone as deleted", async () => {
  answer(Response.json({ error: "Job not found." }, { status: 404 }));
  const { client, listed } = clientWith("a", "b");
  await deleteSong(client, "a");
  expect(listed()).toEqual(["b"]);
});

it("ignores a poll that was under way, which still has the song", async () => {
  answer(new Response(null, { status: 204 }));
  const { client, listed } = clientWith("a", "b");
  let finishPoll = (_: Job[]) => {};
  const poll = client.fetchQuery({ queryKey: ["jobs"], queryFn: () => new Promise<Job[]>((r) => (finishPoll = r)) }).catch(() => undefined);
  await deleteSong(client, "a");
  finishPoll([song("a"), song("b")]);
  await poll;
  expect(listed()).toEqual(["b"]);
});

it("passes on the API's message and keeps the song listed", async () => {
  answer(Response.json({ error: "Some files are in use." }, { status: 500 }));
  const { client, listed } = clientWith("a");
  await expect(deleteSong(client, "a")).rejects.toThrow("Some files are in use.");
  expect(listed()).toEqual(["a"]);
});

it("says so when the API can't be reached, directly or through the dev proxy", async () => {
  const { client } = clientWith("a");
  answer(new Response("", { status: 500 }));
  await expect(deleteSong(client, "a")).rejects.toThrow("Couldn't reach the API.");
  vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
  await expect(deleteSong(client, "a")).rejects.toThrow("Couldn't reach the API.");
});
