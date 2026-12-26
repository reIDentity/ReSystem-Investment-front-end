/** Preserve the approved reID mobile link host rather than changing app branding. */
export function reidLinkOrigin(value?: string): string {
  const url = new URL(value || "https://app.reidentity.net");
  if (url.username || url.password || url.search || url.hash || url.pathname !== "/" ||
    (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))) throw new Error("Invalid reID link host");
  return url.origin;
}

/** The address below which the reID sign-in runs, and the cookie that keeps the page an investor was on the way to. */
export const OAUTH_PATH = "/api/auth/reid";
export const OAUTH_NEXT = "resystem_reid_next";
