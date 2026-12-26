import { Suspense, type ReactNode } from "react";
import { redirect } from "next/navigation";
import { getInvestorUser } from "@/lib/auth/session";
import { Opening } from "@/components/invest/Opening";
import { PlatformProvider } from "@/components/invest/PlatformProvider";
import { InvestorShell } from "@/components/invest/Shell";
import { approvalOrigin, getPlatformSession, platformEnabled } from "@/lib/platform/server";
import { investmentPortalEnabled } from "@/lib/platform/features";

export const instant = false;

async function AuthenticatedInvestor({ children }: { children: ReactNode }) {
  const user = await getInvestorUser();
  if (!user) redirect("/invest");
  const session = platformEnabled() ? await getPlatformSession() : null;
  return <PlatformProvider initialSession={session} user={user} key={user.id} live={platformEnabled()} portal={investmentPortalEnabled()} approvalOrigin={approvalOrigin()}><InvestorShell>{children}</InvestorShell></PlatformProvider>;
}

export default function Layout({ children }: { children: ReactNode }) {
  return <Suspense fallback={<Opening><p className="waiting" role="status">Opening your investor dashboard…</p></Opening>}><AuthenticatedInvestor>{children}</AuthenticatedInvestor></Suspense>;
}
