import { create } from "zustand";

export type PlanId = "free" | "pro" | "scale";

/**
 * Subscription state.
 *
 * There is no auth or billing backend yet, so the plan lives client side and
 * defaults to `free` — i.e. every visitor is treated as a non-subscriber until
 * something says otherwise. That is the conservative default: showing the
 * upgrade prompt to a paying customer is worse than briefly showing it to
 * someone whose plan has not loaded.
 *
 * `upgradeCardDismissed` is what makes the sidebar prompt appear once. It is
 * persisted so it survives a reload; the plan is not, because a fake plan
 * surviving reloads would be confusing while the real one is unbuilt.
 */

const DISMISS_KEY = "orion-upgrade-card-dismissed";

function readDismissed(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(DISMISS_KEY) === "1";
  } catch {
    // Private mode / blocked storage: fall back to showing the card.
    return false;
  }
}

function writeDismissed(value: boolean) {
  if (typeof window === "undefined") return;
  try {
    if (value) window.localStorage.setItem(DISMISS_KEY, "1");
    else window.localStorage.removeItem(DISMISS_KEY);
  } catch {
    // Nothing to do — the state still holds for this session.
  }
}

interface SubscriptionState {
  plan: PlanId;
  /** True once the user collapses the sidebar upgrade prompt. */
  upgradeCardDismissed: boolean;
  /** False until the persisted value has been read on the client. */
  hydrated: boolean;
  setPlan: (plan: PlanId) => void;
  dismissUpgradeCard: () => void;
  restoreUpgradeCard: () => void;
  hydrate: () => void;
}

export const useSubscriptionStore = create<SubscriptionState>((set) => ({
  plan: "free",
  upgradeCardDismissed: false,
  hydrated: false,
  setPlan: (plan) => {
    // Subscribing removes the prompt entirely, so clear the dismissal too:
    // downgrading later should show it again rather than stay silently hidden.
    if (plan !== "free") writeDismissed(false);
    set(plan !== "free" ? { plan, upgradeCardDismissed: false } : { plan });
  },
  dismissUpgradeCard: () => {
    writeDismissed(true);
    set({ upgradeCardDismissed: true });
  },
  restoreUpgradeCard: () => {
    writeDismissed(false);
    set({ upgradeCardDismissed: false });
  },
  hydrate: () => set({ upgradeCardDismissed: readDismissed(), hydrated: true }),
}));

/** Anything other than free counts as subscribed. */
export function isSubscribed(plan: PlanId) {
  return plan !== "free";
}
