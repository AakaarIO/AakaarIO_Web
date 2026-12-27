"use client";

import { useEffect, useState } from "react";
import { usePersistedState } from "@/shared/hooks/use-persisted-state";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/shared/lib/utils";
import { useAppStore } from "@/store/app-store";
import {
  DATA_BELT_NEEDS,
  dataBeltNavItems,
  mainNavItems,
  secondaryNavItems,
  type NavItem,
} from "@/shared/constants/navigation";
import {
  isSubscribed,
  useSubscriptionStore,
} from "@/store/subscription-store";
import { OrionLogo } from "@/shared/components/layout/orion-logo";
import { PlanBadge } from "@/shared/components/layout/plan-badge";
import { useAgreements } from "@/features/agreements/api";
import { MANAGER, OWNER, useCan, useMe } from "@/features/access/api";
import { useAuthStore } from "@/store/auth-store";
import { ArrowRight, ChevronDown, ChevronLeft, ChevronRight, Database, Sparkles, X } from "lucide-react";

function NavLink({
  item,
  collapsed,
  onNavigate,
  nested = false,
}: {
  item: NavItem;
  collapsed: boolean;
  onNavigate: () => void;
  /** Child of a collapsible group: smaller type, tighter row. */
  nested?: boolean;
}) {
  const pathname = usePathname();
  // Match nested routes too, so /intelligence/[id] keeps its parent highlighted.
  const isActive =
    pathname === item.href || pathname.startsWith(`${item.href}/`);

  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      title={collapsed ? item.label : undefined}
      aria-current={isActive ? "page" : undefined}
      className={cn(
        "relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-[background-color,color,box-shadow] duration-200",
        nested && "gap-2.5 py-1.5 text-sm",
        isActive
          ? item.href === "/analytics" ? "orion-nav-active-analytics" : "orion-nav-active"
          : "text-sidebar-foreground hover:bg-foreground/[0.06] hover:text-foreground",
        collapsed && "justify-center px-0"
      )}
    >
      <item.icon
        className={cn("shrink-0", nested ? "h-4 w-4" : "h-[18px] w-[18px]")}
      />
      {!collapsed && (
        <>
          <span className="truncate">{item.label}</span>
          {item.badge && (
            <span className="ml-auto grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-primary/15 px-1.5 text-xs font-semibold text-primary">
              {item.badge}
            </span>
          )}
        </>
      )}
    </Link>
  );
}

export function Sidebar() {
  const pathname = usePathname();
  const can = useCan();
  const me = useMe().data;
  const level = me?.level ?? 1;
  // Agreements: there for the people an Owner or Admin asked to sign one, with how many still wait for them.
  const agreements = useAgreements().data;
  const toSign = (agreements?.items ?? []).filter((a) => a.asked_me && !a.my_signed_at && a.state === "open").length;
  const mainItems = mainNavItems
    .filter((item) => can(item.needs) && level >= (item.minLevel ?? 1))
    .filter((item) => item.href !== "/agreements" || Boolean(agreements?.can_upload || agreements?.items.length))
    .map((item) => (item.href === "/panel" && level >= MANAGER ? { ...item, label: "Admin Panel" } : item))
    .map((item) => (item.href === "/agreements" && toSign ? { ...item, badge: String(toSign) } : item));
  const toolItems = secondaryNavItems.filter((item) => can(item.needs));
  const storedUser = useAuthStore((state) => state.user);
  const accountEmail = me?.email ?? storedUser?.email;
  const accountName = me?.full_name || storedUser?.fullName || accountEmail?.split("@")[0] || "Your account";
  const accountInitials =
    accountName.split(/\s+/).filter(Boolean).map((part) => part[0]).join("").slice(0, 2).toUpperCase() || "?";
  const { sidebarOpen, sidebarCollapsed, toggleSidebarCollapse, setSidebarOpen } =
    useAppStore();

  // Remember collapsed/expanded across reloads. The store stays the source the
  // rest of the shell reads; this only restores it and saves its changes.
  const [savedCollapsed, setSavedCollapsed] = usePersistedState("orion:sidebar-collapsed", false);
  useEffect(() => {
    if (useAppStore.getState().sidebarCollapsed !== savedCollapsed) {
      useAppStore.setState({ sidebarCollapsed: savedCollapsed });
    }
  }, [savedCollapsed]);
  useEffect(
    () =>
      useAppStore.subscribe((state, prev) => {
        if (state.sidebarCollapsed !== prev.sidebarCollapsed) setSavedCollapsed(state.sidebarCollapsed);
      }),
    [setSavedCollapsed],
  );

  const [toolsOpen, setToolsOpen] = useState(() =>
    secondaryNavItems.some(
      (i) => pathname === i.href || pathname.startsWith(`${i.href}/`)
    )
  );
  const beltActive = dataBeltNavItems.some(
    (i) => pathname === i.href || pathname.startsWith(`${i.href}/`)
  );
  // Derived rather than synced: the group follows the route by default, and a
  // manual toggle overrides it only for the page you toggled it on. Mirroring
  // route state into an effect would re-render twice and trip
  // react-hooks/set-state-in-effect.
  const [beltOverride, setBeltOverride] = useState<{
    path: string;
    open: boolean;
  } | null>(null);
  const beltOpen =
    beltOverride?.path === pathname ? beltOverride.open : beltActive;

  const plan = useSubscriptionStore((s) => s.plan);
  const dismissed = useSubscriptionStore((s) => s.upgradeCardDismissed);
  const hydrated = useSubscriptionStore((s) => s.hydrated);
  const hydrateSubscription = useSubscriptionStore((s) => s.hydrate);
  const dismissUpgradeCard = useSubscriptionStore((s) => s.dismissUpgradeCard);

  // The dismissal lives in localStorage, which cannot be read while rendering
  // on the server. Read it after mount so the markup matches on both sides.
  useEffect(() => {
    hydrateSubscription();
  }, [hydrateSubscription]);

  // Subscribers never see the prompt at all. Before hydration we render the
  // collapsed pill, which is the quieter of the two states to get wrong.
  const showUpgrade = !isSubscribed(plan);
  const showUpgradeCard = showUpgrade && hydrated && !dismissed;
  const showUpgradePill = showUpgrade && (!hydrated || dismissed);

  const close = () => setSidebarOpen(false);
  // Icon-only only on desktop; the open mobile drawer always shows labels.
  const iconOnly = sidebarCollapsed && !sidebarOpen;

  // Mobile drawer: close on navigation and Escape, and stop the page behind it scrolling.
  useEffect(() => {
    useAppStore.getState().setSidebarOpen(false);
  }, [pathname]);
  useEffect(() => {
    if (!sidebarOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") useAppStore.getState().setSidebarOpen(false);
    };
    window.addEventListener("keydown", onKey);
    const mobile = window.matchMedia("(max-width: 1023px)").matches;
    const previous = document.body.style.overflow;
    if (mobile) document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [sidebarOpen]);

  return (
    <>
      <aside
        id="orion-sidebar"
        aria-label="Main navigation"
        className={cn(
          "orion-dashboard-sidebar relative z-40 flex h-full shrink-0 flex-col border-r border-sidebar-border bg-sidebar backdrop-blur-2xl transition-[width,transform] duration-300 ease-out",
          "max-lg:fixed max-lg:inset-y-0 max-lg:left-0 lg:translate-x-0",
          // On phones and tablets it is a full drawer, whatever the desktop collapse setting.
          "max-lg:w-[min(18rem,85vw)] max-lg:shadow-floating",
          sidebarCollapsed ? "lg:w-[76px]" : "lg:w-[228px]",
          sidebarOpen ? "translate-x-0" : "-translate-x-[110%]"
        )}
      >
        <div
          className={cn(
            "flex h-[68px] shrink-0 items-center px-4",
            iconOnly && "justify-center px-0"
          )}
        >
          {/* The logo is the way home: ORION's dashboard. */}
          <Link
            href="/dashboard"
            title="ORION dashboard"
            aria-label="ORION dashboard"
            className="rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <OrionLogo showWordmark={!iconOnly} />
          </Link>
        </div>

        <nav className="min-h-0 flex-1 overflow-y-auto px-3 pb-2">
          <ul className="flex flex-col gap-1">
            {mainItems.map((item) => (
              <li key={item.href}>
                <NavLink item={item} collapsed={iconOnly} onNavigate={close} />
              </li>
            ))}
          </ul>

          <div className="my-3 h-px bg-sidebar-border" />

          {/* Workspace tooling is collapsed by default so the ten primary CRM
              destinations fit without scrolling on a 900px-tall window. It
              auto-opens when one of its routes is active. */}
          {iconOnly ? (
            <ul className="flex flex-col gap-1">
              {toolItems.map((item) => (
                <li key={item.href}>
                  <NavLink item={item} collapsed onNavigate={close} />
                </li>
              ))}
            </ul>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setToolsOpen((v) => !v)}
                aria-expanded={toolsOpen}
                className="flex w-full items-center gap-1 px-3 py-1 text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground/70 transition hover:text-foreground"
              >
                Workspace
                <ChevronDown
                  className={cn(
                    "ml-auto h-3.5 w-3.5 transition-transform duration-200",
                    !toolsOpen && "-rotate-90"
                  )}
                />
              </button>
              {toolsOpen && (
                <ul className="mt-1 flex flex-col gap-1">
                  {toolItems.map((item) => (
                    <li key={item.href}>
                      <NavLink item={item} collapsed={false} onNavigate={close} />
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
          {can(DATA_BELT_NEEDS) ? <>
          <div className="my-3 h-px bg-sidebar-border" />

          {/* Data Belt — the data platform group. Collapsed by default:
              fourteen entries would bury the CRM destinations above it. */}
          {iconOnly ? (
            <ul className="flex flex-col gap-1">
              {dataBeltNavItems.map((item) => (
                <li key={item.href}>
                  <NavLink item={item} collapsed onNavigate={close} />
                </li>
              ))}
            </ul>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setBeltOverride({ path: pathname, open: !beltOpen })}
                aria-expanded={beltOpen}
                className={cn(
                  "flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-medium transition",
                  beltActive
                    ? "orion-nav-active"
                    : "text-sidebar-foreground hover:bg-foreground/[0.06] hover:text-foreground"
                )}
              >
                <Database className="h-[18px] w-[18px] shrink-0" />
                Data Belt
                <span className="rounded-full bg-primary/15 px-1.5 py-0.5 text-xs font-bold text-primary">
                  NEW
                </span>
                <ChevronDown
                  className={cn(
                    "ml-auto h-3.5 w-3.5 shrink-0 transition-transform duration-200",
                    !beltOpen && "-rotate-90"
                  )}
                />
              </button>
              {beltOpen && (
                /* Children hang off a rail so the group reads as one branch
                   rather than fifteen more top-level destinations. */
                <ul className="mt-1 flex flex-col gap-0.5 border-l border-sidebar-border pl-2.5 ml-4">
                  {dataBeltNavItems.map((item) => (
                    <li key={item.href}>
                      <NavLink
                        item={item}
                        collapsed={false}
                        onNavigate={close}
                        nested
                      />
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
          </> : null}
        </nav>


        <div className="shrink-0 px-3 pb-3">
          {/* Plan and billing belong to the Owner. */}
          {level >= OWNER ? <div className="mb-2"><PlanBadge compact={iconOnly} /></div> : null}
          {/* Your account: name, email, password and sign-in, all in ORION settings. */}
          <Link
            href="/settings"
            title="Your account settings"
            className={cn(
              "flex w-full items-center gap-2.5 rounded-xl border border-border bg-foreground/[0.04] p-2 text-left transition hover:bg-foreground/[0.08]",
              iconOnly && "justify-center p-2"
            )}
          >
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-primary/25 bg-primary/10 text-xs font-semibold text-primary">
              {accountInitials}
            </span>
            {!iconOnly && (
              <>
                <span className="min-w-0 flex-1 leading-tight">
                  <span className="block truncate text-sm font-medium text-foreground">{accountName}</span>
                  <span className="block truncate text-xs text-muted-foreground">{accountEmail ?? "Your account"}</span>
                </span>
                <ChevronDown className="h-4 w-4 shrink-0 -rotate-90 text-muted-foreground" />
              </>
            )}
          </Link>

          <div className="mt-2 flex items-center justify-between gap-2">
            {!iconOnly && (
              <p className="truncate pl-1 text-xs text-muted-foreground/70">
                © 2026 AakaarIO
              </p>
            )}
            <button
              type="button"
              onClick={toggleSidebarCollapse}
              aria-label={iconOnly ? "Expand sidebar" : "Collapse sidebar"}
              className={cn(
                "grid h-7 w-7 shrink-0 place-items-center rounded-lg text-muted-foreground transition hover:bg-foreground/[0.08] hover:text-foreground max-lg:hidden",
                iconOnly && "mx-auto"
              )}
            >
              {iconOnly ? (
                <ChevronRight className="h-4 w-4" />
              ) : (
                <ChevronLeft className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>
      </aside>

      {sidebarOpen && (
        <button
          className="fixed inset-0 z-30 bg-black/60 backdrop-blur-sm lg:hidden"
          aria-label="Close navigation"
          onClick={close}
        />
      )}
    </>
  );
}
