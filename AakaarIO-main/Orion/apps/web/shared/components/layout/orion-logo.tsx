import { withBase } from "@/shared/lib/base-path";
import Image from "next/image";
import { cn } from "@/shared/lib/utils";

type OrionLogoProps = {
  className?: string;
  markClassName?: string;
  showWordmark?: boolean;
};

/**
 * Brand lockup. The CRM is part of AakaarIO, so it carries AakaarIO's mark
 * (the same artwork as AakaarIO's app icon) with a "CRM" product label.
 * The component keeps its name so existing imports are unchanged.
 */
export function OrionLogo({
  className,
  markClassName,
  showWordmark = true,
}: OrionLogoProps) {
  const mark = (
    <div
      className={cn(
        "relative grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-xl border border-primary/25 bg-[#0d0d10]",
        markClassName
      )}
    >
      <Image
        src={withBase("/aakaario-mark.png")}
        alt="AakaarIO"
        width={40}
        height={40}
        priority
        className="h-9 w-9 object-contain"
      />
    </div>
  );
  if (!showWordmark) return mark;

  return (
    <div className={cn("flex min-w-0 items-center gap-2.5", className)}>
      {mark}
      <div className="min-w-0 leading-tight">
        <div className="truncate text-[15px] font-semibold tracking-[-0.01em] text-foreground">AakaarIO</div>
        <div className="truncate text-[10.5px] font-semibold uppercase tracking-[0.06em] text-primary">CRM · Maintenance</div>
      </div>
    </div>
  );
}
