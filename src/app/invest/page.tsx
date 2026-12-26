import { Opening } from "@/components/invest/Opening";
import { InvestorSignIn } from "@/components/invest/SignIn";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getInvestorUser } from "@/lib/auth/session";
import { safeInvestorPath } from "@/lib/auth/security";
import { approvalOrigin, platformEnabled } from "@/lib/platform/server";

export const instant = false;

async function SignIn({ searchParams }: { searchParams: Promise<{ reidError?: string; next?: string }> }) {
  const [user, params] = await Promise.all([getInvestorUser(), searchParams]);
  if (user && !params.reidError) redirect(safeInvestorPath(params.next));
  return <InvestorSignIn error={params.reidError} next={safeInvestorPath(params.next)} mobileConnect={platformEnabled()} linkOrigin={approvalOrigin()} />;
}

export default function Page({ searchParams }: { searchParams: Promise<{ reidError?: string; next?: string }> }) {
  return <Suspense fallback={<Opening><p className="waiting" role="status">Loading reID sign-in…</p></Opening>}><SignIn searchParams={searchParams} /></Suspense>;
}
