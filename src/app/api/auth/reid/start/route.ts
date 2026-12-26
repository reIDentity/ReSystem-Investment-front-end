import { platformEnabled } from "@/lib/platform/server";
import { proxyConfig } from "@/lib/platform/proxy";
import { startSignIn } from "@/lib/platform/sign-in";
import { NextRequest, NextResponse } from "next/server";
import { buildAuthorizeUrl, generatePkcePair, generateState } from "fpreid-connect-sdk";
import { getReidConfig, oauthCookieOptions, OAUTH_NEXT, OAUTH_STATE, OAUTH_VERIFIER, REID_SCOPES } from "@/lib/reid/config";
import { safeInvestorPath } from "@/lib/auth/security";

export async function GET(request: NextRequest) {
  const next = request.nextUrl.searchParams.get("next");
  // Next's request URL may name the listen address (0.0.0.0). Match the
  // browser's host instead; redirects always use the configured origin.
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? request.nextUrl.host;
  const protocol = request.headers.get("x-forwarded-proto") ?? request.nextUrl.protocol.replace(":", "");
  let incomingOrigin: string;
  try { incomingOrigin = new URL(`${protocol}://${host}`).origin; }
  catch { incomingOrigin = ""; }
  // Set host-scoped OAuth cookies on the registered callback host, including
  // when the website was opened through the Wi-Fi address or a preview URL.
  function canonical(origin: string) {
    const url = new URL("/api/auth/reid/start", origin);
    if (next !== null) url.searchParams.set("next", safeInvestorPath(next));
    return NextResponse.redirect(url);
  }
  if (platformEnabled()) {
    let platform;
    try { platform = proxyConfig(process.env); }
    catch { return NextResponse.redirect(new URL("/invest?reidError=not_configured", request.url)); }
    return incomingOrigin === platform.origin ? startSignIn(request, platform) : canonical(platform.origin);
  }
  let config;
  try { config = getReidConfig(); }
  catch { return NextResponse.redirect(new URL("/invest?reidError=not_configured", request.url)); }
  const origin = new URL(config.redirectUri).origin;
  if (incomingOrigin !== origin) return canonical(origin);
  const { verifier, challenge } = await generatePkcePair();
  const state = await generateState();
  const response = NextResponse.redirect(buildAuthorizeUrl(config, { codeChallenge: challenge, state, scope: REID_SCOPES }));
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  response.cookies.set(OAUTH_VERIFIER, verifier, oauthCookieOptions());
  response.cookies.set(OAUTH_STATE, state, oauthCookieOptions());
  response.cookies.set(OAUTH_NEXT, safeInvestorPath(next), oauthCookieOptions());
  return response;
}
