/**
 * One money format for the whole workspace (QA ORN-21: Analytics showed $
 * while Deals showed ₹). Every page formats amounts through here.
 */
export const WORKSPACE_CURRENCY = "INR";

const standard = new Intl.NumberFormat("en-IN", { style: "currency", currency: WORKSPACE_CURRENCY, maximumFractionDigits: 0 });
const compactFormat = new Intl.NumberFormat("en-IN", { style: "currency", currency: WORKSPACE_CURRENCY, maximumFractionDigits: 1, notation: "compact" });

/** ₹1,25,430, or ₹1.3L when `compact`. */
export function formatMoney(value: number, compact = false): string {
  return (compact ? compactFormat : standard).format(Number.isFinite(value) ? value : 0);
}
