"use client";
import { publicApiError } from "../public-api-errors";
import type { SessionResponse } from "./api.generated";
import { platformErrorMessage } from "./errors";
export const SESSION_EXPIRED_EVENT = "resystem:investor-session-expired";
function expireSession() { if (typeof window !== "undefined") window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT)); }
/** `transient` marks a read that failed for no specific reason (offline, unreadable, server error), so screens can say so plainly and offer Retry. */
export class PlatformError extends Error { status: number; code?: string; transient: boolean; constructor(message: string, status: number, code?: string, transient = false) { super(message); this.status = status; this.code = code; this.transient = transient; } }
async function read<T>(path: string, options: RequestInit = {}): Promise<T> {
  const mutation = options.method && options.method !== "GET";
  const uncertain = /^(?:multichain\/)?transactions/.test(path)
    ? "The response was interrupted. Your request may have reached the platform. Check this transaction in Activity before starting another; do not repeat an uncertain approval."
    : "The response was interrupted. Your change may already be saved. Refresh this page to check before repeating it.";
  let response: Response;
  try { response = await fetch(`/api/platform/${path}`, { ...options, credentials: "same-origin", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(typeof FormData !== "undefined" && options.body instanceof FormData ? 50000 : 25000) }); }
  catch { throw mutation ? new PlatformError(uncertain, 503) : new PlatformError("We couldn’t reach reSystem. Check your connection and try again.", 503, undefined, true); }
  if (response.status === 401) expireSession();
  if (response.ok && response.status === 204) return undefined as T;
  let body; try { body = await response.json(); } catch { throw mutation ? new PlatformError(uncertain, response.status) : new PlatformError("We couldn’t load this right now. Refresh the page and try again.", response.status, undefined, true); }
  if (!response.ok) {
    const detail = publicApiError(body);
    const message = detail.message || platformErrorMessage(body, response.status);
    // A gateway/server failure can happen after a mutation committed. Preserve
    // known, actionable refusals, but do not turn an unknown outcome into a retry.
    const unexplained = response.status >= 500 && !detail.message && message === platformErrorMessage({}, response.status);
    throw new PlatformError((mutation && unexplained ? uncertain : message) + (detail.reference ? ` Support reference: ${detail.reference}.` : ""), response.status, detail.code, !mutation && unexplained);
  }
  return body as T;
}
export async function api<T>(path: string, options: { method?: "POST" | "PATCH" | "DELETE"; body?: unknown; idempotencyKey?: string } = {}): Promise<T> {
  if (!options.method) return read<T>(path);
  const session = await read<SessionResponse>("auth/session");
  if (!session.authenticated || session.kind !== "investor") { expireSession(); throw new PlatformError("Connect with reID again before making a change.", 401); }
  const multipart = typeof FormData !== "undefined" && options.body instanceof FormData;
  return read<T>(path, { method: options.method, headers: { ...(!multipart ? { "Content-Type": "application/json" } : {}), "X-CSRF-Token": session.csrfToken, ...(options.idempotencyKey ? { "Idempotency-Key": options.idempotencyKey } : {}) }, body: multipart ? options.body as FormData : JSON.stringify(options.body ?? {}) });
}
