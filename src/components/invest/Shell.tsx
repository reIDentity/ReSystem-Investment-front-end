"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import type { NotificationPage } from "@/lib/platform/api.generated";
import { api } from "@/lib/platform/client";
import { notificationPath } from "@/lib/platform/notification-links";
import { routeResources } from "@/lib/platform/read-ahead";
import { Logo } from "../blocks/Logo";
import { Go, Pixel, type PixelIcon } from "../blocks/Pixel";
import { Sheet } from "../blocks/Sheet";
import { CopyButton, Loading, NetworkPill, Tag, useVerification } from "./InvestorUI";
import { usePlatform, useResource } from "./PlatformProvider";

type Entry = { slug: string; label: string; short?: string; icon: PixelIcon };
const HOME: Entry = { slug: "home", label: "Home", icon: "home" };
const EXPLORE: Entry = { slug: "explore", label: "Explore", icon: "explore" };
const EARNINGS: Entry = { slug: "earnings", label: "My earnings", short: "Earnings", icon: "revenue" };
const REFERRALS: Entry = { slug: "referrals", label: "Referrals", icon: "invite" };
const WALLET: Entry = { slug: "wallet", label: "Wallet", icon: "wallet" };
const ACTIVITY: Entry = { slug: "activity", label: "Activity", icon: "activity" };
const SUPPORT: Entry = { slug: "support", label: "Support", icon: "help" };
/** The dock has room for four pages. Everything else is one tap away, under More. */
const TABS = [HOME, EXPLORE, EARNINGS, WALLET];
/** Pages without an entry of their own belong to the one they are reached from. */
const OWNER: Record<string, string> = { products: "explore", deposit: "wallet", withdraw: "wallet", marketplace: "wallet" };
/** Pages that open with a coloured band. On phones the header lies on it. */
const TONES: Record<string, "blue" | "ink"> = { home: "blue", referrals: "blue", earnings: "ink" };

export type Offer = { name: string; text: string; label: string; href: string };
const DockOffer = createContext<(offer: Offer | null) => void>(() => {});
/** Puts a page's main action above the dock for as long as the page shows it. */
export function useDockOffer(offer: Offer | null) {
  const show = useContext(DockOffer);
  const { name, text, label, href } = offer ?? {};
  useEffect(() => {
    if (!name || !text || !label || !href) return;
    show({ name, text, label, href });
    return () => show(null);
  }, [show, name, text, label, href]);
}

/**
 * Header, dock, account and notifications. It lives in the layout, so it stays in place while pages change below it.
 */
export function InvestorShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const platform = usePlatform();
  const updates = useResource<NotificationPage>("notifications", 60000);
  // A sheet belongs to the page it was opened on, so following a link always closes it. It is forgotten there as well:
  // otherwise going back and forward again would open it by itself.
  const [sheet, setSheet] = useState<{ name: "account" | "notifications"; path: string } | null>(null);
  const shown = sheet?.path === path ? sheet.name : null;
  if (sheet && !shown) setSheet(null);
  const open = (name: "account" | "notifications") => setSheet({ name, path });
  const close = () => setSheet(null);
  // The last offer stays in place while its row folds away.
  const [offer, setOffer] = useState<Offer | null>(null);
  const [last, setLast] = useState<Offer | null>(null);
  if (offer && offer !== last) setLast(offer);

  const slug = path.split("/")[2] ?? "home";
  const active = OWNER[slug] ?? slug;
  const nav = [HOME, EXPLORE, EARNINGS, ...(platform.portal ? [REFERRALS] : []), WALLET, ACTIVITY, SUPPORT];
  const tab = TABS.findIndex(item => item.slug === active);
  const unread = updates.data?.items.filter(item => !item.readAt).length ?? 0;
  const initials = platform.user.name.split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join("").toUpperCase();

  function warmLink(target: EventTarget | null) {
    const anchor = (target as Element | null)?.closest?.("a[href]");
    if (!anchor) return;
    try {
      const url = new URL(anchor.getAttribute("href") || "", window.location.href);
      if (url.origin === window.location.origin) platform.prefetch?.(routeResources(url.pathname + url.search));
    } catch { /* A malformed link cannot interrupt navigation or the current view. */ }
  }

  return (
    <DockOffer.Provider value={setOffer}>
      <div className="invest" data-tone={TONES[slug]} onPointerOver={event => warmLink(event.target)} onFocusCapture={event => warmLink(event.target)}>
        {!platform.live ? <p className="iv-service-banner" role="status">Investing is temporarily unavailable. Contact Support if this continues.</p> : null}
        <div className="iv-stage">
          <header className="iv-header">
            <Link href="/invest/home" aria-label="reSystem Investment dashboard"><Logo /></Link>
            <nav aria-label="Investor navigation">
              {nav.map(({ slug: to, label }) => <Link key={to} href={`/invest/${to}`} prefetch={true} aria-current={active === to ? "page" : undefined}>{label}</Link>)}
            </nav>
            <button type="button" className="cell iv-notification" aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"} aria-haspopup="dialog" aria-expanded={shown === "notifications"} onClick={() => open("notifications")}>
              <Pixel icon="bell" />{unread ? <i aria-hidden="true" /> : null}
            </button>
            <button type="button" className="iv-account" aria-haspopup="dialog" aria-expanded={shown === "account"} onClick={() => open("account")}>
              <b aria-hidden="true">{initials}</b><span className="sr-only">Account menu for </span><span>{platform.user.name}<small>Connected with reID</small></span>
            </button>
          </header>
          {children}
        </div>

        <div className="dock dock--app" data-offer={offer ? "" : undefined}>
          <section className="dock__offer" aria-label="On sale" inert={offer ? undefined : true}>
            <div>
              <p><b>{last?.name}</b><span className="num">{last?.text}</span></p>
              {last ? <a className="btn" href={last.href}>{last.label}<Go /></a> : null}
            </div>
          </section>
          <nav aria-label="Main tabs" style={{ "--tabs": 5, "--at": tab < 0 ? 4 : tab } as CSSProperties}>
            <span className="dock__thumb" aria-hidden="true" />
            {TABS.map(({ slug: to, label, short, icon }) => <Link key={to} href={`/invest/${to}`} prefetch={true} aria-current={active === to ? "page" : undefined}><Pixel icon={icon} />{short ?? label}</Link>)}
            <button type="button" aria-haspopup="dialog" aria-expanded={shown === "account"} aria-current={tab < 0 ? "true" : undefined} onClick={() => open("account")}><Pixel icon="more" />More</button>
          </nav>
        </div>
      </div>

      <Sheet open={shown === "account"} onClose={close} title="Account"><Account unread={unread} active={active} close={close} /></Sheet>
      <Sheet open={shown === "notifications"} onClose={close} title="Notifications"><Updates updates={updates} close={close} /></Sheet>
    </DockOffer.Provider>
  );
}

function Account({ unread, active, close }: { unread: number; active: string; close: () => void }) {
  const platform = usePlatform();
  const router = useRouter();
  const { label } = useVerification();
  const { user } = platform;
  const pages = useMemo(() => [ACTIVITY, ...(platform.portal ? [REFERRALS] : []), { slug: "notifications", label: "Notifications", icon: "bell" } as Entry, SUPPORT], [platform.portal]);
  async function logout() {
    try {
      if (platform.live) { await api("auth/logout", { method: "POST" }); router.replace("/invest"); router.refresh(); return; }
      const form = document.createElement("form"); form.method = "post"; form.action = "/api/auth/reid/logout"; document.body.append(form); form.submit();
    } catch { platform.notify("Sign out could not be confirmed. Please retry."); }
  }
  return (
    <>
      <div className="iv-me">
        <strong>{user.name}</strong>
        <p>{label}</p>
        <NetworkPill />
        <div className="iv-me__wallet"><code>{user.wallet}</code><CopyButton value={user.wallet} /></div>
      </div>
      <ul className="iv-menu">
        {pages.map(({ slug, label: text, icon }) => (
          <li key={slug} className="iv-menu__page"><Link href={`/invest/${slug}`} onClick={close} aria-current={active === slug ? "page" : undefined}><Pixel icon={icon} />{text}{slug === "notifications" && unread ? <b className="num">{unread} new</b> : null}</Link></li>
        ))}
        <li><Link href="/invest/marketplace" onClick={close}><Pixel icon="shop" />Resale marketplace<Tag tone="neutral">Coming soon</Tag></Link></li>
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- a real page load takes the private data out of memory, and the back button can open the dashboard again */}
        <li><a href="/" onClick={close}><Pixel icon="site" />Back to website</a></li>
      </ul>
      <button type="button" className="btn btn--line btn--wide" onClick={() => void logout()}>Sign out</button>
    </>
  );
}

function Updates({ updates, close }: { updates: ReturnType<typeof useResource<NotificationPage>>; close: () => void }) {
  const platform = usePlatform();
  const items = updates.data?.items ?? [];
  async function read(id: string) {
    try {
      await api(`notifications/${id}/read`, { method: "PATCH" });
      await updates.mutate(api<NotificationPage>("notifications"), { revalidate: false, throwOnError: true }).catch(() => platform.notify("The notification was marked as read. Refresh to see its updated status."));
    } catch { platform.notify("Could not mark the notification as read."); }
  }
  return (
    <>
      {updates.error ? <div className="iv-form-error" role="alert"><p>We couldn’t load your notifications right now.</p><button type="button" className="chip" onClick={() => void updates.mutate()}>Retry</button></div>
        : !updates.data ? (platform.live ? <Loading>Loading notifications…</Loading> : <p className="iv-empty">Notifications are unavailable right now.</p>)
        : !items.length ? <p className="iv-empty">No updates yet.</p>
        : <ul className="iv-notices">
            {items.slice(0, 5).map(item => (
              <li key={item.id} className={item.readAt ? undefined : "is-new"}>
                <Link href={notificationPath(item.href, item.eventKey)} onClick={close}>{item.title}</Link>
                <p>{item.body}</p>
                {!item.readAt ? <button type="button" className="iv-text-link" onClick={() => void read(item.id)}>Mark read</button> : null}
              </li>
            ))}
          </ul>}
      <Link className="btn btn--ink btn--wide" href="/invest/notifications" onClick={close}>View all notifications<Go /></Link>
    </>
  );
}
