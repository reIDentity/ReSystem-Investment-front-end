"use client";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import { Blocks } from "@/components/blocks/Blocks";
import { Go } from "@/components/blocks/Pixel";
import { Segmented } from "@/components/blocks/Segmented";
import { Known, ProjectArt } from "@/components/project/ProjectDetail";
import { count, usdt } from "@/lib/format";
import type { SiteProduct } from "@/lib/platform/site-product";
import { ECOSYSTEM, ecosystemIcon } from "@/lib/site-content";
import { useSite } from "../SiteProvider";

const WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];
const word = (n: number) => WORDS[n] ?? String(n);

/** The heading only counts what can really be bought. */
function heading(products: SiteProduct[] | null, stale: boolean) {
  if (!products || stale || products.some(p => !p.comingSoon && p.stage === null)) return "Products open to investors.";
  const open = products.filter(p => p.open).length;
  if (open) return `${word(open)} ${open === 1 ? "product is" : "products are"} open to investors.`;
  if (!products.length) return "No products are listed right now.";
  return products.some(p => p.comingSoon) ? "The next sales open soon." : "No product is open to investors right now.";
}

function Panel({ product: p, night, onSeen }: { product: SiteProduct; night: boolean; onSeen: (id: string, ratio: number) => void }) {
  const { open } = useSite();
  const ref = useRef<HTMLElement>(null);
  const [out, setOut] = useState(false);

  useEffect(() => {
    const seen = new IntersectionObserver(([entry]) => {
      setOut(entry.intersectionRatio > 0.6);
      onSeen(p.id, entry.intersectionRatio);
    }, { threshold: [0, 0.3, 0.61, 0.75, 0.9, 1] });
    if (ref.current) seen.observe(ref.current);
    return () => { seen.disconnect(); onSeen(p.id, 0); };
  }, [p.id, onSeen]);

  const details = (event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    open("product", p.id);
  };

  return (
    <article className={`panel${night ? " panel--ink" : ""}`} ref={ref}>
      {/* The full page stays reachable: in a new tab, without JavaScript, and for search engines. */}
      <a className="panel__link" href={p.path} onClick={details}>
        <header>
          <h3 style={{ "--n": p.name.length } as CSSProperties}>{p.name}</h3>
          <p>{p.description}</p>
        </header>
        <ProjectArt product={p} out={out} />
        <dl>
          {p.comingSoon ? <div><dt>Sale</dt><dd>Coming soon</dd></div> : <>
            <div><dt>One share</dt><dd><Known value={p.price}>{usdt(p.price ?? 0)} <small>USDT</small></Known></dd></div>
            {p.open || p.available === null
              ? <div><dt>{p.approval ? "For approved investors" : "On sale"}</dt><dd><Known value={p.available}>{count(p.available ?? 0)} <small>shares</small></Known></dd></div>
              : <div><dt>Sale</dt><dd className="panel__words">{p.stage}</dd></div>}
          </>}
        </dl>
        {p.yield ? <p className="panel__yield">Indicative yield <b className="num">{p.yield}</b> a year, not guaranteed</p> : null}
      </a>
      {p.open
        ? <button type="button" className="panel__invest" onClick={() => open("invest", p.id)}><span>Invest in {p.name}</span><Go /></button>
        : <button type="button" className="panel__invest panel__invest--quiet" onClick={() => open("product", p.id)}><span>See {p.name}</span><Go /></button>}
    </article>
  );
}

export function Products() {
  const { products, stale, loading, retry, choose, product } = useSite();
  const [kind, setKind] = useState("All");
  const deck = useRef<HTMLDivElement>(null);
  const all = products ?? [];
  const kinds = ["All", ...new Set(all.map(p => p.category).filter((c): c is string => c !== null))];
  // A category can disappear with a refresh; its filter must not leave an empty page behind.
  const chosen = kinds.includes(kind) ? kind : "All";
  const list = chosen === "All" ? all : all.filter(p => p.category === chosen);
  const at = Math.max(0, list.findIndex(p => p.id === product?.id));

  // While swiping, the product in hand is the panel you can see most of. Wide screens show them all, so nothing changes there.
  const ratios = useRef<Record<string, number>>({});
  const seen = useCallback((id: string, ratio: number) => {
    ratios.current[id] = ratio;
    if (window.matchMedia("(min-width: 900px)").matches) return;
    const [best] = Object.entries(ratios.current).sort((a, b) => b[1] - a[1]);
    if (best && best[1] > 0.6) choose(best[0]);
  }, [choose]);

  return (
    <section id="explore" className="explore">
      <div className="wrap explore__head">
        <h2 className="title">{heading(products, stale)}</h2>
        {kinds.length > 2 ? <Segmented label="Filter products by category" value={chosen} options={kinds.map(k => [k, k] as const)}
          onChange={k => { setKind(k); deck.current?.scrollTo({ left: 0 }); }} /> : null}
      </div>

      {products === null || stale ? (
        <p className="wrap explore__state" role="status">
          {loading ? "Loading published products…" : <>{stale ? "Prices and sales could not be refreshed." : "Published products are unavailable right now."} <button type="button" className="btn btn--text" onClick={retry}>Try again</button></>}
        </p>
      ) : null}

      <div className="deck" ref={deck} tabIndex={0} role="region" aria-label="Products">
        {list.map(p => <Panel key={p.id} product={p} night={all.indexOf(p) % 2 === 1} onSeen={seen} />)}
        {products === null && loading ? <div className="panel panel--wait" aria-hidden="true"><Blocks shape="solid" yaw={40} tone={() => "white"} /></div> : null}
      </div>
      {list.length > 1 ? <div className="deck__dots" aria-hidden="true">{list.map((p, i) => <i key={p.id} className={i === at ? "is-on" : ""} />)}</div> : null}

      <div className="wall">
        <h3>One reID works across the whole reSystem ecosystem.</h3>
        <ul>
          {ECOSYSTEM.map(({ name, icon, glyph, kind: look = "" }) => (
            // eslint-disable-next-line @next/next/no-img-element -- small local SVG marks need no image optimisation
            <li key={name} className={look || undefined}><i><img src={ecosystemIcon(icon)} alt="" loading="lazy" width={34} height={34} />{glyph ? <img src={ecosystemIcon(glyph)} alt="" loading="lazy" width={18} height={17} /> : null}</i>{name}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}
