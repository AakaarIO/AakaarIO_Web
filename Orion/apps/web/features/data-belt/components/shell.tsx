"use client";

import type { LucideIcon } from "lucide-react";
import { EmptyState, type EmptyStateAction } from "@/shared/components/ui/empty-state";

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
        <nav className="flex items-center gap-1 text-xs text-muted-foreground">{breadcrumb}</nav>
        <h1 className="mt-0.5 text-[22px] font-semibold leading-tight tracking-tight text-foreground">
          {title}
        </h1>
        <p className="mt-0.5 max-w-2xl text-xs text-muted-foreground">{subtitle}</p>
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
  action?: EmptyStateAction | React.ReactNode;
}) {
  return <EmptyState icon={Icon} title={title} description={body} action={action} />;
}
