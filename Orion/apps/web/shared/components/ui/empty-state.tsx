import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Inbox, Plus } from "lucide-react";

import { cn } from "@/shared/lib/utils";

/**
 * What a list or page shows when there is nothing in it yet: what this place
 * is for, in one plain sentence, and the one thing to do next.
 *
 *   <EmptyState icon={Users} title="No teams yet" description="Group people…"
 *     action={{ label: "Create team", onClick: () => setEditing(null) }} />
 */

export interface EmptyStateAction {
  label: string;
  onClick?: () => void;
  href?: string;
  icon?: LucideIcon;
}

export function EmptyState({
  icon: Icon = Inbox,
  title,
  description,
  action,
  secondary,
  variant = "panel",
  className,
}: {
  icon?: LucideIcon;
  title: string;
  description?: ReactNode;
  /** The one next step. Pass a node for anything custom (a menu, an upload). */
  action?: EmptyStateAction | ReactNode;
  /** A quieter second option, e.g. "Clear filters". */
  secondary?: EmptyStateAction;
  /** panel: a bordered card that fills the space. inline: inside an existing card. */
  variant?: "panel" | "inline";
  className?: string;
}) {
  return (
    <section
      className={cn(
        "grid place-items-center p-6 text-center",
        variant === "panel" ? "orion-panel min-h-[280px] flex-1" : "min-h-52",
        className,
      )}
    >
      <div className="flex max-w-sm flex-col items-center">
        <span className="grid h-10 w-10 place-items-center rounded-full bg-primary/10 text-primary">
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>
        <h3 className="mt-3 text-sm font-semibold text-foreground">{title}</h3>
        {description ? <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{description}</p> : null}
        {action || secondary ? (
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            {isAction(action) ? <ActionButton action={action} primary /> : action}
            {secondary ? <ActionButton action={secondary} /> : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}

function isAction(value: unknown): value is EmptyStateAction {
  return Boolean(value && typeof value === "object" && "label" in value && typeof (value as EmptyStateAction).label === "string");
}

function ActionButton({ action, primary = false }: { action: EmptyStateAction; primary?: boolean }) {
  const Icon = action.icon ?? (primary ? Plus : undefined);
  const className = cn(
    "flex h-9 items-center gap-2 rounded-lg px-4 text-xs font-semibold transition active:scale-[0.98]",
    primary
      ? "bg-primary text-primary-foreground hover:bg-primary/90"
      : "border border-border text-foreground hover:bg-foreground/[0.05]",
  );
  const content = (
    <>
      {Icon ? <Icon className="h-3.5 w-3.5" aria-hidden="true" /> : null}
      {action.label}
    </>
  );
  return action.href ? (
    <Link href={action.href} className={className}>{content}</Link>
  ) : (
    <button type="button" onClick={action.onClick} className={className}>{content}</button>
  );
}
