// @vitest-environment jsdom
import type { Job } from "@banana/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App";
import { setUpDom } from "./dom";
import { FakeMixer } from "./fakeMixer";
import { job } from "./jobs";

vi.mock("@/lib/mixer", async () => ({ Mixer: (await import("./fakeMixer")).FakeMixer }));
setUpDom();

const [A, B, C] = [job("a"), job("b"), job("c")];

/** What the fake API has and does. */
let listed: Job[];
let down: boolean;
let deleted: string[];
let answerDelete: (id: string) => Response | Promise<Response>;

beforeEach(() => {
  FakeMixer.made = [];
  listed = [];
  down = false;
  deleted = [];
  answerDelete = (id) => {
    listed = listed.filter((j) => j.id !== id);
    return new Response(null, { status: 204 });
  };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (down) throw new TypeError("Failed to fetch");
    if (url === "/jobs") return Response.json(listed);
    if (url === "/health") return Response.json({ ok: true });
    if (init?.method === "DELETE") {
      const id = url.replace("/jobs/", "");
      deleted.push(id);
      return answerDelete(id);
    }
    throw new Error(`Unexpected request: ${url}`);
  });
});

/** The whole app on the Library page, as the browser opens it. */
function visit(...jobs: Job[]) {
  listed = jobs;
  window.history.replaceState(null, "", "/library");
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  );
  /** The next look at the API, without the wait. */
  const poll = () => act(() => client.refetchQueries());
  return { poll };
}

const title = (j: Job) => j.originalName.replace(".mp3", "");
const row = async (j: Job) => (await screen.findAllByText(title(j)))[0]!.closest("li")!;
const openButton = async (j: Job) => within(await row(j)).getByRole("button", { name: /^(Open|Close)/ });
const deleteButton = (j: Job) => screen.getByRole("button", { name: `Delete ${title(j)}` });
/** Titles of the songs whose stems are on the page. */
const openSongs = () => screen.queryAllByRole("region", { name: /^Stems of/ }).map((el) => el.getAttribute("aria-label")!.replace("Stems of ", ""));
const confirm = () => act(async () => void fireEvent.click(screen.getByRole("button", { name: "Confirm" })));
async function remove(j: Job) {
  await row(j);
  fireEvent.click(deleteButton(j));
  await confirm();
}

describe("Library page", () => {
  it("says it is loading until the API answers", async () => {
    visit(A);
    expect(screen.getByText("Loading…")).toBeTruthy();
    await row(A);
    expect(screen.queryByText("Loading…")).toBeNull();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Library — one song");
  });

  it("links to Split when there are no songs", async () => {
    visit();
    await screen.findByText(/Nothing here yet/);
    expect(screen.getByRole("link", { name: "Drop a song." }).getAttribute("href")).toBe("/split");
  });

  it("says when the API is down, and shows the songs once it is back", async () => {
    down = true;
    const { poll } = visit(A);
    expect((await screen.findByRole("alert")).textContent).toContain("Can’t reach the API.");
    expect(screen.getByText("API offline")).toBeTruthy();
    down = false;
    await poll();
    await row(A);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText("API offline")).toBeNull();
  });

  it("keeps the list, and the open song, when the API goes down later", async () => {
    const { poll } = visit(A);
    await row(A);
    down = true;
    await poll();
    expect(await screen.findByText("API offline")).toBeTruthy();
    expect(openSongs()).toEqual(["Song A"]);
    expect(FakeMixer.made).toHaveLength(1);
  });
});

describe("Library rows", () => {
  it("show how far each song is, with Delete only on finished and failed ones", async () => {
    visit(
      job("a", { status: "queued" }),
      job("b", { status: "running", stage: "separating", progress: 0.42 }),
      job("c", { status: "failed", error: "The GPU ran out of memory." }),
      job("d"),
    );
    expect((await row(A)).textContent).toContain("Queued · next in line");

    const running = within(await row(B));
    expect(running.getByText("Separating · 42%")).toBeTruthy();
    expect(running.getByRole("progressbar", { name: "Progress of Song B" }).getAttribute("aria-valuenow")).toBe("42");

    const failed = await row(C);
    expect(failed.textContent).toContain("Failed");
    expect(failed.textContent).toContain("The GPU ran out of memory.");

    expect((await row(job("d"))).textContent).toContain("1:40 · six stems");
    const names = screen.getAllByRole("button", { name: /^(Open|Close|Delete)/ }).map((el) => el.getAttribute("aria-label") ?? el.textContent);
    expect(names).toEqual(["Delete Song C", "Close ↑", "Delete Song D"]);
  });
});

describe("Opening songs", () => {
  it("starts with the newest finished song", async () => {
    visit(job("a", { status: "running" }), B, C);
    await row(B);
    expect(openSongs()).toEqual(["Song B"]);
  });

  it("keeps one song open at a time, and frees the one before", async () => {
    visit(A, B);
    fireEvent.click(await openButton(B));
    expect(openSongs()).toEqual(["Song B"]);
    expect(FakeMixer.made).toHaveLength(2);
    expect(FakeMixer.made[0]!.dispose).toHaveBeenCalled();
    expect(FakeMixer.made[1]!.dispose).not.toHaveBeenCalled();
    expect((await openButton(A)).getAttribute("aria-expanded")).toBe("false");
    expect((await openButton(B)).getAttribute("aria-expanded")).toBe("true");
  });

  it("closes the open song, and a new one doesn't open by itself", async () => {
    const { poll } = visit(B);
    fireEvent.click(await openButton(B));
    expect(openSongs()).toEqual([]);
    listed = [A, B];
    await poll();
    await row(A);
    expect(openSongs()).toEqual([]);
  });

  it("stays on the open song when a newer one finishes", async () => {
    const { poll } = visit(job("a", { status: "running" }), B);
    await row(B);
    listed = [A, B];
    await poll();
    await openButton(A);
    expect(openSongs()).toEqual(["Song B"]);
    expect(FakeMixer.made).toHaveLength(1);
  });
});

describe("Deleting songs", () => {
  it("asks first, and Cancel deletes nothing", async () => {
    visit(A, B);
    await row(B);
    fireEvent.click(deleteButton(B));
    const box = screen.getByRole("dialog", { name: "Delete “Song B”?" });
    expect(box.textContent).toContain("The song and its six stems will be removed from this PC.");
    fireEvent.click(within(box).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(deleted).toEqual([]);
    expect(openSongs()).toEqual(["Song A"]);
  });

  it("removes a song, keeps the open one, and moves the focus to the next song", async () => {
    visit(A, B, C);
    await remove(B);
    expect(deleted).toEqual([B.id]);
    expect(screen.queryByText("Song B")).toBeNull();
    expect(openSongs()).toEqual(["Song A"]);
    expect(FakeMixer.made).toHaveLength(1);
    expect(document.activeElement).toBe(await openButton(C));
  });

  it("moves the focus up when there is no song below", async () => {
    visit(A, B, C);
    await remove(C);
    expect(document.activeElement).toBe(await openButton(B));
  });

  it("skips songs without a button when it moves the focus", async () => {
    visit(A, job("b", { status: "queued" }), C, job("d"));
    await remove(A);
    expect(document.activeElement).toBe(await openButton(C));
  });

  it("stops the open song before the API deletes it, and opens no other", async () => {
    visit(A, B);
    let stoppedFirst = false;
    const really = answerDelete;
    answerDelete = (id) => {
      stoppedFirst = FakeMixer.made[0]!.dispose.mock.calls.length > 0;
      return really(id);
    };
    await remove(A);
    expect(stoppedFirst).toBe(true);
    expect(openSongs()).toEqual([]);
  });

  it("shows the empty page after the last song, with the focus on the heading", async () => {
    visit(A);
    await remove(A);
    expect(screen.getByText(/Nothing here yet/)).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("deletes a failed song", async () => {
    visit(A, job("b", { status: "failed", error: "Broken." }));
    await row(B);
    fireEvent.click(deleteButton(B));
    expect(screen.getByRole("dialog").textContent).toContain("The song will be removed from this PC.");
    await confirm();
    await waitFor(() => expect(screen.queryByText("Song B")).toBeNull());
  });

  it("keeps the song and shows the API's message when it fails, then can be tried again", async () => {
    visit(A);
    const really = answerDelete;
    answerDelete = () => Response.json({ error: "Some files are in use." }, { status: 500 });
    await remove(A);
    expect(within(screen.getByRole("dialog")).getByRole("alert").textContent).toBe("Some files are in use.");
    expect(await row(A)).toBeTruthy();
    answerDelete = really;
    await confirm();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText("Song A")).toBeNull();
    expect(deleted).toEqual([A.id, A.id]);
  });
});
