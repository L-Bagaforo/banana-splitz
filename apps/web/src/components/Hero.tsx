import { Link } from "wouter";
import { Arrow, Button } from "@/components/ui/button";
import { HeroWave } from "./HeroWave";

export function Hero() {
  return (
    <section className="flex min-h-[min(860px,100vh)] flex-col overflow-hidden px-[clamp(22px,4vw,56px)] pb-12">
      <div className="mt-10 flex flex-1 flex-wrap items-center gap-x-14 gap-y-5">
        <h1 className="font-serif text-[clamp(72px,13.5vw,200px)] leading-[0.85] font-medium tracking-[-0.02em] uppercase">
          Banana
          <br />
          Splitz
        </h1>
        <p className="mt-[8vh] font-serif text-[clamp(22px,2.3vw,34px)] leading-[1.2] max-sm:mt-0">
          One song.
          <br />
          <em className="text-ink/62">Six voices.</em>
        </p>
      </div>

      <div className="mt-8 mb-10 h-24">
        <HeroWave />
      </div>

      <div className="flex min-h-30 flex-wrap items-center justify-between gap-x-14 gap-y-7">
        <p className="max-w-[52ch] text-lg leading-relaxed text-ink/62">
          Drop in a song and get six separate tracks: vocals, drums, bass, guitar, keys and other. Everything runs on your own PC.
        </p>
        <Button variant="outline" size="lg" asChild>
          <Link href="/split">
            Get started <Arrow />
          </Link>
        </Button>
      </div>
    </section>
  );
}
