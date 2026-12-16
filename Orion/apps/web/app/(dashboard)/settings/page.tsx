"use client";

import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useTheme } from "next-themes";
import { ACCENT_EVENT, DEFAULT_ACCENT, savedAccent, setAccent } from "@/shared/lib/accent";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/shared/components/ui/card";
import {
  User,
  Bell,
  Palette,
  Shield,
  Globe,
  Keyboard,
  Moon,
  Sun,
  Monitor,
  Check,
} from "lucide-react";
import { cn } from "@/shared/lib/utils";
import { ProfileCard } from "@/features/settings/components/profile-card";
import { SecurityCard } from "@/features/settings/components/security-card";
import { WorkspaceProfileCard } from "@/features/settings/components/workspace-profile-card";
import { SHORTCUTS } from "@/shared/components/layout/keyboard-shortcuts";
import { EmptyState } from "@/shared/components/ui/empty-state";
import { usePersistedState } from "@/shared/hooks/use-persisted-state";

const tabs = [
  { id: "profile", label: "Profile", icon: User },
  { id: "appearance", label: "Appearance", icon: Palette },
  { id: "notifications", label: "Notifications", icon: Bell },
  { id: "security", label: "Security", icon: Shield },
  { id: "language", label: "Language", icon: Globe },
  { id: "shortcuts", label: "Shortcuts", icon: Keyboard },
];

const themes = [
  { id: "dark", label: "Dark", icon: Moon },
  { id: "light", label: "Light", icon: Sun },
  { id: "system", label: "System", icon: Monitor },
];

const accentColors = [
  { id: "ORION orange", color: DEFAULT_ACCENT },
  { id: "indigo", color: "#6366f1" },
  { id: "violet", color: "#8b5cf6" },
  { id: "blue", color: "#3b82f6" },
  { id: "cyan", color: "#06b6d4" },
  { id: "green", color: "#22c55e" },
  { id: "amber", color: "#f59e0b" },
  { id: "rose", color: "#f43f5e" },
];

/** The accent in use right now (saved in this browser, shared with AakaarIO). */
function useAccent(): [string, (color: string) => void] {
  const color = useSyncExternalStore(
    (onChange) => {
      window.addEventListener("storage", onChange);
      window.addEventListener(ACCENT_EVENT, onChange);
      return () => {
        window.removeEventListener("storage", onChange);
        window.removeEventListener(ACCENT_EVENT, onChange);
      };
    },
    savedAccent,
    () => DEFAULT_ACCENT,
  );
  return [color, setAccent];
}

const notificationSettings = [
  { label: "Email notifications", description: "Receive email updates", enabled: true },
  { label: "Push notifications", description: "Browser push alerts", enabled: true },
  { label: "Task reminders", description: "Get notified before deadlines", enabled: true },
  { label: "Weekly digest", description: "Summary of your week", enabled: false },
  { label: "Marketing emails", description: "Product updates and tips", enabled: false },
];

export default function SettingsPage() {
  const [activeTab, setActiveTab] = useState("profile");
  // Links can open a tab directly: /settings?tab=security
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("tab");
    if (wanted && tabs.some((tab) => tab.id === wanted)) queueMicrotask(() => setActiveTab(wanted));
  }, []);
  // remembered on this device; each change is saved the moment it's made
  const { theme: chosenTheme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(() => () => {}, () => true, () => false);
  const selectedTheme = mounted ? chosenTheme ?? "dark" : "dark";
  const [selectedAccent, setSelectedAccent] = useAccent();
  const [notify, setNotify] = usePersistedState<Record<string, boolean>>(
    "orion:settings:notifications",
    Object.fromEntries(notificationSettings.map((n) => [n.label, n.enabled])),
  );

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold tracking-tight">Settings</h2>
        <p className="text-sm text-muted-foreground">
          Manage your account and preferences
        </p>
      </div>

      <LayoutGroup id="settings-tabs">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="flex gap-2 overflow-x-auto rounded-2xl border border-border/60 bg-card/40 p-1 lg:col-span-3 lg:flex-col lg:overflow-visible">
            {tabs.map((tab) => {
              const isActive = activeTab === tab.id;

              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    "relative flex shrink-0 items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium outline-none transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background active:scale-[0.99] lg:w-full",
                    isActive
                      ? "text-primary"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {isActive && (
                    <motion.span
                      layoutId="settings-active-tab"
                      className="pointer-events-none absolute inset-0 rounded-xl bg-primary/10 shadow-glow"
                      transition={{ type: "spring", stiffness: 460, damping: 36 }}
                    />
                  )}
                  <tab.icon className="relative z-10 h-4 w-4" />
                  <span className="relative z-10 whitespace-nowrap">{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="min-w-0 lg:col-span-9">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={activeTab}
                initial={{ opacity: 0, y: 8, filter: "blur(4px)" }}
                animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                exit={{ opacity: 0, y: -6, filter: "blur(4px)" }}
                transition={{ duration: 0.18, ease: "easeOut" }}
                className="space-y-6"
              >
                {activeTab === "profile" && (
                  <>
                    <ProfileCard />
                    <WorkspaceProfileCard />
                  </>
                )}

                {activeTab === "appearance" && (
                  <>
                    <Card>
                      <CardHeader>
                        <CardTitle>Theme</CardTitle>
                        <CardDescription>Dark, light, or follow your device. Saved in this browser.</CardDescription>
                      </CardHeader>
                      <CardContent>
                        <div className="grid gap-3 sm:grid-cols-3">
                          {themes.map((theme) => (
                            <button
                              key={theme.id}
                              type="button"
                              onClick={() => setTheme(theme.id)}
                              aria-pressed={selectedTheme === theme.id}
                              className={cn(
                                "flex flex-col items-center gap-2 rounded-xl border p-4 transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                selectedTheme === theme.id
                                  ? "border-primary bg-primary/5 shadow-glow"
                                  : "border-border hover:border-primary/30"
                              )}
                            >
                              <theme.icon className="h-5 w-5" />
                              <span className="text-sm font-medium">{theme.label}</span>
                            </button>
                          ))}
                        </div>
                      </CardContent>
                    </Card>

                    <Card>
                      <CardHeader>
                        <CardTitle>Accent Color</CardTitle>
                        <CardDescription>Colours buttons, highlights and charts across ORION. Also used by AakaarIO on this site.</CardDescription>
                      </CardHeader>
                      <CardContent>
                        <div className="flex flex-wrap gap-3">
                          {accentColors.map((accent) => (
                            <button
                              key={accent.id}
                              type="button"
                              aria-label={`Use ${accent.id} accent color`}
                              aria-pressed={selectedAccent === accent.color}
                              title={accent.id[0].toUpperCase() + accent.id.slice(1)}
                              onClick={() => setSelectedAccent(accent.color)}
                              className={cn(
                                "flex h-10 w-10 items-center justify-center rounded-full transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                                selectedAccent === accent.color && "ring-2 ring-offset-2 ring-offset-background"
                              )}
                              style={{
                                backgroundColor: accent.color,
                                boxShadow: selectedAccent === accent.color
                                  ? `0 0 0 2px var(--color-background), 0 0 0 4px ${accent.color}`
                                  : undefined,
                              }}
                            >
                              {selectedAccent === accent.color && <Check className="h-4 w-4 text-white" />}
                            </button>
                          ))}
                        </div>
                      </CardContent>
                    </Card>
                  </>
                )}

                {activeTab === "notifications" && (
                  <Card>
                    <CardHeader>
                      <CardTitle>Notifications</CardTitle>
                      <CardDescription>Choose what you want to be notified about. Changes save as you go.</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      {notificationSettings.map((setting) => (
                        <div
                          key={setting.label}
                          className="flex items-center justify-between rounded-lg border border-border p-4"
                        >
                          <div>
                            <p className="text-sm font-medium">{setting.label}</p>
                            <p className="text-xs text-muted-foreground">{setting.description}</p>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={notify[setting.label] ?? setting.enabled}
                            aria-label={setting.label}
                            onClick={() => setNotify((current) => ({ ...current, [setting.label]: !(current[setting.label] ?? setting.enabled) }))}
                            className={cn(
                              "flex h-6 w-11 cursor-pointer items-center rounded-full px-0.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                              (notify[setting.label] ?? setting.enabled) ? "bg-primary" : "bg-muted"
                            )}
                          >
                            <span
                              className={cn(
                                "h-5 w-5 rounded-full bg-white transition-transform",
                                (notify[setting.label] ?? setting.enabled) && "translate-x-5"
                              )}
                            />
                          </button>
                        </div>
                      ))}
                    </CardContent>
                  </Card>
                )}

                {activeTab === "shortcuts" && (
                  <Card>
                    <CardHeader>
                      <CardTitle>Keyboard shortcuts</CardTitle>
                      <CardDescription>Press ? anywhere to see these.</CardDescription>
                    </CardHeader>
                    <CardContent>
                      <ul className="divide-y divide-border">
                        {SHORTCUTS.map((shortcut) => (
                          <li key={shortcut.label} className="flex items-center justify-between gap-4 py-2.5 text-sm">
                            <span>{shortcut.label}</span>
                            <span className="flex gap-1">
                              {shortcut.keys.map((k) => (
                                <kbd key={k} className="rounded border border-border bg-foreground/[0.04] px-1.5 py-0.5 font-mono text-xs">{k}</kbd>
                              ))}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </CardContent>
                  </Card>
                )}

                {activeTab === "security" && <SecurityCard />}

                {activeTab === "language" && (
                  <EmptyState
                    icon={Globe}
                    title="Orion is in English for now"
                    description="More languages are on the way. Your date and number formats follow your browser."
                    action={{ label: "Back to profile", icon: User, onClick: () => setActiveTab("profile") }}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </LayoutGroup>
    </div>
  );
}
