/**
 * Mount point when Orion is served under the AakaarIO domain (e.g. "/crm").
 * Next prefixes <Link> and router navigation itself; raw fetch() calls,
 * next/image `src` strings and window.location values must use withBase().
 */
export const BASE_PATH = (process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/$/, "");

export const withBase = (path: string) => `${BASE_PATH}${path.startsWith("/") ? path : `/${path}`}`;
