"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { purchaseNotice } from "@/lib/platform/portal";
import { useActionFeedback } from "../ActionFeedback";
import { Go } from "../blocks/Pixel";
import { usePlatform } from "./PlatformProvider";

/** One wording for the networks everywhere in the app: they are test networks (Q1, Q15). */
export const NETWORK_PILL = "Test network · BNB · Ethereum · TRON";
export function NetworkPill() {
  return <p className="iv-network" title="Test networks: BNB Smart Chain testnet, Ethereum Sepolia and TRON Nile. Send test USDT only."><i aria-hidden="true" />{NETWORK_PILL}</p>;
}

/** Plain wording for the reID verification status (Q3). */
export function verificationLabel(status: string | null | undefined, required: boolean) {
  if (status === "approved") return "Verified";
  if (status === "pending") return "Verification in progress";
  if (status === "rejected") return "Verification declined – contact Support";
  return required ? "Not verified – verify in reID to buy" : "Not verified";
}
/** The live session status wins over the snapshot taken at sign-in. */
export function useVerification() {
  const platform = usePlatform();
  const live = platform.session?.user as ({ kycRequired?: unknown } & NonNullable<NonNullable<typeof platform.session>["user"]>) | null | undefined;
  const status = live?.kycStatus ?? platform.user.kycStatus;
  const needed = purchaseNotice({ kycStatus: status, kycRequired: live?.kycRequired }, platform.portal) === "kyc";
  return { status, needed, label: verificationLabel(status, needed) };
}

/** The top of a page: where it runs, what it is, and the page's main action on wide screens. */
export function PageHead({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children?: ReactNode }) {
  return (
    <header className="iv-heading">
      <NetworkPill />
      <div>
        <h1 className="title">{title}</h1>
        {subtitle ? <p className="lead">{subtitle}</p> : null}
      </div>
      {children ? <div className="iv-heading__actions">{children}</div> : null}
    </header>
  );
}

export function Panel({ children, className = "", title, subtitle, action, id }: { children: ReactNode; className?: string; title?: string; subtitle?: ReactNode; action?: ReactNode; id?: string }) {
  return (
    <section className={`iv-panel ${className}`.trim()} id={id}>
      {title || action ? <header className="iv-panel__head">{title ? <h2>{title}</h2> : null}{action}</header> : null}
      {subtitle ? <p className="iv-panel__sub">{subtitle}</p> : null}
      {children}
    </section>
  );
}

export type TagTone = "green" | "blue" | "amber" | "neutral";
export function Tag({ children, tone = "green" }: { children: ReactNode; tone?: TagTone }) { return <span className={`iv-tag iv-tag-${tone}`}>{children}</span>; }

/** A large amount that shrinks to stay on one line. A dash stands for an amount that is not known. */
export function Figure({ value, unit, className = "" }: { value: string | null; unit?: string; className?: string }) {
  const text = value ?? "—";
  return (
    <p className={`iv-figure ${className}`.trim()} style={{ "--n": Math.max(3, text.length) } as CSSProperties}>
      <span className="num" aria-label={value === null ? "Unavailable" : undefined}>{text}</span>{unit && value !== null ? <> <small>{unit}</small></> : null}
    </p>
  );
}

/** A main action that leads to another page. */
export function GoLink({ href, children, className = "" }: { href: string; children: ReactNode; className?: string }) {
  return <Link className={`btn ${className}`.trim()} href={href}>{children}<Go /></Link>;
}

export function CopyButton({ value, children = "Copy address", copiedMessage = "Address copied to clipboard.", label = "address", className = "chip" }: { value: string; children?: ReactNode; copiedMessage?: string; label?: string; className?: string }) {
  const [copied, setCopied] = useState<string | null>(null); const { notify } = useActionFeedback();
  const pending = useRef(false);
  useEffect(() => { if (!copied) return; const timer = setTimeout(() => setCopied(null), 2500); return () => clearTimeout(timer); }, [copied]);
  return <button type="button" className={className} aria-live="polite" onClick={async () => {
    if (pending.current) return;
    pending.current = true;
    try { await window.navigator.clipboard.writeText(value); setCopied(value); notify(copiedMessage, { kind: "success", spoken: true }); }
    catch { setCopied(null); notify(`Clipboard access is unavailable. Select and copy the ${label} shown.`); }
    finally { pending.current = false; }
  }}>{copied === value ? "Copied ✓" : children}</button>;
}

export function Loading({ children = "Loading…" }: { children?: ReactNode }) {
  return <p className="iv-loading-state" role="status"><i aria-hidden="true" />{children}</p>;
}

type DataStateProps = { loading?: boolean; error?: unknown; empty?: boolean; onRetry?: () => void; children?: ReactNode; label?: string };
/** Load failures read as plain words; a specific, known reason (and any Support reference) is kept (Q14). */
function loadFailure(error: unknown) {
  if (error instanceof Error && (error as { transient?: unknown }).transient !== true) return error.message;
  const reference = error instanceof Error ? error.message.match(/ Support reference: [^ ]+\.$/)?.[0] ?? "" : "";
  return `We couldn’t load this right now. Your money stays in your reID wallet.${reference}`;
}
/** Errors show once, on the page, never also as a toast. Only an expired session offers to reconnect. */
export function DataState({ loading, error, empty, onRetry, children, label }: DataStateProps) {
  const { live } = usePlatform();
  if (!live) return <p className="iv-empty">This information is unavailable right now.</p>;
  if (error) {
    const expired = (error as { status?: unknown }).status === 401;
    return <div className="iv-form-error" role="alert"><p>{loadFailure(error)}</p>{onRetry || expired ? <div className="iv-action-row">{onRetry ? <button type="button" className="chip" onClick={onRetry}>Retry</button> : null}{expired ? <a className="chip" href="/api/auth/reid/start">Reconnect with reID</a> : null}</div> : null}</div>;
  }
  if (loading) return <Loading>{label || "Loading…"}</Loading>;
  if (empty) return <div className="iv-empty">{children || "No records yet."}</div>;
  return null;
}
