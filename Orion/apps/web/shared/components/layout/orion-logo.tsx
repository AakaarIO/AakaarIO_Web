import { withBase } from "@/shared/lib/base-path";
import Image from "next/image";
import { cn } from "@/shared/lib/utils";

type OrionLogoProps = {
  className?: string;
  markClassName?: string;
  showWordmark?: boolean;
};

/**
 * ORION brand lockup: the full logo ("ORION — Ask more from CRM.") when there's
 * room, the mark alone when the sidebar is collapsed. Artwork in public/orion/.
 */
export function OrionLogo({
  className,
  markClassName,
  showWordmark = true,
}: OrionLogoProps) {
  if (!showWordmark) {
    return (
      <div className={cn("relative grid h-10 w-10 shrink-0 place-items-center", markClassName)}>
        <Image
          src={withBase("/orion/orion-mark-192.webp")}
          alt="ORION"
          width={40}
          height={40}
          priority
          className="orion-logo-art h-10 w-10 object-contain drop-shadow-[0_0_10px_rgba(255,107,0,0.35)]"
        />
      </div>
    );
  }

  return (
    <div className={cn("flex min-w-0 items-center", className)}>
      <Image
        // The same artwork as orion-logo.webp, with the glow haze cleaned out of
        // its transparency and the empty margins trimmed, so it reads clearly
        // at sidebar size.
        src={withBase("/orion/orion-logo-sidebar.webp")}
        alt="ORION — Ask more from CRM."
        width={196}
        height={60}
        priority
        className="orion-logo-art h-auto w-[196px] max-w-full object-contain"
      />
    </div>
  );
}
