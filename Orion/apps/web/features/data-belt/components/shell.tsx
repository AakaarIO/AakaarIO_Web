"use client";

import type { LucideIcon } from "lucide-react";

/**
 * The page furniture every Data Belt surface shares — header block and the
 * centred state used for loading, empty and error. Extracted so a new
 * surface is a table and a hook, not another copy of this scaffolding.
 */

export function BeltHeader({
  breadcrumb,
  title,
  subtitle,
  action,
}: {
  breadcrumb: React.ReactNode;
  title: string;
  subtitle: string;
  action?: React.ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <nav className="flex items-center gap-1 text-[11px] text-muted-foreground">{breadcrumb}</nav>
        <h1 className="mt-0.5 text-[22px] font-semibold leading-tight tracking-tight text-foreground">
          {title}
        </h1>
        <p className="mt-0.5 max-w-2xl text-[11px] text-muted-foreground">{subtitle}</p>
      </div>
      {action}
    </header>
  );
}

export function Centered({
  icon: Icon,
  title,
  body,
  action,
}: {
  icon: LucideIcon;
  title: string;
  body: string;
  action?: React.ReactNode;
}) {
  return (
    <section className="orion-panel grid min-h-[300px] flex-1 place-items-center p-8 text-center">
      <div className="flex max-w-md flex-col items-center gap-3">
        <span className="grid h-10 w-10 place-items-center rounded-full bg-primary/12 text-primary">
          <Icon className="h-5 w-5" />
        </span>
        <p className="text-[13px] font-semibold text-foreground">{title}</p>
        <p className="text-[11px] leading-relaxed text-muted-foreground">{body}</p>
        {action}
      </div>
    </section>
  );
}
