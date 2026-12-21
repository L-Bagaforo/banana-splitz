import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

// shadcn/ui Button, restyled: transparent, 1px hairline border, square corners.
// An <Arrow /> child slides 4px on hover.
const buttonVariants = cva(
  "group inline-flex cursor-pointer items-center justify-center border bg-transparent font-sans font-normal uppercase text-ink transition-[border-color,background-color,color] duration-250 disabled:pointer-events-none disabled:opacity-40",
  {
    variants: {
      variant: {
        outline: "border-ink/40 hover:border-ink hover:bg-ink/4",
        quiet: "border-transparent text-ink/62 hover:text-ink",
        round: "rounded-full border-ink/40 hover:border-ink",
      },
      size: {
        lg: "gap-9 px-7.5 py-5 text-xs tracking-[0.34em]",
        md: "gap-6 px-5.5 py-4 text-[11px] tracking-[0.32em]",
        sm: "gap-3 px-0 py-2 text-[11px] tracking-[0.28em]",
        icon: "size-11 p-0",
      },
    },
    defaultVariants: { variant: "outline", size: "lg" },
  },
);

export function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: ComponentProps<"button"> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot : "button";
  return <Comp className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}

export function Arrow({ children = "→" }: { children?: string }) {
  return (
    <span aria-hidden="true" className="inline-block text-base tracking-normal transition-transform duration-250 group-hover:translate-x-1">
      {children}
    </span>
  );
}
