"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Go } from "@/components/blocks/Pixel";
import type { SessionResponse } from "@/lib/platform/api.generated";
import { investorSession } from "@/lib/platform/session";
import { deviceRequest, validDeviceSignIn, type DeviceSignIn } from "@/lib/reid/device";
import { ReidDeviceSignIn } from "../invest/ReidDeviceSignIn";
import { useActionError, useActionFeedback } from "../ActionFeedback";

type Props = {
  next: string; mobileConnect?: boolean; linkOrigin?: string; className?: string; disabled?: boolean;
  /** True once a visitor has asked to sign in: someone who still is goes on without another tap. */
  asked?: boolean;
};

/**
 * The one way into reID, used by the sign-in page and the public sheets.
 * Phones follow the form to reID itself. Computers show a code for the reID app, with the browser as the other way in.
 * An investor who is still signed in goes straight to `next`: on a phone the server sees to that.
 */
export function ReidSignIn({ next, mobileConnect = false, linkOrigin = "https://app.reidentity.net", className = "btn btn--blue btn--wide", disabled = false, asked = false }: Props) {
  const [going, setGoing] = useState<"reid" | "in" | null>(null);
  const starting = useRef(false);
  const [device, setDevice] = useState<{ authorization: DeviceSignIn; csrfToken: string } | null>(null);
  const [error, setError] = useActionError();
  const { available: feedbackAvailable } = useActionFeedback();

  // Coming back from reID with the browser's Back button can show this page exactly as it was left.
  useEffect(() => {
    const back = (event: PageTransitionEvent) => { if (event.persisted) setGoing(null); };
    window.addEventListener("pageshow", back);
    return () => window.removeEventListener("pageshow", back);
  }, []);
  useEffect(() => {
    if (!asked || !mobileConnect) return;
    let wanted = true;
    deviceRequest<SessionResponse>("GET", "auth/session").then(session => {
      if (!wanted || !investorSession(session)) return;
      setGoing("in");
      window.location.assign(next);
    }, () => undefined);
    return () => { wanted = false; };
  }, [asked, mobileConnect, next]);

  async function connect(event: FormEvent<HTMLFormElement>) {
    if (!mobileConnect || window.matchMedia?.("(pointer: coarse)").matches) { setGoing("reid"); return; }
    event.preventDefault(); if (starting.current) return;
    starting.current = true;
    setGoing("reid"); setError("");
    let signedIn = false;
    try {
      const session = await deviceRequest<SessionResponse>("GET", "auth/session");
      signedIn = investorSession(session) !== null;
      if (signedIn) { window.location.assign(next); return; }
      if (typeof session.csrfToken !== "string" || !session.csrfToken) throw new Error("Refresh this page before signing in.");
      const authorization = await deviceRequest<DeviceSignIn>("POST", "auth/reid/device", session.csrfToken);
      if (!validDeviceSignIn(authorization, linkOrigin)) throw new Error("The mobile sign-in code could not be verified. Please try again.");
      setDevice({ authorization, csrfToken: session.csrfToken });
    } catch (problem) { setError(problem instanceof Error ? problem.message : "Mobile sign-in is unavailable. Please try again."); }
    finally { starting.current = false; setGoing(signedIn ? "in" : null); }
  }

  return <>
    <form className="reid-form" action="/api/auth/reid/start" method="get" onSubmit={event => void connect(event)}>
      <input type="hidden" name="next" value={next} />
      <button className={className} disabled={going !== null || disabled} aria-busy={going !== null || undefined}>{going === "in" ? "Opening your dashboard…" : going ? "Connecting to reID…" : "Continue with reID"}<Go /></button>
    </form>
    {error && !feedbackAvailable ? <p className="note" role="alert">{error}</p> : null}
    {device ? <ReidDeviceSignIn {...device} next={next} onClose={() => setDevice(null)} /> : null}
  </>;
}
