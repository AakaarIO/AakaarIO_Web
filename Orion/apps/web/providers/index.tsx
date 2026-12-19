"use client";

import { ThemeProvider } from "./theme-provider";
import { QueryProvider } from "./query-provider";
import { Toaster } from "sonner";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider>
      <QueryProvider>
        {children}
        <Toaster
          // top-centre: clear of the side panels' buttons (bottom right) and their close button (top right)
          position="top-center"
          toastOptions={{
            className: "glass",
            style: {
              background: "var(--color-card)",
              border: "1px solid var(--color-border)",
              color: "var(--color-foreground)",
            },
          }}
        />
      </QueryProvider>
    </ThemeProvider>
  );
}
