import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs) {
  return twMerge(clsx(inputs));
}

export const getCornerRadius = (style) => {
  if (!style) return 0;
  const match = style.match(/rounded-\[([0-9]+)px\]/);
  if (match) return parseInt(match[1]);
  if (style.includes('rounded-none')) return 0;
  if (style.includes('rounded-md')) return 6;
  if (style.includes('rounded-xl')) return 12;
  if (style.includes('rounded-3xl')) return 24;
  if (style.includes('rounded-full')) return 999;
  return 0;
};

export const updateCornerRadius = (style, val) => {
  const radiusVal = Math.min(100, Math.max(0, parseInt(val) || 0));
  const cleanStyle = (style || '').replace(/rounded-(?:\[[^\]]+\]|[a-z0-9-]+)/g, '').trim();
  return `${cleanStyle} rounded-[${radiusVal}px]`.trim();
};
