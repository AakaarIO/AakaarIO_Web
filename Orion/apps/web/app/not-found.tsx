"use client";

import Link from "next/link";
import { buttonVariants } from "@/shared/components/ui/button";

export default function NotFound() {
  return (
    <main className="orion-space flex min-h-dvh items-center justify-center p-4 text-foreground">
      <div className="orion-panel w-full max-w-md p-5 text-center">
        <p className="text-sm font-medium text-primary">404</p>
        <h1 className="mt-2 text-xl font-semibold">We couldn&apos;t find that page</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          The link may be old, or the page was moved or deleted.
        </p>
        <div className="mt-5 flex justify-center gap-2">
          <Link href="/dashboard" className={buttonVariants()}>
            Go to dashboard
          </Link>
          <Link href="/" className={buttonVariants({ variant: "outline" })}>
            Home
          </Link>
        </div>
      </div>
    </main>
  );
}
