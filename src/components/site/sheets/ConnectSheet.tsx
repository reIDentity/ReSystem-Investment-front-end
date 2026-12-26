"use client";
import { Blocks } from "@/components/blocks/Blocks";
import { Sheet } from "@/components/blocks/Sheet";
import { ReidSignIn } from "../ReidSignIn";
import { REID_STEPS } from "@/lib/site-content";
import { useSite } from "../SiteProvider";

export function ConnectSheet({ open }: { open: boolean }) {
  const { close, signIn } = useSite();
  return (
    <Sheet open={open} onClose={close} title="Sign in with reID"
      footer={<>
        <ReidSignIn next="/invest/home" asked={open} {...signIn} />
        <p className="fine">Protected by reID. Nothing is bought or sent when you sign in.</p>
      </>}>
      <div className="connect__art"><Blocks shape="key" yaw={28} pitch={25} /></div>
      <ol className="mini-steps">{REID_STEPS.map(step => <li key={step}>{step}</li>)}</ol>
      <p className="lead">There is no password to remember, and one reID works for every product in the ecosystem.</p>
      <p className="note">No reID yet? Create one in the reID mobile app first.</p>
    </Sheet>
  );
}
