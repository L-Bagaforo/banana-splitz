import { TIME_SIGNATURES, type Job, type TimeSignature as Name } from "@banana/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { saveTimeSignature } from "@/lib/saveTimeSignature";
import { cn } from "@/lib/utils";

const NONE = "–/–";

type Props = {
  job: Job;
  /** null if the beats don't tell, undefined until they are loaded. */
  detected: Name | null | undefined;
  className?: string;
};

/** The song's time signature. Clicking it corrects it, which is saved with the song and also moves the accents of the metronome. Amber once corrected. */
export function TimeSignature({ job, detected, className }: Props) {
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: (value: Name | null) => saveTimeSignature(queryClient, job.id, value),
    // The API is on this PC, so it can be reached without a network.
    networkMode: "always",
    // One after another, so the last pick is also the last one saved.
    scope: { id: `time-signature-${job.id}` },
  });
  const corrected = save.isPending ? save.variables : job.timeSignature;
  const loaded = detected !== undefined;
  const shown = corrected ?? detected;

  return (
    <>
      {save.isError && (
        // First in the row, so on a phone it wraps to a line of its own.
        <span role="alert" className="label order-first mr-2 text-right text-ink/62">
          {save.error.message}
        </span>
      )}
      <span
        className={cn(
          "label relative grid h-9 min-w-9 place-items-center text-ink/62 transition-colors duration-250 has-[:enabled:hover]:text-ink has-[:focus-visible]:outline has-[:focus-visible]:outline-amber motion-reduce:transition-none",
          className,
        )}
      >
        <span aria-hidden="true" className={cn("tabular-nums", loaded && corrected !== null && corrected !== detected && "text-amber")}>
          {shown ?? (loaded && NONE)}
        </span>
        {/* Transparent, over the text: closed, it would also show the "(detected)" of its option. */}
        <select
          aria-label="Time signature"
          title="Time signature"
          disabled={!loaded}
          value={shown ?? ""}
          className="absolute inset-0 cursor-pointer appearance-none opacity-0 disabled:pointer-events-none"
          onChange={(e) => {
            const picked = TIME_SIGNATURES.find((name) => name === e.target.value) ?? null;
            save.mutate(picked === detected ? null : picked);
          }}
        >
          {!detected && (
            <option value="" className="bg-bg text-ink">
              {NONE}
            </option>
          )}
          {TIME_SIGNATURES.map((name) => (
            <option key={name} value={name} className="bg-bg text-ink">
              {name === detected ? `${name} (detected)` : name}
            </option>
          ))}
        </select>
      </span>
    </>
  );
}
