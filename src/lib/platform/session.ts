import type { SessionResponse } from "./api.generated";

/** The session of an investor whose wallet is known, or null. The one rule for who is signed in on this site. */
export function investorSession(session: SessionResponse | null | undefined) {
  return session?.authenticated && session.kind === "investor" && /^0x[0-9a-f]{40}$/i.test(session.user?.walletAddress ?? "") ? session : null;
}
