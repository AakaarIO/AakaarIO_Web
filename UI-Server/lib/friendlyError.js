// lib/friendlyError.js — turn API and network failures into short sentences
// that say what happened and what to do next. Raw server text is only shown
// when it already reads like a sentence written for a person.

const STATUS = {
  0: 'We couldn’t reach the server. Check your connection and try again.',
  400: 'Something in the request wasn’t right. Check the details and try again.',
  401: 'Your session has ended. Please sign in again.',
  403: 'You don’t have permission to do that.',
  404: 'We couldn’t find that. It may have been moved or deleted.',
  408: 'The server took too long to answer. Please try again.',
  409: 'This clashes with a change made elsewhere. Refresh and try again.',
  413: 'That file or request is too large. Try something smaller.',
  422: 'Some fields need attention. Check the form and try again.',
  429: 'You’re going a bit fast. Wait a moment and try again.',
  500: 'Something went wrong on our side. Please try again in a moment.',
  502: 'The server is temporarily unavailable. Please try again in a moment.',
  503: 'The service is down for maintenance. Please try again shortly.',
  504: 'The server took too long to answer. Please try again.',
};

export function isHumanText(text) {
  if (typeof text !== 'string') return false;
  const t = text.trim();
  if (t.length < 4 || t.length > 200) return false;
  if (/traceback|exception|errno|stack|undefined|null|NaN|<\/?html|sqlalchemy|ECONN|\{|\}/i.test(t)) return false;
  if (/^[A-Z0-9_]+$/.test(t)) return false;
  return /[a-z]/.test(t) && /\s/.test(t);
}

/** A message for an HTTP status, using the body's text when it is readable. */
export function friendlyStatus(status, body) {
  const detail = body && (body.message || body.detail || body.error);
  if (typeof detail === 'string' && isHumanText(detail)) return detail;
  return STATUS[status] || (status >= 500 ? STATUS[500] : STATUS[400]);
}

/** Any thrown value → a sentence for people. */
export function friendlyError(error, fallback = 'Something went wrong. Please try again.') {
  if (!error) return fallback;
  if (typeof error === 'string') return isHumanText(error) ? error : fallback;
  if (typeof error.status === 'number') return friendlyStatus(error.status, error.body);
  const msg = error.message || '';
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(msg)) return STATUS[0];
  if (/abort/i.test(error.name || '')) return 'That took too long and was stopped. Please try again.';
  const m = /\b(4\d\d|5\d\d)\b/.exec(msg);
  if (m && !isHumanText(msg.replace(m[0], ''))) return STATUS[Number(m[0])] || fallback;
  return isHumanText(msg) ? msg : fallback;
}
