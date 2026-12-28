import type { Job } from "@banana/shared";
import { QueryClient } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { saveTimeSignature } from "../src/lib/saveTimeSignature";
import { job } from "./jobs";

const [A, B] = [job("a"), job("b", { timeSignature: "3/4" })];
const SAVED: Job = { ...A, timeSignature: "6/8" };
const answer = (res: Response) => vi.stubGlobal("fetch", vi.fn(async () => res));

function clientWith(...jobs: Job[]) {
  const client = new QueryClient();
  client.setQueryData(["jobs"], jobs);
  return { client, listed: () => client.getQueryData<Job[]>(["jobs"]) };
}

afterEach(() => vi.unstubAllGlobals());

it("saves it and updates only that song in the list", async () => {
  answer(Response.json(SAVED));
  const { client, listed } = clientWith(B, A);
  await saveTimeSignature(client, A.id, "6/8");
  expect(fetch).toHaveBeenCalledWith(`/jobs/${A.id}`, expect.objectContaining({ method: "PATCH", body: '{"timeSignature":"6/8"}' }));
  expect(listed()).toEqual([B, SAVED]);
});

it("ignores a poll that was under way, which still has the old one", async () => {
  answer(Response.json(SAVED));
  const { client, listed } = clientWith(A);
  let finishPoll = (_: Job[]) => {};
  const poll = client.fetchQuery({ queryKey: ["jobs"], queryFn: () => new Promise<Job[]>((r) => (finishPoll = r)) }).catch(() => undefined);
  await saveTimeSignature(client, A.id, "6/8");
  finishPoll([A]);
  await poll;
  expect(listed()).toEqual([SAVED]);
});

it("passes on the API's message and keeps the old one", async () => {
  answer(Response.json({ error: "Couldn't save the time signature. Try again." }, { status: 500 }));
  const { client, listed } = clientWith(A);
  await expect(saveTimeSignature(client, A.id, "6/8")).rejects.toThrow("Couldn't save the time signature. Try again.");
  expect(listed()).toEqual([A]);
});

it("says so when the API can't be reached", async () => {
  const { client } = clientWith(A);
  vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
  await expect(saveTimeSignature(client, A.id, "6/8")).rejects.toThrow("Couldn't reach the API.");
});

it("puts the old one back when a poll brought the new one before saving failed", async () => {
  const { client, listed } = clientWith(B, A);
  // While the API tries to write the file, it already lists the new value.
  vi.stubGlobal("fetch", vi.fn(async () => {
    client.setQueryData(["jobs"], [B, SAVED]);
    return Response.json({ error: "Couldn't save the time signature. Try again." }, { status: 500 });
  }));
  await expect(saveTimeSignature(client, A.id, "6/8")).rejects.toThrow("Couldn't save the time signature. Try again.");
  expect(listed()).toEqual([B, A]);
});

it("ignores a poll with the new one that ends after saving failed", async () => {
  const { client, listed } = clientWith(A);
  answer(Response.json({ error: "Couldn't save the time signature. Try again." }, { status: 500 }));
  let finishPoll = (_: Job[]) => {};
  const poll = client.fetchQuery({ queryKey: ["jobs"], queryFn: () => new Promise<Job[]>((r) => (finishPoll = r)) }).catch(() => undefined);
  await expect(saveTimeSignature(client, A.id, "6/8")).rejects.toThrow();
  finishPoll([SAVED]);
  await poll;
  expect(listed()).toEqual([A]);
});
