"use client";

import { SkeletonCard } from "@/shared/components/ui/skeleton";
import Link from "next/link";
import { ChevronRight, LogIn } from "lucide-react";

import { dataBeltHref } from "../constants/sections";
import { useBackendSession } from "../hooks";
import { Centered } from "./shell";

/**
 * Header + the signed-in gate shared by Transformations, dbt and Data Quality:
 * a breadcrumb back to the belt, the title, one line of purpose, and the
 * loading / sign-in states every API-backed surface needs.
 */
export function BeltPageFrame({
  title,
  subtitle,
  action,
  children,
}: {
  title: string;
  subtitle: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { hydrated, signedIn } = useBackendSession();
  return (
    <div className="flex min-h-full flex-col gap-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <nav className="flex items-center gap-1 text-xs text-muted-foreground">
            <Link href={dataBeltHref("overview")} className="hover:text-foreground">
              Data Belt
            </Link>
            <ChevronRight className="h-3 w-3" />
            <span className="text-foreground">{title}</span>
          </nav>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-foreground">{title}</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{subtitle}</p>
        </div>
        {hydrated && signedIn ? action : null}
      </header>
      {!hydrated ? (
        <SkeletonCard className="min-h-[300px] flex-1" lines={6} />
      ) : !signedIn ? (
        <Centered
          icon={LogIn}
          title={`Sign in to use ${title}`}
          body="This page reads and writes your workspace on the Data Belt API."
          action={
            <Link href="/login" className="orion-add-widget flex h-9 items-center gap-2 rounded-lg px-3.5 text-sm font-semibold">
              Sign in
            </Link>
          }
        />
      ) : (
        children
      )}
    </div>
  );
}

/** "QA orders › checks" — where a step lives. */
export function StepPath({ pipeline, step, pipelineId }: { pipeline: string; step: string; pipelineId: string }) {
  return (
    <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
      <Link href={`${dataBeltHref("pipelines")}/${pipelineId}`} className="truncate hover:text-foreground">
        {pipeline}
      </Link>
      <ChevronRight className="h-3 w-3 shrink-0" />
      <span className="truncate font-mono text-foreground/80">{step}</span>
    </span>
  );
}
