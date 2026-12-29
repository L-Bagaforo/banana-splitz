// @vitest-environment jsdom
import type { Job } from "@banana/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App";
import { setUpDom, setWide } from "./dom";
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
  localStorage.clear();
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
const visit = (...jobs: Job[]) => visitAt("/library", ...jobs);
function visitAt(address: string, ...jobs: Job[]) {
  listed = jobs;
  window.history.replaceState(null, "", address);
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
const row = (j: Job) =>
  waitFor(() => {
    const found = document.querySelector<HTMLElement>(`[data-song="${j.id}"]`);
    if (!found) throw new Error(`${title(j)} is not in the list`);
    return found;
  });
const openButton = async (j: Job) => within(await row(j)).getByRole("button", { name: title(j) });
const deleteButton = (j: Job) => screen.getByRole("button", { name: `Delete ${title(j)}` });
/** Titles of the songs whose stems are on the page. */
const openSongs = () => screen.queryAllByRole("region", { name: /^Stems of/ }).map((el) => el.getAttribute("aria-label")!.replace("Stems of ", ""));
/** Titles of the songs marked as selected in the list. */
const selectedRows = () => [...document.querySelectorAll("[data-song] [aria-current=true]")].map((el) => el.textContent);
const CHOOSE = "Choose a song.";
const toggle = () => screen.getByRole("button", { name: /^(Show|Hide) songs$/ });
const sidebar = () => document.getElementById(toggle().getAttribute("aria-controls")!)!;
/** What the button says, after checking that the sidebar agrees with it. */
const songsAre = () => {
  const open = toggle().getAttribute("aria-expanded") === "true";
  expect(sidebar().hasAttribute("inert")).toBe(!open);
  expect(toggle().getAttribute("aria-label")).toBe(open ? "Hide songs" : "Show songs");
  return open ? "shown" : "hidden";
};
const workspace = () => document.querySelector<HTMLElement>("[data-workspace]")!;
const libraryHeading = () => screen.getByRole("heading", { name: /^Library —/ });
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
    expect(libraryHeading().textContent).toBe("Library — one song");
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
    const names = screen.getAllByRole("button", { name: /^(Song|Delete)/ }).map((el) => el.getAttribute("aria-label") ?? el.textContent);
    expect(names).toEqual(["Delete Song C", "Song D", "Delete Song D"]);
  });
});

describe("Workspace", () => {
  it("is beside the sidebar, with one h1 on the page whether that is shown or not", async () => {
    visit(A, B);
    expect(sidebar().contains(await row(A))).toBe(true);
    expect(sidebar().contains(screen.getByRole("region", { name: "Stems of Song A" }))).toBe(false);
    const h1 = screen.getAllByRole("heading", { level: 1 });
    expect(h1).toHaveLength(1);
    expect(sidebar().contains(h1[0]!)).toBe(false);
  });

  it("starts with the newest finished song", async () => {
    visit(job("a", { status: "running" }), B, C);
    await row(B);
    expect(openSongs()).toEqual(["Song B"]);
    expect(selectedRows()).toEqual(["Song B"]);
  });

  it("starts with the song in the address", async () => {
    visitAt(`/library?job=${B.id}`, A, B);
    await row(B);
    expect(openSongs()).toEqual(["Song B"]);
    expect(FakeMixer.made).toHaveLength(1);
  });

  it.each([
    ["doesn't exist", [A, B]],
    ["isn't finished", [A, B, job("c", { status: "failed" })]],
  ])("starts with the newest finished song when the one in the address %s", async (_, jobs) => {
    visitAt(`/library?job=${C.id}`, ...jobs);
    await row(A);
    expect(openSongs()).toEqual(["Song A"]);
  });

  it("is left out while no song is finished, then opens the first one that is", async () => {
    const { poll } = visit(job("a", { status: "running" }), job("b", { status: "failed" }));
    await row(A);
    expect(openSongs()).toEqual([]);
    expect(screen.queryByText(CHOOSE)).toBeNull();
    listed = [A, job("b", { status: "failed" })];
    await poll();
    await waitFor(() => expect(openSongs()).toEqual(["Song A"]));
  });

  it("switches to another song, and frees the one before", async () => {
    visit(A, B);
    fireEvent.click(await openButton(B));
    expect(openSongs()).toEqual(["Song B"]);
    expect(FakeMixer.made).toHaveLength(2);
    expect(FakeMixer.made[0]!.dispose).toHaveBeenCalledTimes(1);
    expect(FakeMixer.made[1]!.dispose).not.toHaveBeenCalled();
    expect(FakeMixer.made[1]!.playing).toBe(false);
  });

  it("goes to the top and moves the focus to the title when a song is opened", async () => {
    visit(A, B);
    const button = await openButton(B);
    workspace().scrollTop = 300;
    fireEvent.click(button);
    expect(workspace().scrollTop).toBe(0);
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: /^Song B/ }));
  });

  it("leaves the focus alone until a song is opened", async () => {
    visit(A, B);
    await row(A);
    expect(document.activeElement).toBe(document.body);
  });

  it("marks the selected song's title in the list", async () => {
    visit(A, B);
    fireEvent.click(await openButton(B));
    expect(selectedRows()).toEqual(["Song B"]);
    expect((await openButton(B)).title).toBe("Song B");
    expect(screen.queryByRole("button", { name: /^(Open|Close|Selected)/ })).toBeNull();
  });

  it("starts the next song with a closed BPM panel", async () => {
    visit(A, B);
    await row(A);
    FakeMixer.made[0]!.ready();
    fireEvent.click(screen.getByRole("button", { name: "Adjust the BPM" }));
    expect(screen.getByRole("button", { name: "Adjust the BPM" }).getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(await openButton(B));
    FakeMixer.made[1]!.ready();
    expect(screen.getByRole("button", { name: "Adjust the BPM" }).getAttribute("aria-expanded")).toBe("false");
  });

  it("keeps the song and its player when a newer one finishes", async () => {
    const { poll } = visit(job("a", { status: "running" }), B);
    await row(B);
    listed = [A, B];
    await poll();
    await openButton(A);
    expect(openSongs()).toEqual(["Song B"]);
    expect(selectedRows()).toEqual(["Song B"]);
    expect(FakeMixer.made).toHaveLength(1);
  });
});

describe("Song sidebar", () => {
  it("hides and shows the songs, without touching the one that plays", async () => {
    visit(A, B);
    await row(A);
    const mixer = FakeMixer.made[0]!;
    mixer.ready();
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    const stems = screen.getByRole("region", { name: "Stems of Song A" });
    expect(songsAre()).toBe("shown");
    fireEvent.click(toggle());
    expect(songsAre()).toBe("hidden");
    fireEvent.click(toggle());
    expect(songsAre()).toBe("shown");
    expect(screen.getByRole("region", { name: "Stems of Song A" })).toBe(stems);
    expect(FakeMixer.made).toEqual([mixer]);
    expect(mixer.dispose).not.toHaveBeenCalled();
    expect(mixer.playing).toBe(true);
  });

  it("is remembered in a wide window", async () => {
    visit(A);
    await row(A);
    fireEvent.click(toggle());
    cleanup();
    visit(A);
    await row(A);
    expect(songsAre()).toBe("hidden");
    fireEvent.click(toggle());
    cleanup();
    visit(A);
    await row(A);
    expect(songsAre()).toBe("shown");
  });

  it("stays open in a wide window after a pick and after Escape", async () => {
    visit(A, B);
    fireEvent.click(await openButton(B));
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(songsAre()).toBe("shown");
    expect(!!workspace().closest("[inert]")).toBe(false);
  });

  it("works when the browser keeps no storage", async () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
    });
    visit(A);
    await row(A);
    expect(songsAre()).toBe("shown");
    fireEvent.click(toggle());
    expect(songsAre()).toBe("hidden");
  });

  it("offers the songs next to “Choose a song” while they are hidden", async () => {
    visit(A, B);
    await remove(A);
    expect(screen.queryByRole("button", { name: "Open the library" })).toBeNull();
    fireEvent.click(toggle());
    fireEvent.click(screen.getByRole("button", { name: "Open the library" }));
    expect(songsAre()).toBe("shown");
    expect(document.activeElement).toBe(await openButton(B));
  });

  it("is shown while no song is finished, without changing what is remembered", async () => {
    localStorage.setItem("banana.songs", "hidden");
    const { poll } = visit(job("a", { status: "running" }));
    await row(A);
    expect(songsAre()).toBe("shown");
    listed = [A];
    await poll();
    await waitFor(() => expect(openSongs()).toEqual(["Song A"]));
    expect(localStorage.getItem("banana.songs")).toBe("hidden");
  });

  it("says that it is loading, or that the API is down, outside the hidden sidebar", async () => {
    setWide(false);
    down = true;
    visit(A);
    expect(sidebar().contains(screen.getByText("Loading…"))).toBe(false);
    expect(sidebar().contains(await screen.findByRole("alert"))).toBe(false);
    expect(songsAre()).toBe("hidden");
  });

  it("counts a failed song as seen only once its error is shown", async () => {
    // Split still shows the song's error if it hasn't been seen.
    localStorage.setItem("banana.songs", "hidden");
    const { poll } = visit(A, job("b", { status: "running" }));
    await row(B);
    listed = [A, job("b", { status: "failed", error: "Broken." })];
    await poll();
    await screen.findByText("Broken.");
    fireEvent.click(screen.getByRole("link", { name: "Split" }));
    expect(await screen.findByText("Broken.", { selector: "[role=alert], [role=alert] *" })).toBeTruthy();
  });

  describe("in a narrow window", () => {
    beforeEach(() => setWide(false));

    it("starts hidden, whatever was remembered, and isn't remembered", async () => {
      localStorage.setItem("banana.songs", "shown");
      visit(A);
      await row(A);
      expect(songsAre()).toBe("hidden");
      fireEvent.click(toggle());
      expect(songsAre()).toBe("shown");
      cleanup();
      visit(A);
      await row(A);
      expect(songsAre()).toBe("hidden");
      expect(localStorage.getItem("banana.songs")).toBe("shown");
    });

    it("covers the workspace, which can't be used meanwhile", async () => {
      visit(A);
      await row(A);
      expect(!!workspace().closest("[inert]")).toBe(false);
      fireEvent.click(toggle());
      expect(!!workspace().closest("[inert]")).toBe(true);
    });

    it("closes when a song is picked, with the focus on its title", async () => {
      visit(A, B);
      await row(A);
      fireEvent.click(toggle());
      fireEvent.click(await openButton(B));
      expect(songsAre()).toBe("hidden");
      expect(openSongs()).toEqual(["Song B"]);
      expect(document.activeElement).toBe(screen.getByRole("heading", { name: /^Song B/ }));
    });

    it("closes when the open song is picked again, and keeps it playing", async () => {
      visit(A, B);
      await row(A);
      fireEvent.click(toggle());
      fireEvent.click(await openButton(A));
      expect(songsAre()).toBe("hidden");
      expect(FakeMixer.made).toHaveLength(1);
      expect(document.activeElement).toBe(screen.getByRole("heading", { name: /^Song A/ }));
    });

    it.each([
      ["Escape", () => fireEvent.keyDown(document.activeElement!, { key: "Escape" })],
      ["a click beside it", () => fireEvent.click(document.querySelector("[data-backdrop]")!)],
    ])("closes with %s, with the focus back on the button", async (_, close) => {
      visit(A, B);
      await row(A);
      fireEvent.click(toggle());
      (await openButton(B)).focus();
      close();
      expect(songsAre()).toBe("hidden");
      expect(document.activeElement).toBe(toggle());
    });

    it("stays open when Escape closes the delete question", async () => {
      visit(A, B);
      await row(A);
      fireEvent.click(toggle());
      fireEvent.click(deleteButton(B));
      fireEvent.keyDown(document.activeElement!, { key: "Escape" });
      expect(songsAre()).toBe("shown");
    });

    it("stays open after a delete, with the focus on the next song", async () => {
      visit(A, B, C);
      await row(A);
      fireEvent.click(toggle());
      await remove(B);
      expect(songsAre()).toBe("shown");
      expect(document.activeElement).toBe(await openButton(C));
    });

    it("is shown while no song is finished", async () => {
      visit(job("a", { status: "queued" }));
      await row(A);
      expect(songsAre()).toBe("shown");
    });

    it("hides when the window gets narrow, and comes back when it gets wide", async () => {
      setWide(true);
      visit(A);
      const button = await openButton(A);
      expect(songsAre()).toBe("shown");
      button.focus();
      setWide(false);
      expect(songsAre()).toBe("hidden");
      expect(document.activeElement).toBe(toggle());
      setWide(true);
      expect(songsAre()).toBe("shown");
    });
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
    expect(selectedRows()).toEqual([]);
    expect(screen.getByText(CHOOSE)).toBeTruthy();
    expect(document.activeElement).toBe(await openButton(B));
  });

  it("opens no other song later either, until one is chosen", async () => {
    const { poll } = visit(B, C);
    await remove(B);
    listed = [A, C];
    await poll();
    await row(A);
    expect(openSongs()).toEqual([]);
    fireEvent.click(await openButton(C));
    expect(openSongs()).toEqual(["Song C"]);
    expect(screen.queryByText(CHOOSE)).toBeNull();
  });

  it("leaves out the workspace when the last finished song is deleted", async () => {
    visit(A, job("b", { status: "failed" }));
    await remove(A);
    await row(B);
    expect(screen.queryByText(CHOOSE)).toBeNull();
  });

  it("shows the empty page after the last song, with the focus on the heading", async () => {
    visit(A);
    await remove(A);
    expect(screen.getByText(/Nothing here yet/)).toBeTruthy();
    expect(document.activeElement).toBe(libraryHeading());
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
