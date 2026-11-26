/**
 * Turn API and network failures into short, plain-English messages that say
 * what happened and what to do next. Raw server text is only passed through
 * when it already reads like a sentence meant for a person.
 */

const STATUS_MESSAGES: Record<number, string> = {
  0: "We couldn't reach the server. Check your internet connection and try again.",
  400: "Something in the request wasn't right. Check the details and try again.",
  401: "Your session has expired. Please sign in again.",
  403: "You don't have permission to do this. Ask a workspace admin for access.",
  404: "We couldn't find that. It may have been moved or deleted.",
  408: "The server took too long to answer. Please try again.",
  409: "This conflicts with a change someone else made. Refresh and try again.",
  413: "That file or request is too large. Try something smaller.",
  422: "Some fields need attention. Check the form and try again.",
  429: "You're going a bit fast. Wait a moment and try again.",
  500: "Something went wrong on our side. Please try again in a moment.",
  502: "The server is temporarily unavailable. Please try again in a moment.",
  503: "The service is temporarily down for maintenance. Please try again shortly.",
  504: "The server took too long to answer. Please try again.",
};

/** Field names from FastAPI `loc` arrays, e.g. ["body", "email"] -> "Email". */
function fieldLabel(loc: unknown): string {
  if (!Array.isArray(loc)) return "";
  const last = [...loc].reverse().find((part) => typeof part === "string" && part !== "body");
  if (typeof last !== "string") return "";
  const words = last.replace(/[_-]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** True when server text looks written for people, not a stack trace or code. */
function isHumanText(text: string): boolean {
  if (text.length < 4 || text.length > 200) return false;
  if (/traceback|exception|errno|sqlalchemy|psycopg|stack|undefined|null|NaN|<\/?html/i.test(text)) return false;
  if (/^[A-Z0-9_]+$/.test(text)) return false; // error codes like INVALID_TOKEN
  return /[a-z]/.test(text) && /\s/.test(text);
}

function sentence(text: string): string {
  const trimmed = text.trim();
  const capped = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  return /[.!?]$/.test(capped) ? capped : `${capped}.`;
}

function fallbackFor(status: number): string {
  if (STATUS_MESSAGES[status]) return STATUS_MESSAGES[status];
  if (status >= 500) return STATUS_MESSAGES[500];
  return "Something went wrong. Please try again.";
}

/** Message for an HTTP status plus the (FastAPI-shaped) response body. */
export function friendlyApiMessage(status: number, payload: unknown): string {
  if (status === 401 || status === 403 || status === 0 || status >= 500) return fallbackFor(status);

  if (payload && typeof payload === "object" && "detail" in payload) {
    const detail = (payload as { detail: unknown }).detail;
    if (typeof detail === "string" && isHumanText(detail)) return sentence(detail);
    if (detail && typeof detail === "object" && !Array.isArray(detail) && "message" in detail) {
      const message = String((detail as { message: unknown }).message);
      if (isHumanText(message)) return sentence(message);
    }
    if (Array.isArray(detail)) {
      const issues = detail
        .map((item) => {
          if (!item || typeof item !== "object" || !("msg" in item)) return "";
          const label = fieldLabel((item as { loc?: unknown }).loc);
          const msg = String((item as { msg: unknown }).msg).replace(/^Value error,\s*/i, "");
          return label ? `${label}: ${msg.charAt(0).toLowerCase()}${msg.slice(1)}` : msg;
        })
        .filter(Boolean);
      if (issues.length > 0) return `Please check the form. ${issues.slice(0, 3).map(sentence).join(" ")}`;
    }
  }
  return fallbackFor(status);
}

/** Message for anything caught in a `catch` block. */
export function friendlyError(error: unknown, fallback = "Something went wrong. Please try again."): string {
  if (error && typeof error === "object" && "status" in error && typeof (error as { status: unknown }).status === "number") {
    const { message } = error as { message?: unknown };
    return typeof message === "string" && message ? message : fallbackFor((error as { status: number }).status);
  }
  if (error instanceof TypeError && /fetch|network/i.test(error.message)) return STATUS_MESSAGES[0];
  if (error instanceof Error && isHumanText(error.message)) return sentence(error.message);
  return fallback;
}
