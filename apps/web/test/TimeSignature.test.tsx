// @vitest-environment jsdom
import type { Job, TimeSignature as Name } from "@banana/shared";
import { onlineManager, useQuery } from "@tanstack/react-query";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TimeSignature } from "../src/components/TimeSignature";
import { renderWithClient } from "./client";
import { setUpDom } from "./dom";
import { job } from "./jobs";

setUpDom();

const SONG = job("a");
/** The bodies the fake API got, and how it answers. */
let sent: string[];
let answer: (body: string) => Response | Promise<Response>;
const save = (body: string) => Response.json({ ...SONG, ...JSON.parse(body) });

beforeEach(() => {
  sent = [];
  answer = save;
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    sent.push(String(init.body));
    return answer(String(init.body));
  });
});

/** Takes the song from the job list, as the page does. */
function FromList({ first, detected }: { first: Job; detected: Name | null | undefined }) {
  const { data } = useQuery<Job[]>({ queryKey: ["jobs"], queryFn: () => [first], initialData: [first], enabled: false });
  return <TimeSignature job={data[0]!} detected={detected} />;
}

function show(timeSignature: Name | null, detected: Name | null | undefined) {
  const { client } = renderWithClient(<FromList first={{ ...SONG, timeSignature }} detected={detected} />);
  return { listed: () => client.getQueryData<Job[]>(["jobs"])![0]!.timeSignature };
}

const select = () => screen.getByRole<HTMLSelectElement>("combobox", { name: "Time signature" });
/** What is read in the play bar; the select itself is transparent. */
const label = () => select().parentElement!.querySelector("[aria-hidden]")!;
const shown = () => label().textContent;
const options = () => [...select().options].map((o) => o.text);
const pick = (text: string) => {
  const option = [...select().options].find((o) => o.text === text)!;
  return act(async () => void fireEvent.change(select(), { target: { value: option.value } }));
};

describe("TimeSignature", () => {
  it("shows the detected one and marks it in the list", () => {
    show(null, "4/4");
    expect(shown()).toBe("4/4");
    expect(options()).toEqual(["2/4", "3/4", "4/4 (detected)", "5/4", "6/8", "7/8", "12/8"]);
    expect(label().className).not.toContain("text-amber");
  });

  it("shows a correction in amber instead", () => {
    show("6/8", "4/4");
    expect(shown()).toBe("6/8");
    expect(select().selectedOptions[0]!.text).toBe("6/8");
    expect(label().className).toContain("text-amber");
  });

  it("isn't amber when the correction equals the detected one", () => {
    show("4/4", "4/4");
    expect(shown()).toBe("4/4");
    expect(label().className).not.toContain("text-amber");
  });

  it("saves a pick, and removes it when the detected one is picked", async () => {
    const { listed } = show(null, "4/4");
    await pick("3/4");
    await waitFor(() => expect(listed()).toBe("3/4"));
    expect(shown()).toBe("3/4");
    await pick("4/4 (detected)");
    await waitFor(() => expect(listed()).toBeNull());
    expect(shown()).toBe("4/4");
    expect(sent).toEqual(['{"timeSignature":"3/4"}', '{"timeSignature":null}']);
  });

  it("can be set and unset without a detected one", async () => {
    const { listed } = show(null, null);
    expect(shown()).toBe("–/–");
    await pick("3/4");
    await waitFor(() => expect(listed()).toBe("3/4"));
    expect(label().className).toContain("text-amber");
    await pick("–/–");
    await waitFor(() => expect(listed()).toBeNull());
    expect(shown()).toBe("–/–");
    expect(sent).toEqual(['{"timeSignature":"3/4"}', '{"timeSignature":null}']);
  });

  it("is disabled until the beats are loaded", () => {
    show(null, undefined);
    expect(select().disabled).toBe(true);
    expect(shown()).toBe("");
  });

  it("shows a correction even before the beats are loaded", () => {
    show("6/8", undefined);
    expect(select().disabled).toBe(true);
    expect(shown()).toBe("6/8");
  });

  it("goes back and says so when saving fails, until a pick works", async () => {
    let refuse = (_: Response) => {};
    answer = () => new Promise((r) => (refuse = r));
    show("3/4", "4/4");
    await pick("6/8");
    await waitFor(() => expect(shown()).toBe("6/8"));
    await act(async () => refuse(Response.json({ error: "Couldn't save the time signature. Try again." }, { status: 500 })));
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't save the time signature. Try again.");
    expect(shown()).toBe("3/4");
    answer = save;
    await pick("6/8");
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(shown()).toBe("6/8");
  });

  it("keeps the last of two quick picks", async () => {
    const answers: (() => void)[] = [];
    answer = (body) => new Promise((r) => answers.push(() => r(save(body))));
    const { listed } = show(null, "4/4");
    await pick("3/4");
    await pick("6/8");
    await waitFor(() => expect(shown()).toBe("6/8"));
    expect(sent).toHaveLength(1);
    await act(async () => answers[0]!());
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(shown()).toBe("6/8");
    await act(async () => answers[1]!());
    await waitFor(() => expect(listed()).toBe("6/8"));
    expect(shown()).toBe("6/8");
  });

  it("saves while the PC is offline, since the API is on it", async () => {
    onlineManager.setOnline(false);
    try {
      const { listed } = show(null, "4/4");
      await pick("6/8");
      await waitFor(() => expect(listed()).toBe("6/8"));
    } finally {
      onlineManager.setOnline(true);
    }
  });
});
