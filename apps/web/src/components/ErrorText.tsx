import { splitMessage } from "@/lib/format";

export function ErrorText({ message }: { message: string }) {
  const [first, rest] = splitMessage(message);
  return (
    <p role="alert" className="max-w-[60ch] font-serif text-[26px] leading-tight break-words">
      {first} {rest && <em className="text-ink/62">{rest}</em>}
    </p>
  );
}

export const API_UNREACHABLE = "Can’t reach the API. Is `pnpm dev` running?";
