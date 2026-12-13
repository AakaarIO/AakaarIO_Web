"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { googleCallback } from "@/features/calendar/api";

/** Google sends people back here after "Connect Google Calendar". */
function GoogleCallback() {
  const params = useSearchParams();
  const router = useRouter();
  const [message, setMessage] = useState("Connecting Google Calendar…");
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return; // the code works once; StrictMode runs effects twice
    started.current = true;
    const code = params.get("code");
    const state = params.get("state");
    const error = params.get("error");
    if (error || !code || !state) {
      const text = error === "access_denied" ? "Google access was cancelled" : "Google didn't finish the sign-in";
      toast.error(text);
      router.replace("/calendar");
      return;
    }
    googleCallback(code, state)
      .then((res) => {
        toast.success(`Google Calendar connected${res.account ? ` (${res.account})` : ""}`);
        router.replace("/calendar");
      })
      .catch((err: unknown) => {
        const text = err instanceof Error ? err.message : "Couldn't connect Google Calendar";
        setMessage(text);
        toast.error(text);
      });
  }, [params, router]);

  return (
    <div className="grid min-h-[50dvh] place-items-center text-sm text-muted-foreground">
      <div className="text-center">
        <p>{message}</p>
        <button type="button" onClick={() => router.replace("/calendar")} className="mt-3 text-xs text-primary">
          Back to calendar
        </button>
      </div>
    </div>
  );
}

export default function GoogleCallbackPage() {
  return (
    <Suspense fallback={null}>
      <GoogleCallback />
    </Suspense>
  );
}
