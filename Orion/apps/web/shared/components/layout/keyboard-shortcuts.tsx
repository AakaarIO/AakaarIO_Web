"use client";

import { X } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

/**
 * App-wide keyboard shortcuts and the `?` help sheet.
 *
 * List pages opt in without any wiring: `n` clicks the page's "New …"/"Add …"
 * button (or any element marked data-shortcut="new"), `/` focuses its search
 * box (or the element marked data-shortcut="search").
 */

const GO_TO: Record<string, { href: string; label: string }> = {
  l: { href: "/leads", label: "Leads" },
  d: { href: "/deals", label: "Deals" },
  t: { href: "/tasks", label: "Tasks" },
  c: { href: "/calendar", label: "Calendar" },
};

export const SHORTCUTS: { keys: string[]; label: string }[] = [
  ...Object.entries(GO_TO).map(([key, { label }]) => ({ keys: ["g", key], label: `Go to ${label}` })),
  { keys: ["n"], label: "New item on a list page" },
  { keys: ["/"], label: "Search this page" },
  { keys: ["Ctrl / ⌘ + K"], label: "Open the command palette" },
  { keys: ["?"], label: "Show these shortcuts" },
  { keys: ["Esc"], label: "Close a dialog or menu" },
];

const PENDING_NEW = "orion:pending-new";

function isTyping(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
}

/** A modal (palette, dialog, sheet) is open: page shortcuts stay quiet. */
function modalOpen() {
  return Boolean(document.querySelector('[role="dialog"], [role="alertdialog"], [cmdk-root]'));
}

function findNewButton(): HTMLElement | null {
  const main = document.querySelector("main") ?? document.body;
  const marked = main.querySelector<HTMLElement>('[data-shortcut="new"]');
  if (marked) return marked;
  return (
    [...main.querySelectorAll<HTMLElement>("button, a")].find(
      (el) => !el.hasAttribute("disabled") && /^\+?\s*(new|add)\b/i.test(el.textContent?.trim() ?? ""),
    ) ?? null
  );
}

function focusSearch() {
  const main = document.querySelector("main") ?? document.body;
  const input = main.querySelector<HTMLInputElement>(
    '[data-shortcut="search"], input[type="search"], input[placeholder^="Search" i], input[aria-label^="Search" i]',
  );
  if (!input) return false;
  input.focus();
  input.select?.();
  return true;
}

/** Open a list page and start a new item there (used by the command palette). */
export function startNewItem(href: string, router: ReturnType<typeof useRouter>, pathname: string) {
  if (pathname === href) {
    findNewButton()?.click();
    return;
  }
  sessionStorage.setItem(PENDING_NEW, href);
  router.push(href);
}

export function KeyboardShortcuts({ children }: { children?: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [helpOpen, setHelpOpen] = useState(false);
  const leader = useRef<number | null>(null);

  // finish a "new item" request once the target page has rendered its button
  useEffect(() => {
    if (sessionStorage.getItem(PENDING_NEW) !== pathname) return;
    sessionStorage.removeItem(PENDING_NEW);
    let tries = 0;
    const timer = window.setInterval(() => {
      const button = findNewButton();
      if (button || ++tries > 30) {
        window.clearInterval(timer);
        button?.click();
      }
    }, 100);
    return () => window.clearInterval(timer);
  }, [pathname]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if (isTyping(event.target)) return;
      const key = event.key;

      if (leader.current !== null) {
        window.clearTimeout(leader.current);
        leader.current = null;
        const target = GO_TO[key.toLowerCase()];
        if (target) {
          event.preventDefault();
          router.push(target.href);
        }
        return;
      }
      if (key === "?") {
        event.preventDefault();
        setHelpOpen((open) => !open);
        return;
      }
      if (modalOpen()) return;
      if (key === "g") {
        leader.current = window.setTimeout(() => (leader.current = null), 1200);
      } else if (key === "n") {
        const button = findNewButton();
        if (button) {
          event.preventDefault();
          button.click();
        }
      } else if (key === "/") {
        if (focusSearch()) event.preventDefault();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router]);

  return (
    <>
      {children}
      {helpOpen ? <ShortcutHelp onClose={() => setHelpOpen(false)} /> : null}
    </>
  );
}

function ShortcutHelp({ onClose }: { onClose: () => void }) {
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[60] grid place-items-center p-4">
      <div className="absolute inset-0 bg-surface-overlay backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="relative w-full max-w-md rounded-xl border border-border bg-card p-5 shadow-floating">
        <div className="flex items-center justify-between">
          <h2 id={titleId} className="text-sm font-semibold text-foreground">Keyboard shortcuts</h2>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close" className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground">
            <X className="h-4 w-4" />
          </button>
        </div>
        <ul className="mt-4 divide-y divide-border">
          {SHORTCUTS.map((shortcut) => (
            <li key={shortcut.label} className="flex items-center justify-between gap-4 py-2 text-xs">
              <span className="text-foreground">{shortcut.label}</span>
              <span className="flex items-center gap-1 text-muted-foreground">
                {shortcut.keys.map((k, i) => (
                  <span key={k} className="flex items-center gap-1">
                    {i > 0 ? <span>then</span> : null}
                    <kbd className="min-w-6 rounded border border-border bg-foreground/[0.04] px-1.5 py-0.5 text-center font-mono text-xs text-foreground">{k}</kbd>
                  </span>
                ))}
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-muted-foreground">Shortcuts pause while you type in a field.</p>
      </div>
    </div>
  );
}
