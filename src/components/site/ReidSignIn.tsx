"use client";
import { useRef, useState, type FormEvent } from "react";
import { Go } from "@/components/blocks/Pixel";
import { deviceRequest, validDeviceSignIn, type DeviceSignIn } from "@/lib/reid/device";
import { ReidDeviceSignIn } from "../invest/ReidDeviceSignIn";
import { useActionError, useActionFeedback } from "../ActionFeedback";

/**
 * The one way into reID, used by the sign-in page and the public sheets.
 * Phones follow the form to reID itself. Computers show a code for the reID app, with the browser as the other way in.
 */
export function ReidSignIn({ next, mobileConnect = false, linkOrigin = "https://app.reidentity.net", className = "btn btn--blue btn--wide", disabled = false }: { next: string; mobileConnect?: boolean; linkOrigin?: string; className?: string; disabled?: boolean }) {
  const [connecting, setConnecting] = useState(false);
  const starting = useRef(false);
  const [device, setDevice] = useState<{ authorization: DeviceSignIn; csrfToken: string } | null>(null);
  const [error, setError] = useActionError();
  const { available: feedbackAvailable } = useActionFeedback();

  async function connect(event: FormEvent<HTMLFormElement>) {
    if (!mobileConnect || window.matchMedia?.("(pointer: coarse)").matches) { setConnecting(true); return; }
    event.preventDefault(); if (starting.current) return;
    starting.current = true;
    setConnecting(true); setError("");
    try {
      const session = await deviceRequest<{ csrfToken: string }>("GET", "auth/session");
      if (typeof session.csrfToken !== "string" || !session.csrfToken) throw new Error("Refresh this page before signing in.");
      const authorization = await deviceRequest<DeviceSignIn>("POST", "auth/reid/device", session.csrfToken);
      if (!validDeviceSignIn(authorization, linkOrigin)) throw new Error("The mobile sign-in code could not be verified. Please try again.");
      setDevice({ authorization, csrfToken: session.csrfToken });
    } catch (problem) { setError(problem instanceof Error ? problem.message : "Mobile sign-in is unavailable. Please try again."); }
    finally { starting.current = false; setConnecting(false); }
  }

  return <>
    <form className="reid-form" action="/api/auth/reid/start" method="get" onSubmit={event => void connect(event)}>
      <input type="hidden" name="next" value={next} />
      <button className={className} disabled={connecting || disabled} aria-busy={connecting || undefined}>{connecting ? "Connecting to reID…" : "Continue with reID"}<Go /></button>
    </form>
    {error && !feedbackAvailable ? <p className="note" role="alert">{error}</p> : null}
    {device ? <ReidDeviceSignIn {...device} next={next} onClose={() => setDevice(null)} /> : null}
  </>;
}
