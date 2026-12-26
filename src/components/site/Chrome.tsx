"use client";
import Link from "next/link";
import { useEffect, useState, type CSSProperties, type MouseEvent } from "react";
import { Logo } from "@/components/blocks/Logo";
import { Go, Pixel } from "@/components/blocks/Pixel";
import { plural, usdt } from "@/lib/format";
import { useSite } from "./SiteProvider";

type Item = "explore" | "revenue" | "calculate" | "account";
const ITEMS: [Item, string][] = [["explore", "Explore"], ["revenue", "Revenue"], ["calculate", "Calculate"], ["account", "Account"]];
// Sections that belong to each destination, in page order.
const OWNER: Record<string, Item> = { top: "explore", explore: "explore", ownership: "explore", revenue: "revenue", calculate: "calculate", how: "account", questions: "account", account: "account" };

/** The section in the middle of the screen. */
function useSection(enabled: boolean) {
  const [id, setId] = useState("top");
  useEffect(() => {
    if (!enabled) return;
    const seen = new IntersectionObserver(list => list.forEach(entry => { if (entry.isIntersecting) setId(entry.target.id); }), { rootMargin: "-50% 0px -49% 0px" });
    for (const key of Object.keys(OWNER)) { const section = document.getElementById(key); if (section) seen.observe(section); }
    return () => seen.disconnect();
  }, [enabled]);
  return id;
}

/** Header on every public page, plus the floating dock on phones and tablets. */
export function Chrome({ home = true, current }: { home?: boolean; current?: Item }) {
  const { product, shares, open } = useSite();
  const section = useSection(home);
  const active = current ?? OWNER[section];
  const at = Math.max(0, ITEMS.findIndex(([id]) => id === active));
  const clear = home && section === "top";

  // The invest row follows what the visitor is looking at.
  const buyable = product?.open && product.price !== null ? product : null;
  const offer = !buyable ? null
    : section === "calculate" ? `${plural(shares, "share")} for ${usdt(shares * buyable.price!)} USDT`
    : section === "explore" || current === "explore" ? `${usdt(buyable.price!)} USDT per share`
    : null;

  const signIn = (event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    open("connect");
  };
  const links = (icons: boolean) => ITEMS.map(([id, text]) => {
    const marked = active === id && (icons || section !== "top" || !home) ? "true" as const : undefined;
    const content = <>{icons ? <Pixel icon={id} /> : null}{text}</>;
    return home ? <a key={id} href={`#${id}`} aria-current={marked}>{content}</a> : <Link key={id} href={`/#${id}`} aria-current={marked}>{content}</Link>;
  });

  return (
    <>
      <header className={`top${clear ? " top--clear" : ""}`}>
        {home ? <a href="#top" aria-label="reSystem Investment home"><Logo /></a> : <Link href="/" aria-label="reSystem Investment home"><Logo /></Link>}
        <nav aria-label="Main">{links(false)}</nav>
        {/* A link, so it also works before the page is interactive and in a new tab. */}
        <Link className="btn btn--small top__signin" href="/invest" prefetch={false} onClick={signIn}>Sign in</Link>
        {buyable ? <button type="button" className="btn btn--small btn--blue top__invest" onClick={() => open("invest")}>Invest</button> : <Link className="btn btn--small btn--blue top__invest" href="/#explore">Explore</Link>}
      </header>

      <div className="dock" data-offer={offer ? "" : undefined}>
        <section className="dock__offer" aria-label="Your selection" inert={offer ? undefined : true}>
          <div>
            <p><b>{product?.name}</b><span className="num">{offer}</span></p>
            <button type="button" className="btn" onClick={() => open("invest")}>Invest<Go /></button>
          </div>
        </section>
        <nav aria-label="Main" style={{ "--at": at } as CSSProperties}>
          <span className="dock__thumb" aria-hidden="true" />
          {links(true)}
        </nav>
      </div>
    </>
  );
}
