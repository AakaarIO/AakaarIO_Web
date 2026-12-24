"use client";

import { Sidebar } from "@/shared/components/layout/sidebar";
import { Header } from "@/shared/components/layout/header";
import { CommandPalette } from "@/shared/components/layout/command-palette";
import { NotificationPanel } from "@/shared/components/layout/notification-panel";
import { MeetingPresence } from "@/features/meetings/components/meeting-presence";
import { AssistantOrb } from "@/shared/components/layout/assistant-orb";
import { NovaRunner } from "@/features/nova/components/nova-runner";
import { KeyboardShortcuts } from "@/shared/components/layout/keyboard-shortcuts";
import { ConfirmProvider } from "@/shared/components/ui/confirm-dialog";
import { OnboardingDialog } from "@/features/onboarding/onboarding-dialog";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { selectIsSignedIn, useAuthStore } from "@/store/auth-store";
import { useVisualViewport } from "@/shared/hooks/use-visual-viewport";
import { useMe } from "@/features/access/api";
import { useRememberTimeZone } from "@/features/access/timezone";
import { ChangePasswordGate } from "@/features/auth/components/change-password-gate";

export function DashboardShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const hydrated = useAuthStore((state) => state.hydrated);
  const signedIn = useAuthStore(selectIsSignedIn);
  const me = useMe().data;
  useVisualViewport();
  useRememberTimeZone();

  // The CRM belongs to a signed-in (Premium) AakaarIO account. Data endpoints
  // enforce this server-side; this just keeps signed-out visitors from seeing
  // an empty shell.
  useEffect(() => {
    if (hydrated && !signedIn) router.replace("/login");
  }, [hydrated, signedIn, router]);

  if (!hydrated || !signedIn) {
    return (
      <div className="orion-space orion-dashboard flex h-dvh items-center justify-center text-sm text-muted-foreground">
        Loading your workspace…
      </div>
    );
  }

  if (me?.must_change_password) return <ChangePasswordGate />;

  return (
    /* orion-space sets the shared brand colours. The CRM tools keep a plain,
       standard canvas — no glyph field, glow or custom cursor behind the work. */
    <ConfirmProvider>
      <KeyboardShortcuts>
        <div className="orion-space orion-dashboard relative flex h-dvh overflow-hidden">
          <Sidebar />

          <div className="orion-dashboard-stage relative flex min-w-0 flex-1 flex-col overflow-hidden">
            <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 orion-topstrip z-20 h-[4.25rem]" />
            <Header />
            <main className="orion-dashboard-main min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-3 pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-[4.5rem] sm:px-4">
              {children}
            </main>
          </div>

          <CommandPalette />
          <NotificationPanel />
          <MeetingPresence />
          {/* Global assistant. Lives in the shell so Nova is reachable from every
          page, not only /ai. */}
          <AssistantOrb />
          {/* Carries out a plan Nova made, page by page, after the person presses Run. */}
          <NovaRunner />
          <OnboardingDialog />
        </div>
      </KeyboardShortcuts>
    </ConfirmProvider>
  );
}
