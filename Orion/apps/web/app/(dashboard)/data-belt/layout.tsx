"use client";

import Link from "next/link";
import { Database } from "lucide-react";
import { useCan, useMe } from "@/features/access/api";

/**
 * Data Belt is the technical side of ORION: data sources, pipelines, the
 * warehouse. The menu already shows it only to people who run pipelines; a
 * direct link doesn't get past that either (QA ORN-41).
 */
export default function DataBeltLayout({ children }: { children: React.ReactNode }) {
  const can = useCan();
  const me = useMe();
  // until we know who this is, show nothing rather than flash the page
  if (me.isPending) return null;
  if (!can("pipelines:write")) {
    return (
      <section className="orion-panel mx-auto mt-10 max-w-md p-6 text-center" role="note">
        <span className="mx-auto grid h-10 w-10 place-items-center rounded-xl bg-primary/10 text-primary">
          <Database className="h-5 w-5" aria-hidden="true" />
        </span>
        <h1 className="mt-3 text-base font-semibold text-foreground">Data Belt isn’t available to you</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          It’s where your technical admins connect data sources and run pipelines. Ask an Admin if you need something from it.
        </p>
        <Link href="/dashboard" className="mt-4 inline-block text-sm font-medium text-primary">Back to the dashboard</Link>
      </section>
    );
  }
  return children;
}
