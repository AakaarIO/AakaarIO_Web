"use client";

import { useAppStore } from "@/store/app-store";
import { useAuthStore } from "@/store/auth-store";
import { switchWorkspace, useMe, useWorkspaces } from "@/features/access/api";
import { friendlyError } from "@/shared/lib/friendly-error";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { Avatar, AvatarFallback } from "@/shared/components/ui/avatar";
import { aakaarioUrl } from "@/shared/lib/aakaario";
import { ArrowLeft, Bell, CalendarDays, ChevronDown, Menu, Search } from "lucide-react";

export function Header() {
  const email = useAuthStore((state) => state.user?.email ?? "");
  const local = email.split("@")[0] ?? "";
  const me = useMe().data;
  const displayName = me?.full_name || (local
    ? local.split(/[._-]/).filter(Boolean).map((part) => part[0].toUpperCase() + part.slice(1)).join(" ")
    : "Account");
  const initials = displayName.split(" ").map((part) => part[0]).join("").slice(0, 2).toUpperCase();
  const workspaces = useWorkspaces().data ?? [];
  const router = useRouter();
  const { setCommandPaletteOpen, setNotificationPanelOpen, toggleSidebar } =
    useAppStore();

  return (
    <div className="orion-floating-controls pointer-events-none absolute inset-x-3 top-2 z-30 flex min-h-[3.25rem] items-center gap-3 sm:inset-x-4">
      <button
        type="button"
        onClick={toggleSidebar}
        aria-label="Open navigation"
        aria-controls="orion-sidebar"
        className="pointer-events-auto grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-border bg-background/40 text-foreground backdrop-blur-sm transition hover:bg-foreground/[0.09] lg:hidden"
      >
        <Menu className="h-4 w-4" />
      </button>

      {/* Always-visible way back to the AakaarIO builder (outside the CRM's base path, so a plain link). */}
      <a
        href={aakaarioUrl("/prompt-entry")}
        className="orion-glass-control pointer-events-auto hidden h-11 shrink-0 items-center gap-2 rounded-xl px-3.5 text-sm font-medium text-foreground transition hover:border-primary/35 sm:flex"
      >
        <ArrowLeft className="h-4 w-4" />
        Builder
      </a>

      <button
        type="button"
        onClick={() => setCommandPaletteOpen(true)}
        className="orion-glass-control orion-header-search pointer-events-auto flex h-11 min-w-0 max-w-[520px] flex-1 items-center gap-3 rounded-xl px-4 text-left text-xs text-muted-foreground transition hover:border-primary/35"
      >
        <Search className="h-4 w-4 shrink-0" />
        <span className="truncate">Search anything... (e.g. leads, deals, reports)</span>
        <kbd className="ml-auto hidden shrink-0 rounded border border-border px-1.5 py-0.5 text-xs sm:inline-block">
          ⌘ K
        </kbd>
      </button>

      {/* Only for people who belong to more than one company. */}
      {workspaces.length > 1 ? (
        <select
          aria-label="Workspace"
          value={workspaces.find((w) => w.current)?.id}
          onChange={(event) => switchWorkspace(event.target.value).catch((error: unknown) => toast.error(friendlyError(error)))}
          className="orion-glass-control pointer-events-auto h-11 w-40 shrink-0 truncate rounded-xl px-3 text-xs text-foreground max-md:hidden"
        >
          {workspaces.map((w) => <option key={w.id} value={w.id}>{w.name} · {w.level_name}</option>)}
        </select>
      ) : null}

      <div className="orion-floating-actions pointer-events-auto ml-auto flex shrink-0 items-center gap-2 px-1.5 py-0.5">
        <button
          type="button"
          onClick={() => setNotificationPanelOpen(true)}
          aria-label="Notifications, 3 unread"
          className="relative grid h-10 w-10 place-items-center rounded-xl text-muted-foreground transition hover:bg-foreground/[0.07] hover:text-foreground"
        >
          <Bell className="h-[18px] w-[18px]" />
          <span className="absolute right-1 top-1 grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1 text-xs font-bold text-primary-foreground">
            3
          </span>
        </button>

        <button
          type="button"
          aria-label="Calendar"
          onClick={() => router.push("/calendar")}
          className="grid h-10 w-10 place-items-center rounded-xl text-muted-foreground transition hover:bg-foreground/[0.07] hover:text-foreground max-sm:hidden"
        >
          <CalendarDays className="h-[18px] w-[18px]" />
        </button>

        <button
          type="button"
          onClick={() => router.push("/settings")}
          aria-label="Open profile settings"
          className="flex items-center gap-2.5 rounded-xl py-1 pl-1 pr-2 transition hover:bg-foreground/[0.07]"
        >
          <Avatar className="h-9 w-9 ring-1 ring-primary/25">
            <AvatarFallback>{initials}</AvatarFallback>
          </Avatar>
          <span className="hidden text-left leading-tight md:block">
            <span className="block max-w-40 truncate text-sm font-medium text-foreground">
              {displayName}
            </span>
            <span className="block text-xs text-muted-foreground">
              {me?.level_name ?? "\u00a0"}
            </span>
          </span>
          <ChevronDown className="hidden h-4 w-4 text-muted-foreground md:block" />
        </button>
      </div>
    </div>
  );
}
