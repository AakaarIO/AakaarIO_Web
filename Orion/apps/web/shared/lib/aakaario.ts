/**
 * Where the AakaarIO app lives. Empty = same origin (the integrated
 * deployment serves AakaarIO at "/" and this CRM at "/crm").
 */
export const AAKAARIO_APP_URL = (process.env.NEXT_PUBLIC_AAKAARIO_APP_URL ?? "").replace(/\/$/, "");

export const aakaarioUrl = (path: string) => `${AAKAARIO_APP_URL}${path}`;
