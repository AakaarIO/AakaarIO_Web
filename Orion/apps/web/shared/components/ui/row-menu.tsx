"use client";

import { type ReactNode, useEffect, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { EllipsisVertical } from "lucide-react";
import { cn } from "@/shared/lib/utils";

/**
 * The ⋮ on a table row and the menu it opens.
 *
 * The menu is drawn on the page, not inside the row, so nothing in the table
 * can cover it: not the rows under it, not the table's footer, not a card
 * that clips its contents. It hangs from its button, opens upward when there
 * is no room below, stays inside the window, and closes on Escape, on a click
 * anywhere else, and when the page scrolls (it would otherwise drift away
 * from its row).
 */
export function RowMenu({
  label,
  open,
  onOpenChange,
  width = 176,
  children,
}: {
  /** What the button is for, such as "Actions for Asha Rao". */
  label: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Menu width in pixels. */
  width?: number;
  /** The menu's items: buttons or links. */
  children: ReactNode;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  // Placed by writing straight to the node once it is measured: the app is
  // drawn zoomed, so the button's on-screen box is divided back to CSS pixels.
  useLayoutEffect(() => {
    const button = trigger.current;
    const box = menu.current;
    if (!open || !button || !box) return;
    const zoom = Number.parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
    const rect = button.getBoundingClientRect();
    const viewW = window.innerWidth / zoom;
    const viewH = window.innerHeight / zoom;
    const height = box.offsetHeight;
    const below = rect.bottom / zoom + 4;
    const top = below + height > viewH - 8 ? Math.max(8, rect.top / zoom - 4 - height) : below;
    const left = Math.max(8, Math.min(viewW - width - 8, rect.right / zoom - width));
    box.style.top = `${top}px`;
    box.style.left = `${left}px`;
    box.style.visibility = "visible";
    (box.querySelector("button, a") as HTMLElement | null)?.focus({ preventScroll: true });
  }, [open, width]);

  useEffect(() => {
    if (!open) return;
    const close = () => onOpenChange(false);
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      close();
      trigger.current?.focus();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [open, onOpenChange]);

  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => onOpenChange(!open)}
        className={cn(
          "grid h-9 w-9 place-items-center rounded-lg text-muted-foreground transition hover:bg-foreground/[0.07] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50",
          open && "bg-foreground/[0.07] text-foreground",
        )}
      >
        <EllipsisVertical className="h-4 w-4" />
      </button>
      {open
        ? createPortal(
            <>
              <button type="button" aria-label="Close menu" tabIndex={-1} onClick={() => onOpenChange(false)} className="fixed inset-0 z-[60] cursor-default" />
              <div
                ref={menu}
                role="menu"
                aria-label={label}
                // Hidden until it is placed, so it never flashes in the corner first.
                style={{ width, top: 0, left: 0, visibility: "hidden" }}
                className="fixed z-[61] rounded-xl border border-border bg-popover p-1 text-left shadow-floating"
              >
                {children}
              </div>
            </>,
            document.body,
          )
        : null}
    </>
  );
}

/** One line of a `RowMenu`. */
export function RowMenuItem({
  onSelect,
  danger,
  disabled,
  children,
}: {
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onSelect}
      className={cn(
        "block w-full rounded-lg px-3 py-2 text-left text-sm outline-none transition disabled:opacity-40",
        danger ? "text-destructive hover:bg-destructive/10 focus-visible:bg-destructive/10" : "text-foreground hover:bg-foreground/[0.06] focus-visible:bg-foreground/[0.06]",
      )}
    >
      {children}
    </button>
  );
}
