"use client";

import { useEffect } from "react";
import { withBase } from "@/shared/lib/base-path";
import "./globals.css";

/** Replaces the root layout when it crashes, so it brings its own <html>. */
export default function GlobalError({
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
    <html lang="en">
      <body className="font-sans antialiased">
        <main className="orion-space flex min-h-screen items-center justify-center p-4 text-foreground">
          <div role="alert" className="orion-panel w-full max-w-md p-5 text-center">
            <h1 className="text-xl font-semibold">Something went wrong</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              ORION hit a problem and couldn&apos;t load. Your data is safe. Please try again.
            </p>
            {error.digest && (
              <p className="mt-3 text-xs text-muted-foreground">Reference: {error.digest}</p>
            )}
            <div className="mt-5 flex justify-center gap-2">
              <button
                type="button"
                onClick={() => reset()}
                className="inline-flex h-10 items-center justify-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition-all duration-150 hover:bg-primary/90 active:scale-[0.98]"
              >
                Try again
              </button>
              <a
                href={withBase("/dashboard")}
                className="inline-flex h-10 items-center justify-center rounded-lg border border-border px-4 text-sm font-medium transition-all duration-150 hover:bg-glass-hover active:scale-[0.98]"
              >
                Go to dashboard
              </a>
            </div>
          </div>
        </main>
      </body>
    </html>
  );
}
