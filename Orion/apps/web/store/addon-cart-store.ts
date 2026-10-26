import { create } from "zustand";

/**
 * The ORION add-on cart (billing id → quantity), shared by the add-on cards
 * and the price estimator on the Plans page. Kept in this browser; checkout
 * hands it to AakaarIO billing, which prices and validates it again.
 */

const KEY = "orion:addon-cart";
export type Cart = Record<string, number>;

function read(): Cart {
  if (typeof window === "undefined") return {};
  try {
    const v = JSON.parse(window.localStorage.getItem(KEY) || "{}");
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

function write(cart: Cart) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(cart));
  } catch {
    // storage blocked: the cart still works for this visit
  }
}

interface CartState {
  cart: Cart;
  hydrated: boolean;
  hydrate: () => void;
  /** replace the whole cart (or update it from the current one) */
  set: (next: Cart | ((cart: Cart) => Cart)) => void;
  /** the cart drawer */
  open: boolean;
  setOpen: (open: boolean) => void;
}

export const useAddonCart = create<CartState>((set, get) => ({
  cart: {},
  hydrated: false,
  hydrate: () => {
    if (!get().hydrated) set({ cart: read(), hydrated: true });
  },
  set: (next) => {
    const cart = typeof next === "function" ? next(get().cart) : next;
    write(cart);
    set({ cart });
  },
  open: false,
  setOpen: (open) => set({ open }),
}));
