"use client";
import Image from "next/image";
import { useActionFeedback } from "../ActionFeedback";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useId, useRef, useState, type ReactNode } from "react";
import { Logo } from "@/components/Logo";
import { usePlatform, useResource } from "./PlatformProvider";
import { routeResources } from "@/lib/platform/read-ahead";
import { api } from "@/lib/platform/client";
import type { NotificationPage } from "@/lib/platform/api.generated";
import type { HistoryCoverage } from "@/lib/platform/types";
import { KYC_NOTICE, purchaseNotice } from "@/lib/platform/portal";
import { notificationPath } from "@/lib/platform/notification-links";
/** One wording for the networks everywhere in the shell: they are test networks (Q1, Q15). */
export const NETWORK_PILL = "Test network · BNB · Ethereum · TRON";
/** Plain account-menu wording for the reID verification status (Q3). */
export function verificationLabel(status: string | null | undefined, required: boolean) {
  if (status === "approved") return "Verified";
  if (status === "pending") return "Verification in progress";
  if (status === "rejected") return "Verification declined – contact Support";
  return required ? "Not verified – verify in reID to buy" : "Not verified";
}
export function Asset({ name, width, height = width, className = "", alt = "", responsive = false }: { name: string; width: number; height?: number; className?: string; alt?: string; responsive?: boolean }) {
  return <Image src={`/images/invest/${name}.svg`} width={width} height={height} alt={alt} className={className} style={responsive ? { height: "auto" } : undefined} />;
}
export function InvestorLogo({ light = false }: { light?: boolean }) { return <Logo tone={light ? "light" : "dark"} className="iv-logo" />; }
export { notificationPath };
export function InvestorShell({ title, subtitle, children, page = "" }: { title: string; subtitle: string; children: ReactNode; page?: string; liveData?: boolean; networkBlock?: number | string | null }) {
  const path = usePathname(); const router = useRouter(); const platform = usePlatform();
  const [account, setAccount] = useState(false); const [notifications, setNotifications] = useState(false);
  const updates = useResource<NotificationPage>("notifications", 60000);
  const accountArea = useRef<HTMLDivElement>(null); const popover = useRef<HTMLDivElement>(null); const strip = useRef<HTMLElement>(null);
  // Move focus into a popover when it opens; Escape returns it to the button below.
  useEffect(() => { if (account || notifications) popover.current?.querySelector<HTMLElement>("a[href],button:not(:disabled)")?.focus(); }, [account, notifications]);
  useEffect(() => {
    if (!account && !notifications) return;
    const dismissOutside = (event: PointerEvent) => { if (!accountArea.current?.contains(event.target as Node)) { setAccount(false); setNotifications(false); } };
    const dismissWithEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setAccount(false); setNotifications(false);
      accountArea.current?.querySelector<HTMLButtonElement>(notifications ? ".iv-notification" : ".iv-account")?.focus();
    };
    document.addEventListener("pointerdown", dismissOutside); document.addEventListener("keydown", dismissWithEscape);
    return () => { document.removeEventListener("pointerdown", dismissOutside); document.removeEventListener("keydown", dismissWithEscape); };
  }, [account, notifications]);
  function warmLink(target: EventTarget | null) {
    const anchor = (target as Element | null)?.closest?.("a[href]");
    if (!anchor) return;
    try {
      const url = new URL(anchor.getAttribute("href") || "", window.location.href);
      if (url.origin === window.location.origin) platform.prefetch?.(routeResources(url.pathname + url.search));
    } catch { /* A malformed link cannot interrupt navigation or the current view. */ }
  }
  const initials = platform.user.name.split(/\s+/).filter(Boolean).slice(0, 2).map(x => x[0]).join("").toUpperCase();
  const nav = [["Home", "home"], ["Explore", "explore"], ["My earnings", "earnings"], ...(platform.portal ? [["Referrals", "referrals"]] : []), ["Wallet", "wallet"], ["Activity", "activity"], ["Support", "support"]];
  const active = path.includes("/products/") ? "explore" : ["deposit", "withdraw", "marketplace"].includes(page) ? "wallet" : page;
  // Phones scroll the tab strip sideways: bring the current tab into view when a page opens (Q17).
  useEffect(() => {
    const nav = strip.current; if (!nav || nav.scrollWidth <= nav.clientWidth) return;
    const current = nav.querySelector<HTMLElement>('a[aria-current="page"]'); if (!current) return;
    const box = nav.getBoundingClientRect(); const tab = current.getBoundingClientRect();
    if (tab.left >= box.left && tab.right <= box.right) return;
    nav.scrollLeft += tab.left - box.left - (box.width - tab.width) / 2;
  }, [active]);
  const sessionUser = platform.session?.user as ({ kycRequired?: unknown } & NonNullable<NonNullable<typeof platform.session>["user"]>) | null | undefined;
  const kycStatus = sessionUser?.kycStatus ?? platform.user.kycStatus;
  const kycNeeded = purchaseNotice({ kycStatus, kycRequired: sessionUser?.kycRequired }, platform.portal) === "kyc";
  const unread = updates.data?.items.filter(n => !n.readAt).length ?? 0;
  async function logout() { try { if (platform.live) { await api("auth/logout", { method: "POST" }); router.replace("/invest"); router.refresh(); } else { const form = document.createElement("form"); form.method = "post"; form.action = "/api/auth/reid/logout"; document.body.append(form); form.submit(); } } catch { platform.notify("Sign out could not be confirmed. Please retry."); } }
  return <div className={`investor-app iv-${page}`} onPointerOver={event => warmLink(event.target)} onFocusCapture={event => warmLink(event.target)}><div className="iv-frame">
    <header className={platform.portal ? "iv-header iv-header-referrals" : "iv-header"}><Link href="/invest/home" aria-label="reSystem Investment dashboard"><InvestorLogo /></Link><nav aria-label="Investor navigation" ref={strip}>{nav.map(([label, slug]) => <Link key={slug} href={`/invest/${slug}`} prefetch={true} aria-current={active === slug ? "page" : undefined}>{label}</Link>)}</nav><div className="iv-account-area" ref={accountArea}>
      <button className="iv-notification" aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"} aria-expanded={notifications} onClick={() => { setNotifications(!notifications); setAccount(false); }}><Asset name="5bcd1" width={18} />{unread ? <i /> : null}</button>
      <button className="iv-account" aria-label={`Account menu for ${platform.user.name}`} aria-expanded={account} onClick={() => { setAccount(!account); setNotifications(false); }}><span className="iv-avatar">{initials}</span><span><strong>{platform.user.name}</strong><small><Asset name="4489b" width={12} />Connected with reID</small></span><Asset name="6b211" width={14} /></button>
      {account ? <div className="iv-popover" ref={popover}><strong>{platform.user.name}</strong><p>{NETWORK_PILL}</p><p className="iv-connected-wallet">{platform.user.wallet}</p><p>{verificationLabel(kycStatus, kycNeeded)}</p><Link href="/invest/marketplace" onClick={() => setAccount(false)}>Resale marketplace</Link><button className="iv-button iv-primary iv-full" onClick={() => void logout()}>Sign out</button><Link href="/">Back to website</Link></div> : null}
      {notifications ? <div className="iv-popover" ref={popover}><strong>Notifications</strong>{updates.error ? <><p>We couldn’t load your notifications right now.</p><button className="iv-text-link" onClick={() => void updates.mutate()}>Retry</button></> : !updates.data ? <p>{platform.live ? "Loading notifications…" : "Notifications are unavailable right now."}</p> : updates.data.items.length === 0 ? <p>No updates yet.</p> : updates.data.items.slice(0, 5).map(n => <div className="iv-notice-row" key={n.id}><Link href={notificationPath(n.href, n.eventKey)} onClick={() => setNotifications(false)}>{n.title}</Link><small>{n.body}</small>{!n.readAt ? <button className="iv-text-link" onClick={async () => { try { await api(`notifications/${n.id}/read`, { method: "PATCH" }); await updates.mutate(api<NonNullable<typeof updates.data>>("notifications"), { revalidate: false, throwOnError: true }).catch(() => platform.notify("The notification was marked as read. Refresh to see its updated status.")); } catch { platform.notify("Could not mark the notification as read."); } }}>Mark read</button> : null}</div>)}<Link href="/invest/notifications" onClick={() => setNotifications(false)}>View all notifications →</Link></div> : null}
    </div></header>
    <div className="iv-page-heading"><div><h1>{title}</h1><p>{subtitle}</p></div><div className="iv-heading-actions"><span className="iv-network" title="Test networks: BNB Smart Chain testnet, Ethereum Sepolia and TRON Nile. Send test USDT only."><i />{NETWORK_PILL}</span><Link className="iv-button" href="/invest/deposit"><Asset name="4b50f" width={16} />Deposit</Link><Link className="iv-button iv-primary" href={path.includes("/products/") ? "#invest" : "/invest/explore"}><Asset name="cf794" width={16} />Buy shares</Link></div></div>
    {!platform.live ? <div className="iv-service-banner" role="status">Investing is temporarily unavailable. Contact Support if this continues.</div> : null}
    {platform.live && page === "home" && kycNeeded ? <div className="iv-service-banner" role="status">{KYC_NOTICE} <a className="iv-text-link" href={platform.approvalOrigin} target="_blank" rel="noopener noreferrer">Verify in reID ↗</a></div> : null}
    <main className="iv-content">{children}</main>
  </div></div>;
}
export function Panel({ children, className = "", title, subtitle }: { children: ReactNode; className?: string; title?: string; subtitle?: string }) { return <section className={`iv-panel ${className}`}>{title ? <h2>{title}</h2> : null}{subtitle ? <p className="iv-muted iv-panel-subtitle">{subtitle}</p> : null}{children}</section>; }
export function Tag({ children, tone = "green" }: { children: ReactNode; tone?: string }) { return <span className={`iv-tag iv-tag-${tone}`}>{children}</span>; }
export function Initials({ name, tone = "blue" }: { name: string; tone?: string }) { return <span className={`iv-initials iv-initials-${tone}`}>{name}</span>; }
export function CopyButton({ value, children = "Copy address", copiedMessage = "Address copied to clipboard.", label = "address" }: { value: string; children?: ReactNode; copiedMessage?: string; label?: string }) {
  const [copied, setCopied] = useState<string | null>(null); const { notify } = useActionFeedback();
  const pending = useRef(false);
  useEffect(() => { if (!copied) return; const timer = setTimeout(() => setCopied(null), 2500); return () => clearTimeout(timer); }, [copied]);
  return <button type="button" className="iv-button iv-small" aria-live="polite" onClick={async () => {
    if (pending.current) return;
    pending.current = true;
    try { await window.navigator.clipboard.writeText(value); setCopied(value); notify(copiedMessage, { kind: "success" }); }
    catch { setCopied(null); notify(`Clipboard access is unavailable. Select and copy the ${label} shown.`); }
    finally { pending.current = false; }
  }}>{copied === value ? "Copied ✓" : children}</button>;
}
/**
 * `guarded`: outside clicks are ignored and Escape asks `onClose` instead of closing the dialog itself.
 * The browser can still close the dialog on its own (Chromium lets a repeated Escape through when there
 * was no user activation in between, whatever `cancel` does). `onDismissed` (default `onClose`) then
 * runs, so React state never keeps an invisible dialog mounted.
 */
export function Modal({ title, children, onClose, guarded = false, onDismissed }: { title: string; children: ReactNode; onClose: () => void; guarded?: boolean; onDismissed?: () => void }) {
  const ref = useRef<HTMLDialogElement>(null); const id = useId(); const { registerDialog } = useActionFeedback();
  const dismissed = useEffectEvent(() => (onDismissed ?? onClose)());
  useEffect(() => {
    const dialog = ref.current; if (!dialog) return;
    dialog.showModal(); const release = registerDialog(dialog);
    const closed = () => dismissed();
    dialog.addEventListener("close", closed);
    // Unmounting closes the dialog without reporting it as dismissed.
    return () => { dialog.removeEventListener("close", closed); release(); dialog.close(); };
  }, [registerDialog]);
  // A cancel the browser lets us prevent goes to `onClose`; one it does not ends in the close listener above.
  return <dialog ref={ref} className="iv-modal" onCancel={e => { if (!e.cancelable) return; e.preventDefault(); onClose(); }} aria-labelledby={id} onClick={e => { if (e.target === e.currentTarget && !guarded) onClose(); }}><div className="iv-modal-heading"><h2 id={id}>{title}</h2><button onClick={onClose} aria-label="Close dialog">×</button></div>{children}</dialog>;
}
type DataStateProps = { loading?: boolean; error?: unknown; empty?: boolean; onRetry?: () => void; children?: ReactNode; label?: string };
/** Load failures read as plain words; a specific, known reason (and any Support reference) is kept (Q14). */
function loadFailure(error: unknown, publicView: boolean) {
  if (error instanceof Error && (error as { transient?: unknown }).transient !== true) return error.message;
  const reference = error instanceof Error ? error.message.match(/ Support reference: [^ ]+\.$/)?.[0] ?? "" : "";
  return (publicView ? "We couldn’t load this right now. Please try again." : "We couldn’t load this right now. Your money stays in your reID wallet.") + reference;
}
/** Errors show once, on the page, never also as a toast. Only an expired session offers to reconnect. */
export function DataState({ publicView = false, ...props }: DataStateProps & { publicView?: boolean }) {
  return publicView ? <PublicDataState {...props} /> : <PrivateDataState {...props} />;
}
function PublicDataState({ loading, error, empty, onRetry, children, label }: DataStateProps) {
  if (error) return <div className="iv-form-error" role="alert"><p>{loadFailure(error, true)}</p>{onRetry && <button className="iv-button iv-small" onClick={onRetry}>Retry</button>}</div>;
  if (loading) return <div className="iv-loading-state" role="status"><span className="iv-skeleton" />{label || "Loading…"}</div>;
  if (empty) return <p className="iv-empty">{children || "No records yet."}</p>;
  return null;
}
function PrivateDataState({ loading, error, empty, onRetry, children, label }: DataStateProps) {
  const { live } = usePlatform();
  if (!live) return <p className="iv-empty">This information is unavailable right now.</p>;
  if (error) {
    const expired = (error as { status?: unknown }).status === 401;
    return <div className="iv-form-error" role="alert"><p>{loadFailure(error, false)}</p>{onRetry || expired ? <div className="iv-action-row">{onRetry ? <button className="iv-button iv-small" onClick={onRetry}>Retry</button> : null}{expired ? <Link href="/api/auth/reid/start">Reconnect with reID</Link> : null}</div> : null}</div>;
  }
  if (loading) return <div className="iv-loading-state" role="status"><span className="iv-skeleton" />{label || "Loading…"}</div>;
  if (empty) return <p className="iv-empty">{children || "No records yet."}</p>;
  return null;
}
export function Provenance({ source, block, updated, coverage }: { source?: string; block?: string; updated?: string; coverage?: HistoryCoverage }) { return <div className="iv-provenance"><p>{source || (block ? "Confirmed on-chain data" : "Awaiting data provenance")}{block ? ` · Block ${block}` : ""}{updated ? ` · Updated ${new Date(updated).toLocaleString()}` : ""}</p>{coverage && coverage.status !== "complete" ? <p role="status">{coverage.status === "pending" ? "History is still being indexed. Earlier activity may not be visible yet." : "History coverage is partial. Some earlier activity may not be visible yet."}</p> : null}</div>; }
