"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { zoomCallback } from "@/features/team/api";

/** Zoom sends people back here after "Connect Zoom". */
function ZoomCallback() {
  const params = useSearchParams();
  const router = useRouter();
  const [message, setMessage] = useState("Connecting Zoom…");
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return; // the code works once; StrictMode runs effects twice
    started.current = true;
    const code = params.get("code");
    const state = params.get("state");
    if (params.get("error") || !code || !state) {
      toast.error("Zoom didn't finish the sign-in");
      router.replace("/sync-up");
      return;
    }
    zoomCallback(code, state)
      .then((res) => {
        toast.success(`Zoom connected${res.account ? ` (${res.account})` : ""}`);
        router.replace("/sync-up");
      })
      .catch((err: unknown) => {
        const text = err instanceof Error ? err.message : "Couldn't connect Zoom";
        setMessage(text);
        toast.error(text);
      });
  }, [params, router]);

  return (
    <div className="grid min-h-[50dvh] place-items-center text-sm text-muted-foreground">
      <div className="text-center">
        <p>{message}</p>
        <button type="button" onClick={() => router.replace("/sync-up")} className="mt-3 text-xs text-primary">
          Back to Sync-up
        </button>
      </div>
    </div>
  );
}

export default function ZoomCallbackPage() {
  return (
    <Suspense fallback={null}>
      <ZoomCallback />
    </Suspense>
  );
}
