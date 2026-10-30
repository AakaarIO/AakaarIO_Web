"use client";

import Link from "next/link";
import { notFound } from "next/navigation";
import { Construction } from "lucide-react";

import { cn } from "@/shared/lib/utils";
import {
  PHASE_LABELS,
  dataBeltHref,
  dataBeltSections,
  findDataBeltSection,
} from "../constants/sections";

/**
 * Shared shell for every Data Belt surface.
 *
 * Used by the surfaces that are not built yet. Each states what it is for,
 * which delivery phase it belongs to, and says plainly that it is not built —
 * a placeholder that looks like a working dashboard is worse than an honest
 * one, because someone will eventually make a decision on numbers that were
 * never real.
 */
export function DataBeltPage({ slug }: { slug: string }) {
  const section = findDataBeltSection(slug);
  if (!section) notFound();

  const Icon = section.icon;

  return (
    <div className="flex flex-col gap-4">
      <header className="flex items-start gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-primary/25 bg-primary/10 text-primary">
          <Icon className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-widest text-primary">
            Data Belt
          </p>
          <h1 className="mt-0.5 text-xl font-semibold text-foreground">
            {section.label}
          </h1>
          <p className="mt-0.5 text-[12px] text-muted-foreground">
            {section.description}
          </p>
        </div>
      </header>

      {/* Section switcher: the belt reads as one surface, not fourteen
          unrelated pages that happen to share a sidebar group. */}
      <nav className="orion-panel flex flex-wrap gap-1 p-1.5">
        {dataBeltSections.map((item) => (
          <Link
            key={item.slug}
            href={dataBeltHref(item.slug)}
            className={cn(
              "rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition",
              item.slug === section.slug
                ? "bg-primary/15 text-primary"
                : "text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground",
            )}
          >
            {item.label}
            {item.phase === 0 ? (
              <span className="ml-1 text-[9px] text-success">●</span>
            ) : (
              <span className="ml-1 text-[9px] text-muted-foreground/60">P{item.phase}</span>
            )}
          </Link>
        ))}
      </nav>

      <section className="orion-panel p-5">
        <div className="flex flex-wrap items-center gap-2 text-[12px] font-medium text-warning">
          <Construction className="h-4 w-4" />
          Not built yet
          {section.phase > 0 ? (
            <span className="rounded-full bg-primary/12 px-2 py-0.5 text-[10px] font-medium text-primary">
              {PHASE_LABELS[section.phase as 1 | 2 | 3 | 4]}
            </span>
          ) : null}
        </div>
        <p className="mt-2 max-w-2xl text-[12px] leading-relaxed text-muted-foreground">
          Routing, navigation and layout are in place; this surface is not wired
          to the backend yet, so nothing here reflects a real system. The phases
          are ordered by what the API can already support, so each one ships
          working software rather than a half-wired screen.
        </p>

        <h2 className="mt-5 text-[12px] font-semibold text-foreground">
          Planned capabilities
        </h2>
        <ul className="mt-2 flex flex-col gap-1.5">
          {section.capabilities.map((capability) => (
            <li
              key={capability}
              className="flex items-start gap-2 text-[12px] text-muted-foreground"
            >
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary/60" />
              {capability}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
