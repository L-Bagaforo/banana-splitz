# Time Signature Label Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show the open song's time signature in the play bar, and let the user correct it for good.

**Architecture:** The web app works out the detected value from the `beats.json` data it already fetches. A correction is a nullable `timeSignature` field on the job, set through `PATCH /jobs/:id`. The label is a native `<select>` under plain text, so keyboard and phone use come for free.

**Tech Stack:** zod, Hono, React, TanStack Query 5, Tailwind, Vitest. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-26-time-signature-design.md`

## Global Constraints

- Values, in this order: `2/4`, `3/4`, `4/4`, `5/4`, `6/8`, `7/8`, `12/8`. Nothing detected shows `–/–` (en dashes).
- A correction changes only the label. Don't touch `mixer.ts`, `beatGrid.ts` or the worker.
- `job.json` files without the field must still load.
- Error messages are plain sentences that say what to do; the page shows them as written.
- Relative imports in the API include `.ts`. Styles use the theme tokens and the `label` utility; amber marks a change, no red.
- Work on a new branch `time-signature`, made from `loop-section`. `.gitignore` has an unrelated change by the user: never stage it.
- End commit messages with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.
- **Full check** = these three at the same time, all passing: `pnpm --filter @banana/api test`, `pnpm --filter @banana/web test`, `pnpm typecheck`. Before this work: 36 API and 187 web tests.

## Review Focus

1. The API can't write `job.json`: the next poll must not bring the unsaved value back (Task 1).
2. A poll that started before the save finishes after it: the label must not flip back (Task 3).
3. Two picks in quick succession: the last one wins, on the page and on disk (Task 3).
4. A song without beats was corrected by mistake: picking `–/–` undoes it (Task 3).
5. The PC is offline: saving still works, since the API is on localhost. TanStack Query pauses mutations offline by default (Task 3).

---

### Task 1: Save a time signature with the job

**Files:**
- Modify: `packages/shared/src/index.ts`, `apps/api/src/jobs.ts`, `apps/api/src/app.ts`, `README.md`
- Modify (add `timeSignature: null` to the job literals): `apps/api/src/jobs.ts` (`createFromUpload`), `apps/api/test/helpers.ts`, `apps/web/test/jobs.ts`, `apps/web/test/format.test.ts`, `apps/web/test/split.test.ts`
- Test: `apps/api/test/api.test.ts`, `apps/api/test/jobStore.test.ts`

**Interfaces:**
- Produces, in `@banana/shared`:
  - `TIME_SIGNATURES` (the seven values, `as const`), `TimeSignatureSchema`, `type TimeSignature`
  - `JobSchema.timeSignature`: `TimeSignatureSchema.nullable().default(null)`, commented as the user's correction, null = use the detected one
  - `JobPatchSchema = z.object({ timeSignature: TimeSignatureSchema.nullable() })`; the key is required
- Produces, in the API: `JobService.setTimeSignature(id: string, value: TimeSignature | null): Promise<Job>` and `PATCH /jobs/:id`, which answers 200 with the job.

- [ ] **Step 1: Create the branch and commit the docs**

```bash
git switch -c time-signature
git add docs/superpowers LOGS.md
git commit   # "Plan the time signature label"
```

- [ ] **Step 2: Write the failing tests**

In `jobStore.test.ts`, `"loads a job saved before time signatures existed"`: write a `job.json` from `jobFixture()` with the `timeSignature` key deleted, open the store, expect `get(id)?.timeSignature` to be `null`.

In `api.test.ts`, `describe("PATCH /jobs/:id")`:

```ts
const patch = (ctx: TestContext, id: string, body: unknown) =>
  ctx.app.request(`/jobs/${id}`, { method: "PATCH", body: typeof body === "string" ? body : JSON.stringify(body) });

it("saves a time signature, also across a restart, and removes it again", async () => {
  const ctx = await makeContext();
  const job = jobFixture({ status: "done" });
  await ctx.store.create(job);
  const res = await patch(ctx, job.id, { timeSignature: "6/8" });
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ id: job.id, timeSignature: "6/8" });
  const restarted = await makeContext({ dataDir: ctx.dataDir });
  expect(restarted.jobs.get(job.id)?.timeSignature).toBe("6/8");
  expect(await (await patch(restarted, job.id, { timeSignature: null })).json()).toMatchObject({ timeSignature: null });
});

it.each([{ timeSignature: "4/6" }, { timeSignature: 4 }, {}, "not json"])("refuses %j", async (body) => {
  const ctx = await makeContext();
  const job = jobFixture({ status: "done", timeSignature: "3/4" });
  await ctx.store.create(job);
  const res = await patch(ctx, job.id, body);
  expect(res.status).toBe(400);
  expect(await res.json()).toEqual({ error: "Unknown time signature. Pick one of 2/4, 3/4, 4/4, 5/4, 6/8, 7/8, 12/8." });
  expect(ctx.jobs.get(job.id)).toEqual(job);
});

it.each(["queued", "running", "failed"] as const)("refuses a %s song", async (status) => {
  const ctx = await makeContext();
  const job = jobFixture({ status });
  await ctx.store.create(job);
  const res = await patch(ctx, job.id, { timeSignature: "3/4" });
  expect(res.status).toBe(409);
  expect(await res.json()).toEqual({ error: "Only a finished song can have a time signature." });
});

it("answers 404 for unknown and invalid ids", async () => {
  const ctx = await makeContext();
  for (const id of [crypto.randomUUID(), "not-a-uuid"]) {
    const res = await patch(ctx, id, { timeSignature: "3/4" });
    expect(res.status, id).toBe(404);
    expect(await res.json()).toEqual({ error: "Job not found." });
  }
});

it("keeps the old value when job.json can't be written", async () => {
  const ctx = await makeContext();
  const job = jobFixture({ status: "done", timeSignature: "3/4" });
  await ctx.store.create(job);
  await fs.mkdir(`${ctx.paths.jobJson(job.id)}.tmp`); // Takes the place of the store's temp file.
  const res = await patch(ctx, job.id, { timeSignature: "6/8" });
  expect(res.status).toBe(500);
  expect(await res.json()).toEqual({ error: "Couldn't save the time signature. Try again." });
  expect(ctx.jobs.get(job.id)?.timeSignature).toBe("3/4");
});
```

- [ ] **Step 3: Run them to see them fail**

Run: `pnpm --filter @banana/api exec vitest run test/api.test.ts test/jobStore.test.ts -t "PATCH|time signatures existed"`
Expected: FAIL; the PATCH tests get 404 "Not found."

- [ ] **Step 4: Implement**

- Add the shared schemas and the job field, and the field in the job literals listed above.
- Rename `DeleteError` to `JobRequestError` (used only in `jobs.ts` and `app.ts`), with 400 added to its statuses and its comment widened to any refused request about a job.
- `setTimeSignature` checks 404, then 409, then calls `store.update`. `store.update` changes memory before it writes, so on an error: log it, call `store.update` with the previous value and ignore that call's own error, then throw the 500. Don't change `FileJobStore`, because job failures rely on memory being updated even when the write fails.
- The route checks the id like the DELETE route does, then parses the body with `JobPatchSchema`. A body that isn't JSON gives the same 400. Build the list in the message from `TIME_SIGNATURES`.
- README: describe `PATCH /jobs/:id` (body, 200, 400, 404, 409, 500) after the DELETE entry.

- [ ] **Step 5: Run the full check, then commit** `Save a time signature with the song`

---

### Task 2: Work out the detected time signature

**Files:**
- Create: `apps/web/src/lib/timeSignature.ts`
- Test: `apps/web/test/timeSignature.test.ts`

**Interfaces:**
- Consumes: `Beats`, `TimeSignature` from `@banana/shared`
- Produces: `detectTimeSignature(beats: Beats): TimeSignature | null`

- [ ] **Step 1: Write the failing tests**

```ts
/** A song with a beat every half second, and bars of these lengths. */
function song(...bars: number[]): Beats {
  const starts = bars.reduce((at, length) => [...at, at.at(-1)! + length], [0]);
  return { bpm: 120, beats: Array.from({ length: starts.at(-1)! + 1 }, (_, i) => i / 2), downbeats: starts.map((i) => i / 2) };
}

it.each([[2, "2/4"], [3, "3/4"], [4, "4/4"], [5, "5/4"], [6, "6/8"], [7, "7/8"]])("names bars of %i beats %s", (length, name) => {
  expect(detectTimeSignature(song(length, length, length))).toBe(name);
});
it("goes by the most common bar", () => expect(detectTimeSignature(song(2, 4, 4, 3, 4))).toBe("4/4"));
it("needs that bar in at least half of the song", () => {
  expect(detectTimeSignature(song(4, 4, 3, 2))).toBe("4/4");
  expect(detectTimeSignature(song(4, 4, 3, 2, 5))).toBeNull();
});
it.each([1, 8, 12])("doesn't name bars of %i beats", (length) => expect(detectTimeSignature(song(length, length, length))).toBeNull());
it("doesn't fall back to a less common bar", () => expect(detectTimeSignature(song(1, 1, 1, 4, 4))).toBeNull());
it("needs a whole bar", () => {
  expect(detectTimeSignature({ bpm: 120, beats: [0, 0.5, 1], downbeats: [] })).toBeNull();
  expect(detectTimeSignature({ bpm: 120, beats: [0, 0.5, 1], downbeats: [0.5] })).toBeNull();
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm --filter @banana/web exec vitest run test/timeSignature.test.ts`
Expected: FAIL, the module doesn't exist

- [ ] **Step 3: Implement `detectTimeSignature`**

Look up beat positions in a `Map` built once, not with `indexOf` per bar. On a tie, the length that comes first in the song wins.

- [ ] **Step 4: Run the tests again (PASS), then commit** `Work out the time signature from the beats`

---

### Task 3: Show and correct it in the play bar

**Files:**
- Create: `apps/web/src/lib/saveTimeSignature.ts`, `apps/web/src/components/TimeSignature.tsx`, `apps/web/test/client.tsx`
- Modify: `apps/web/src/lib/api.ts`, `apps/web/src/components/Stems.tsx` (`Transport` takes `job` and passes it on), `apps/web/src/components/Metronome.tsx`, `README.md`
- Test: `apps/web/test/TimeSignature.test.tsx`, `apps/web/test/saveTimeSignature.test.ts`; `Metronome.test.tsx` and `Stems.test.tsx` now need a `QueryClientProvider` and, for `Metronome`, a `job`

**Interfaces:**
- Consumes: `detectTimeSignature` (Task 2), `PATCH /jobs/:id` (Task 1)
- Produces:
  - `api.ts`: `requestTimeSignature(jobId: string, value: TimeSignature | null): Promise<Job>`. Same error handling as `requestDelete`; move the shared part into one helper.
  - `saveTimeSignature(queryClient: QueryClient, id: string, value: TimeSignature | null): Promise<void>`: request, cancel the `["jobs"]` query, then put the returned job into the cached list, as `deleteSong` does
  - `<TimeSignature job={job} detected={…} />` with `detected: TimeSignature | null | undefined`; undefined = beats not loaded
  - `<Metronome mixer={mixer} job={job} />`
  - `test/client.tsx`: `renderWithClient(ui: ReactElement)`, which returns the `render` result plus `client`

- [ ] **Step 1: Write the failing tests**

`saveTimeSignature.test.ts`, with the helpers of `deleteSong.test.ts` as the model:
- `"saves it and updates only that song in the list"`: fetch called with `/jobs/a`, method `PATCH`, body `{"timeSignature":"6/8"}`; song `b` unchanged.
- `"ignores a poll that was under way, which still has the old one"`: same shape as the poll test there; the list keeps `6/8`.
- `"passes on the API's message and keeps the old one"`: a 500 with `{ error: "Couldn't save the time signature. Try again." }` rejects with that text; the list is unchanged.

`TimeSignature.test.tsx`. Render through a small wrapper that reads the job from the `["jobs"]` query cache, so a save re-renders it. `select()` is `getByRole("combobox", { name: "Time signature" })`; `shown()` is the text of the visible label.
- `"shows the detected one and marks it in the list"`: detected `4/4` → shown `4/4`; option texts are `2/4, 3/4, 4/4 (detected), 5/4, 6/8, 7/8, 12/8`; the label isn't amber.
- `"shows a correction in amber instead"`: job `6/8`, detected `4/4` → shown `6/8`, class `text-amber`.
- `"isn't amber when the correction equals the detected one"`: both `4/4`.
- `"saves a pick, and removes it when the detected one is picked"`: pick `3/4` → body `{"timeSignature":"3/4"}`, shown `3/4`; pick `4/4` → body `{"timeSignature":null}`, shown `4/4`.
- `"can be set and unset without a detected one"`: detected null → shown `–/–`; pick `3/4`; pick the `–/–` option → body `{"timeSignature":null}`, shown `–/–`.
- `"is disabled until the beats are loaded"`: detected undefined → disabled, and no `–/–`; with job `6/8` it shows `6/8`.
- `"goes back and says so when saving fails"`: the pick shows at once; after the 500, shown is the old value and `getByRole("alert")` has the API's text. A later pick that works removes the alert.
- `"keeps the last of two quick picks"`: hold the first answer, pick `3/4` then `6/8` → shown `6/8` throughout, the second request starts only after the first answer, and the list ends with `6/8`.
- `"saves while the PC is offline"`: `onlineManager.setOnline(false)` (restore it after) → the request is still sent.

`Stems.test.tsx`, `"shows the time signature next to the BPM"`: `mixer.become({ beats })` with 4 beats per bar and 3 bars → the label reads `4/4`; with `beats: null` it reads `–/–`.

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm --filter @banana/web exec vitest run test/TimeSignature.test.tsx test/saveTimeSignature.test.ts test/Stems.test.tsx`
Expected: FAIL, missing modules

- [ ] **Step 3: Implement**

- `TimeSignature` uses `useMutation` with `networkMode: "always"` and `scope: { id: `time-signature-${job.id}` }`, so saves run one after another. Its `mutationFn` calls `saveTimeSignature`, so a save still lands if the song is closed meanwhile. While pending, show `mutation.variables`; otherwise `job.timeSignature`.
- Picking the detected value or `–/–` sends null. `–/–` is an option only when `detected` is null.
- A transparent `<select>` lies over an `aria-hidden` text label, so the closed control reads `4/4` and not `4/4 (detected)`. Show the focus outline and hover color on the wrapper. Give the options `bg-bg text-ink`, or Windows shows them on white.
- The error is a `role="alert"` label in the style of "Can't change speed" in `Metronome.tsx`.
- `Metronome` works out `detected` from `mixer.beats` with `useMemo` and places the label right before the metronome button, also when no beat was found. On phones the bar has no room for it next to the open − and + buttons, so hide it there while they are open (`max-sm:hidden`).
- README: in the Library description, say that the time signature is shown next to the BPM, comes from the detected beats, can be corrected by clicking it, and never changes the clicks. 6/8 can be shown as 2/4 until corrected.

- [ ] **Step 4: Run the full check**

- [ ] **Step 5: Look at it in the browser**

With `pnpm dev` running, open a finished song in the Library:
- It reads `4/4`, and the list is dark with the detected one marked.
- Pick `6/8`: amber. Reload the page: still `6/8`. Pick `4/4 (detected)`: back to normal. Leave the song that way.
- Tab to it: the outline shows, and the arrow keys change it.
- At 375 px wide, nothing overflows, with the − and + buttons closed and open.
- The metronome sounds the same before and after a correction.

- [ ] **Step 6: Commit** `Show the time signature in the play bar`
