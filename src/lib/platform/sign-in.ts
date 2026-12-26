/**
 * Signing in with reID through the backend, without Next, so it can be tested on its own.
 * The backend always sends an investor back to Home. The page they were on the way to, for example a checkout with the
 * chosen shares, is kept by this site in a short-lived cookie while they are at reID.
 */
import { safeInvestorPath } from "../auth/security.ts";
import { OAUTH_NEXT, OAUTH_PATH } from "../reid/links.ts";
import { platformCookies, proxyPlatform, type ProxyConfig } from "./proxy.ts";
import { investorSession } from "./session.ts";

const KEPT_SECONDS = 600;

function keep(config: ProxyConfig, path: string) {
  return `${OAUTH_NEXT}=${encodeURIComponent(path)}; Path=${OAUTH_PATH}; Max-Age=${path ? KEPT_SECONDS : 0}; HttpOnly; SameSite=Lax${config.origin.startsWith("https:") ? "; Secure" : ""}`;
}
function kept(request: Request) {
  const value = (request.headers.get("cookie") || "").split(";").map(x => x.trim()).find(x => x.startsWith(`${OAUTH_NEXT}=`));
  try { return safeInvestorPath(value && decodeURIComponent(value.slice(OAUTH_NEXT.length + 1))); } catch { return safeInvestorPath(null); }
}

/** Sends the browser on, with the cookies and the privacy headers of the backend's answer. Never with its body. */
function sendOn(answer: Response, to: string, cookie: string) {
  const headers = new Headers(answer.headers);
  headers.delete("Content-Type");
  headers.set("Location", to);
  headers.append("Set-Cookie", cookie);
  return new Response(null, { status: 302, headers });
}
/** Back to the sign-in page, which says in its own words what went wrong and still knows where the investor was going. */
const again = (config: ProxyConfig, reason: string, next: string) => `${config.origin}/invest?${new URLSearchParams({ reidError: reason, next })}`;

export async function startSignIn(request: Request, config: ProxyConfig, fetcher: typeof fetch = fetch): Promise<Response> {
  const asked = new URL(request.url).searchParams.get("next");
  const next = safeInvestorPath(asked);
  // The sign-in button names the page to open, and an investor who is still signed in goes straight there.
  // "Reconnect with reID" names none: it is there to renew the connection itself.
  if (asked !== null && /(?:^|; )resystem_session=/.test(platformCookies(request.headers.get("cookie")))) {
    const answer = await proxyPlatform(new Request(`${config.origin}/api/platform/auth/session`, { headers: request.headers }), ["auth", "session"], config, fetcher);
    if (answer.ok && investorSession(await answer.clone().json().catch(() => null))) return sendOn(answer, config.origin + next, keep(config, ""));
  }
  const answer = await proxyPlatform(request, ["auth", "reid", "start"], config, fetcher);
  const reid = answer.headers.get("location");
  return reid ? sendOn(answer, reid, keep(config, next)) : sendOn(answer, again(config, "sign_in_failed", next), keep(config, ""));
}

export async function finishSignIn(request: Request, config: ProxyConfig, fetcher: typeof fetch = fetch): Promise<Response> {
  const next = kept(request);
  const error = new URL(request.url).searchParams.get("error");
  const answer = await proxyPlatform(request, ["auth", "reid", "callback"], config, fetcher);
  const to = answer.headers.get("location");
  const reason = error === "access_denied" ? "access_denied" : answer.status === 400 && !error ? "expired_request" : "sign_in_failed";
  return sendOn(answer, !to ? again(config, reason, next) : to === `${config.origin}/invest/home` ? config.origin + next : to, keep(config, ""));
}
