"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Bell, MailCheck, X } from "lucide-react";
import { useAppStore } from "@/store/app-store";
import { Button } from "@/shared/components/ui/button";
import { NoteRow } from "@/features/notifications/components/note-row";
import { useInbox, useMarkRead, type Note } from "@/features/people/api";

/** The bell's side panel: your latest notifications, live. */
export function NotificationPanel() {
  const { notificationPanelOpen, setNotificationPanelOpen } = useAppStore();
  const router = useRouter();
  const inbox = useInbox({ limit: 20 });
  const markRead = useMarkRead();

  useEffect(() => {
    if (!notificationPanelOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setNotificationPanelOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [notificationPanelOpen, setNotificationPanelOpen]);

  if (!notificationPanelOpen) return null;

  const items = inbox.data?.items ?? [];
  const unread = inbox.data?.unread ?? 0;

  function open(note: Note) {
    if (!note.read) markRead.mutate({ ids: [note.id] });
    if (note.link) {
      setNotificationPanelOpen(false);
      router.push(note.link);
    }
  }

  return (
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-md" onClick={() => setNotificationPanelOpen(false)} />
      <div
        role="dialog"
        aria-label="Notifications"
        className="neon-panel absolute bottom-3 right-3 top-3 flex w-[400px] max-w-[calc(100vw-24px)] flex-col overflow-hidden rounded-[26px] shadow-floating"
      >
        <div className="flex h-16 items-center justify-between border-b border-white/10 px-5">
          <div>
            <h2 className="text-sm font-semibold">Notifications</h2>
            <p className="text-xs text-muted-foreground">{unread ? `${unread} unread` : "You're all caught up"}</p>
          </div>
          <div className="flex gap-1">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Mark all notifications read"
              disabled={!unread || markRead.isPending}
              onClick={() => markRead.mutate({ all: true })}
            >
              <MailCheck className="h-4 w-4" />
            </Button>
            <Button variant="ghost" size="icon-sm" aria-label="Close notifications" onClick={() => setNotificationPanelOpen(false)}>
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>
        <div className="flex-1 space-y-1.5 overflow-y-auto p-3">
          {inbox.isLoading ? (
            <p className="p-4 text-sm text-muted-foreground">Loading…</p>
          ) : items.length === 0 ? (
            <div className="grid place-items-center gap-2 p-10 text-center">
              <Bell className="h-6 w-6 text-muted-foreground" />
              <p className="text-sm font-medium">Nothing new</p>
              <p className="text-xs text-muted-foreground">Tasks, leave, meetings and attendance updates show up here.</p>
            </div>
          ) : (
            items.map((note) => <NoteRow key={note.id} note={note} onOpen={open} compact />)
          )}
        </div>
        <div className="border-t border-white/10 p-3">
          <Button
            variant="outline"
            className="w-full"
            onClick={() => {
              setNotificationPanelOpen(false);
              router.push("/notifications");
            }}
          >
            See all notifications
          </Button>
        </div>
      </div>
    </div>
  );
}
