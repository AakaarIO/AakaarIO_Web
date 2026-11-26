"use client";

import { useEffect } from "react";
import Link from "next/link";
import { Button, buttonVariants } from "@/shared/components/ui/button";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="orion-space flex min-h-screen items-center justify-center p-4 text-foreground">
      <div role="alert" className="orion-panel w-full max-w-md p-5 text-center">
        <h1 className="text-xl font-semibold">Something went wrong</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          This page hit a problem and couldn&apos;t load. Your data is safe. Try again, or go back
          to the dashboard.
        </p>
        {error.digest && (
          <p className="mt-3 text-xs text-muted-foreground">Reference: {error.digest}</p>
        )}
        <div className="mt-5 flex justify-center gap-2">
          <Button onClick={() => reset()}>Try again</Button>
          <Link href="/dashboard" className={buttonVariants({ variant: "outline" })}>
            Go to dashboard
          </Link>
        </div>
      </div>
    </main>
  );
}
