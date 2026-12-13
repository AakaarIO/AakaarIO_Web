"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { dropLegacyKeys, sessionScope } from "@/shared/lib/session-scope";
import { useAuthStore } from "@/store/auth-store";

export function QueryProvider({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 60 * 1000,
            gcTime: 10 * 60 * 1000,
            retry: 1,
            refetchOnWindowFocus: false,
          },
        },
      })
  );

  // Everything cached belongs to one workspace + user. When that changes
  // (sign-out, or someone else signs in on this browser) drop it all, so
  // the next person never sees the previous person's data.
  useEffect(() => {
    dropLegacyKeys();
    let scope = sessionScope();
    return useAuthStore.subscribe(() => {
      const next = sessionScope();
      if (next !== scope) {
        scope = next;
        queryClient.clear();
      }
    });
  }, [queryClient]);

  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}
