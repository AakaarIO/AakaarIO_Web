"use client";

import { useEffect } from "react";
import { ThemeProvider as NextThemesProvider } from "next-themes";
import { ACCENT_EVENT, ACCENT_KEY, applyAccent, savedAccent } from "@/shared/lib/accent";

/** Keeps the accent in step when it changes in another tab or in AakaarIO. */
function AccentSync() {
  useEffect(() => {
    applyAccent(savedAccent());
    const onChange = (event: Event) => {
      if (event instanceof StorageEvent && event.key !== null && event.key !== ACCENT_KEY) return;
      applyAccent(savedAccent());
    };
    window.addEventListener("storage", onChange);
    window.addEventListener(ACCENT_EVENT, onChange);
    return () => {
      window.removeEventListener("storage", onChange);
      window.removeEventListener(ACCENT_EVENT, onChange);
    };
  }, []);
  return null;
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  return (
    <NextThemesProvider
      attribute="data-theme"
      storageKey="orion:theme"
      defaultTheme="dark"
      themes={["dark", "light"]}
      enableSystem
      disableTransitionOnChange
    >
      <AccentSync />
      {children}
    </NextThemesProvider>
  );
}