"use client";

import Link from "next/link";
import { ActionFeedbackProvider, useFeedbackMessage } from "../ActionFeedback";
import { Blocks } from "../blocks/Blocks";
import { Logo } from "../blocks/Logo";
import { ReidSignIn } from "../site/ReidSignIn";
import { REID_STEPS } from "@/lib/site-content";

const errors: Record<string, string> = {
  not_configured: "reID sign-in is being configured. Please try again shortly.",
  expired_request: "This sign-in request has expired. Please connect with reID again.",
  access_denied: "You cancelled the reID request. You can try again whenever you’re ready.",
  no_wallet: "Your reID account has no wallet yet. Create one in reID, then try again.",
  wallet_permission: "Allow wallet access in reID to use your investor account.",
  invalid_profile: "reID could not provide a valid account. Please try again.",
  sign_in_failed: "We couldn’t complete reID sign-in. Please try again.",
};

function SignInForm({ error, next = "/invest/home", mobileConnect = false, linkOrigin }: { error?: string; next?: string; mobileConnect?: boolean; linkOrigin?: string }) {
  // The word comes from the address, so only the ones listed above count.
  useFeedbackMessage(!error ? "" : Object.hasOwn(errors, error) ? errors[error] : errors.sign_in_failed);
  return (
    <main className="signin">
      <header className="signin__top top--clear on-blue">
        <Link href="/" aria-label="reSystem Investment home"><Logo /></Link>
        <Link className="back" href="/">Back<span> to website</span></Link>
      </header>
      <div className="signin__art"><Blocks shape="key" yaw={28} pitch={25} /></div>
      <section className="signin__panel">
        <div>
          <h1 className="title">Sign in</h1>
          <p className="lead">Use your reID to see your shares, the revenue allocated to you, and what you can claim.</p>
          <ReidSignIn next={next} mobileConnect={mobileConnect} linkOrigin={linkOrigin} />
          <ol className="mini-steps">{REID_STEPS.map(step => <li key={step}>{step}</li>)}</ol>
          <p className="fine">No reID yet? Create one in the reID mobile app. Protected by reID. Desert Tech Cloud Services LLC, Dubai.</p>
        </div>
      </section>
    </main>
  );
}

export function InvestorSignIn(props: Parameters<typeof SignInForm>[0]) { return <ActionFeedbackProvider><SignInForm {...props} /></ActionFeedbackProvider>; }
