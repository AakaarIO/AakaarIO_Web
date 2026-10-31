"use client";

/**
 * ORION add-ons with a cart. Cards add add-ons (with quantity for packs and
 * connectors); the cart totals them and "Review & pay" hands the cart to
 * AakaarIO checkout — /pricing?cart=nova_pro:1,wf_10:2#addons — where it is
 * priced, validated and paid (Razorpay). ORION is billed through AakaarIO.
 *
 * What each ORION plan may buy follows the ORION pricing sheet; the AakaarIO
 * server enforces the same rule (billing/checkout.py), so this is display only.
 */

import { ArrowUpRight, Check, Minus, Plus, ShoppingCart, Trash2, X } from "lucide-react";
import { useEffect, useMemo } from "react";

import { ADDON_PRICE, ESTIMATOR, ORION_ADDONS, inr, type OrionAddon, type OrionPlanId } from "@/features/plan/orion-pricing";
import { aakaarioUrl } from "@/shared/lib/aakaario";
import { cn } from "@/shared/lib/utils";
import { useAddonCart } from "@/store/addon-cart-store";

// What each ORION plan already includes (sheet: "Basic (included in Pro)").
const INCLUDED: Record<OrionPlanId, string[]> = { orion_basic: [], orion_pro: ["nova_pro", "intel_pro"] };

export const addonById = Object.fromEntries(ORION_ADDONS.filter((a) => !a.via).map((a) => [a.id, a])) as Record<string, OrionAddon>;
const byId = addonById;
export const planLabel = (p: OrionPlanId) => (p === "orion_pro" ? "ORION Pro" : "ORION Basic");

/** Can a workspace on `current` buy this add-on (ORION pricing sheet)? Display only — the server decides. */
export function addonStatus(a: OrionAddon, current: OrionPlanId | null): { ok: boolean; text?: string } {
  if (a.quote) return { ok: false, text: "Priced after scoping" };
  if (!current) return { ok: true };
  const key = a.via ?? a.id;
  if (INCLUDED[current].includes(key)) return { ok: false, text: `Included in ${planLabel(current)}` };
  if (!a.plans.includes(current === "orion_pro" ? "Pro" : "Basic")) return { ok: false, text: `For ${a.plans.map((x) => `ORION ${x}`).join(" or ")}` };
  return { ok: true };
}

function Qty({ value, max, label, onChange }: { value: number; max: number; label: string; onChange: (n: number) => void }) {
  return (
    <span className="flex items-center gap-1">
      <button type="button" aria-label={`Fewer: ${label}`} onClick={() => onChange(value - 1)}
        className="grid h-7 w-7 place-items-center rounded-md border border-border text-foreground transition hover:bg-foreground/[0.06]">
        <Minus className="h-3.5 w-3.5" />
      </button>
      <span className="w-7 text-center text-[12.5px] font-semibold tabular-nums text-foreground" aria-live="polite">{value}</span>
      <button type="button" aria-label={`More: ${label}`} onClick={() => onChange(value + 1)} disabled={value >= max}
        className="grid h-7 w-7 place-items-center rounded-md border border-border text-foreground transition hover:bg-foreground/[0.06] disabled:opacity-40">
        <Plus className="h-3.5 w-3.5" />
      </button>
    </span>
  );
}

export function OrionAddonShop({ current }: { current: OrionPlanId | null }) {
  const { cart, set: setCart, open, setOpen, hydrate } = useAddonCart();

  // the cart survives a reload in this browser (read after mount)
  useEffect(() => {
    const t = setTimeout(hydrate, 0);
    return () => clearTimeout(t);
  }, [hydrate]);

  const status = (a: OrionAddon) => addonStatus(a, current);

  const setQty = (id: string, qty: number) =>
    setCart((c) => {
      const a = byId[id];
      const next = { ...c };
      if (qty <= 0) delete next[id];
      else next[id] = Math.min(a?.maxQty ?? 1, qty);
      return next;
    });

  const add = (a: OrionAddon) =>
    setCart((c) => {
      const id = a.via ?? a.id;
      const next = { ...c };
      if (a.tier) for (const k of Object.keys(next)) if (byId[k]?.tier === a.tier) delete next[k]; // one tier at a time
      next[id] = Math.min(byId[id]?.maxQty ?? 1, (next[id] ?? 0) + 1);
      return next;
    });

  const lines = useMemo(() => Object.entries(cart).filter(([id, q]) => byId[id] && q > 0), [cart]);
  const subtotal = lines.reduce((t, [id, q]) => t + (ADDON_PRICE[id] ?? 0) * q, 0);
  const count = lines.reduce((t, [, q]) => t + q, 0);
  const checkoutUrl = aakaarioUrl(`/pricing?cart=${encodeURIComponent(lines.map(([id, q]) => `${id}:${q}`).join(","))}#addons`);

  return (
    <section id="addons" aria-labelledby="addons-title" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="addons-title" className="text-[15px] font-semibold text-foreground">ORION add-ons</h2>
          <p className="mt-0.5 text-[11.5px] text-muted-foreground">
            Add what you need to the cart, then pay in AakaarIO billing.{current ? ` Shown for ${planLabel(current)}.` : ""}
          </p>
        </div>
        <button type="button" onClick={() => setOpen(true)} disabled={!count}
          className="flex h-9 items-center gap-2 rounded-lg border border-border px-3 text-[12px] font-semibold text-foreground transition hover:bg-foreground/[0.06] disabled:opacity-50">
          <ShoppingCart className="h-4 w-4" aria-hidden="true" /> Cart
          <span className="rounded-full bg-primary px-1.5 text-[10.5px] font-bold text-primary-foreground tabular-nums">{count}</span>
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {ORION_ADDONS.map((a) => {
          const st = status(a);
          const key = a.via ?? a.id;
          const inCart = !a.via && cart[key] > 0;
          return (
            <article key={a.id} className={cn("orion-panel flex flex-col p-4", inCart && "ring-1 ring-primary/50")}>
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-[13px] font-semibold text-foreground">{a.name}</h3>
                <span className="shrink-0 rounded-full border border-border px-2 py-0.5 text-[10px] text-muted-foreground">{a.group}</span>
              </div>
              <p className="mt-1.5 flex flex-wrap items-baseline gap-x-1.5">
                <span className="text-[16px] font-semibold text-foreground">{a.price}</span>
                <span className="text-[10.5px] text-muted-foreground">{a.billing}</span>
              </p>
              <p className="mt-1.5 flex-1 text-[11.5px] text-muted-foreground">{a.detail}</p>
              <p className="mt-2 text-[10.5px] text-muted-foreground">
                For: {a.plans.map((x) => `ORION ${x}`).join(", ")}
                {current && st.ok && <span className="ml-1.5 font-semibold text-primary">· for your plan</span>}
              </p>

              <div className="mt-3 flex min-h-8 items-center justify-between gap-2">
                {a.quote ? (
                  <a href={aakaarioUrl("/pricing#addons")} className="flex h-8 items-center gap-1.5 rounded-lg border border-border px-3 text-[11.5px] font-semibold text-foreground transition hover:bg-foreground/[0.06]">
                    Request a quote <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                ) : !st.ok ? (
                  <span className="text-[11px] font-medium text-muted-foreground">{st.text}</span>
                ) : inCart ? (
                  <>
                    <span className="flex items-center gap-1 text-[11.5px] font-semibold text-primary"><Check className="h-3.5 w-3.5" aria-hidden="true" /> In cart</span>
                    {a.maxQty > 1 ? (
                      <Qty value={cart[key]} max={a.maxQty} label={a.name} onChange={(n) => setQty(key, n)} />
                    ) : (
                      <button type="button" onClick={() => setQty(key, 0)} className="text-[11.5px] font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
                        Remove
                      </button>
                    )}
                  </>
                ) : (
                  <button type="button" onClick={() => add(a)} aria-label={`Add ${a.name} to cart`}
                    className="flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-[11.5px] font-semibold text-primary-foreground transition hover:brightness-110 active:scale-[0.98]">
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" /> {a.via ? "Add as standard connector" : "Add to cart"}
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {/* sticky summary while the cart has something in it */}
      {count > 0 && (
        <div className="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/40 bg-[#0d0d10]/95 px-4 py-3 shadow-[0_18px_50px_rgba(0,0,0,0.6)] backdrop-blur">
          <span className="text-[12.5px] text-foreground">
            <span className="font-semibold">{count} add-on{count === 1 ? "" : "s"}</span> · {inr(subtotal)} / month
            <span className="text-muted-foreground"> + GST {inr(subtotal * ESTIMATOR.gst)}</span>
          </span>
          <span className="flex items-center gap-2">
            <button type="button" onClick={() => setOpen(true)} className="h-9 rounded-lg border border-border px-3 text-[12px] font-semibold text-foreground transition hover:bg-foreground/[0.06]">
              View cart
            </button>
            <a href={checkoutUrl} className="flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-[12px] font-semibold text-primary-foreground transition hover:brightness-110">
              Review &amp; pay <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </span>
        </div>
      )}

      {/* the cart */}
      {open && (
        <div className="fixed inset-0 z-[200] flex justify-end bg-black/50" role="dialog" aria-modal="true" aria-labelledby="cart-title" onClick={() => setOpen(false)}>
          <aside className="flex h-full w-full max-w-[400px] flex-col border-l border-border bg-[#0b0b0e] p-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h2 id="cart-title" className="flex items-center gap-2 text-[15px] font-semibold text-foreground">
                <ShoppingCart className="h-4 w-4 text-primary" aria-hidden="true" /> Your cart
              </h2>
              <button type="button" aria-label="Close cart" onClick={() => setOpen(false)} className="grid h-8 w-8 place-items-center rounded-md text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground">
                <X className="h-4 w-4" />
              </button>
            </div>
            {lines.length === 0 ? (
              <p className="mt-6 text-[12px] text-muted-foreground">Your cart is empty.</p>
            ) : (
              <ul className="mt-4 flex flex-1 flex-col gap-3 overflow-y-auto">
                {lines.map(([id, q]) => {
                  const a = byId[id];
                  return (
                    <li key={id} className="rounded-lg border border-border p-3">
                      <div className="flex items-start justify-between gap-2">
                        <span>
                          <span className="block text-[12.5px] font-semibold text-foreground">{a.name}</span>
                          <span className="block text-[11px] text-muted-foreground">{a.price} · {a.billing}</span>
                        </span>
                        <button type="button" aria-label={`Remove ${a.name}`} onClick={() => setQty(id, 0)} className="text-muted-foreground hover:text-foreground">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                      <div className="mt-2 flex items-center justify-between">
                        {a.maxQty > 1 ? <Qty value={q} max={a.maxQty} label={a.name} onChange={(n) => setQty(id, n)} /> : <span className="text-[11px] text-muted-foreground">1</span>}
                        <span className="text-[12.5px] font-semibold tabular-nums text-foreground">{inr((ADDON_PRICE[id] ?? 0) * q)}</span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="mt-4 border-t border-border pt-4 text-[12px]">
              <div className="flex justify-between text-muted-foreground"><span>Subtotal / month</span><span className="tabular-nums">{inr(subtotal)}</span></div>
              <div className="flex justify-between text-muted-foreground"><span>GST 18%</span><span className="tabular-nums">{inr(subtotal * ESTIMATOR.gst)}</span></div>
              <div className="mt-1 flex justify-between text-[14px] font-semibold text-foreground"><span>Total / month</span><span className="tabular-nums">{inr(subtotal * (1 + ESTIMATOR.gst))}</span></div>
              <p className="mt-2 text-[10.5px] text-muted-foreground">Payment is taken in AakaarIO billing, which checks and prices the cart again before you pay.</p>
              <a href={lines.length ? checkoutUrl : undefined} aria-disabled={!lines.length}
                className={cn("mt-3 flex h-10 items-center justify-center gap-1.5 rounded-lg bg-primary text-[12.5px] font-semibold text-primary-foreground transition hover:brightness-110", !lines.length && "pointer-events-none opacity-50")}>
                Review &amp; pay in AakaarIO <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
              {lines.length > 0 && (
                <button type="button" onClick={() => setCart({})} className="mt-2 w-full text-center text-[11.5px] text-muted-foreground hover:text-foreground">
                  Clear cart
                </button>
              )}
            </div>
          </aside>
        </div>
      )}
    </section>
  );
}
