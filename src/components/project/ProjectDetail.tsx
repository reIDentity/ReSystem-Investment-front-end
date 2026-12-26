"use client";
import { useState, type ReactNode } from "react";
import { Blocks, type Tone } from "@/components/blocks/Blocks";
import { blocksForSale } from "@/components/blocks/Holding";
import { DRAWER, symbolOf } from "@/lib/blocks";
import { UNKNOWN, clock, count, percent, plural, usd, usdt } from "@/lib/format";
import { PHASE_STATE_LABELS } from "@/lib/platform/multichain-view";
import type { SiteProduct } from "@/lib/platform/site-product";

/** A figure the platform has not confirmed reads as unavailable, never as zero. */
export const Known = ({ value, children }: { value: unknown; children: ReactNode }) => (value === null || value === undefined ? <span aria-label="Unavailable">{UNKNOWN}</span> : <>{children}</>);

/** What a project's drawing says in words. */
export const projectArtLabel = (p: SiteProduct) => (p.reserved === null ? `${p.name}, drawn as 100 blocks` : `${blocksForSale(p.total, p.reserved)} of 100 blocks of ${p.name} are for investors`);

/** The project as its symbol: 100 blocks, with the part for investors pulled out in blue, or in pale blue while nobody can buy it. */
export function ProjectArt({ product: p, out = true, className }: { product: SiteProduct; out?: boolean; className?: string }) {
  const symbol = symbolOf(p.category);
  const sale = p.reserved === null ? 0 : blocksForSale(p.total, p.reserved);
  const waiting = p.comingSoon || (p.stage !== null && !p.open);
  return <Blocks className={className} shape={symbol} slide={{ n: sale || 20, by: DRAWER[symbol] }} out={out && sale > 0} tone={i => (i >= sale ? "white" : waiting ? "pale" : "blue")} label={projectArtLabel(p)} />;
}

/** The sale in a few words, for the project's facts. */
export function saleWords(p: SiteProduct) {
  if (p.comingSoon) return "Coming soon";
  if (p.open) return `${p.phase ? `${p.phase}, ` : ""}${p.approval ? "approval needed" : "open to everyone"}`;
  return p.stage;
}

export function ProjectFacts({ product: p }: { product: SiteProduct }) {
  return (
    <dl className="facts">
      <div><dt>Price per share</dt><dd><Known value={p.price}>{usdt(p.price ?? 0)} USDT</Known></dd></div>
      <div><dt>One share is</dt><dd>{percent(100 / p.total)} of {p.name}</dd></div>
      <div><dt>{p.open && p.phase ? "Open phase" : "Sale"}</dt><dd><Known value={saleWords(p)}>{saleWords(p)}</Known></dd></div>
      {p.minimum > 1 ? <div><dt>Minimum order</dt><dd>{plural(p.minimum, "share")}</dd></div> : null}
      <div><dt>Transfer lock</dt><dd>None</dd></div>
    </dl>
  );
}

type Holder = "sale" | "later" | "issued" | "reserved";
const TONES: Record<Holder, Tone> = { sale: "blue", later: "pale", issued: "ink", reserved: "white" };

/** Divides blocks between parts in proportion. Rounding each part alone could leave no block for what is on sale, though it fills one. */
function shareOut(blocks: number, parts: readonly number[]) {
  const all = parts.reduce((sum, n) => sum + n, 0) || 1;
  const exact = parts.map(n => (n / all) * blocks), whole = exact.map(Math.floor);
  const left = blocks - whole.reduce((sum, n) => sum + n, 0);
  const closest = exact.map((n, i) => [n - whole[i], i]).sort((a, b) => b[0] - a[0]).slice(0, left);
  for (const [, i] of closest) whole[i]++;
  return whole;
}

/** Every share of the project, drawn as 100 blocks and split by who holds it. */
export function ProjectHolders({ product: p }: { product: SiteProduct }) {
  const [focus, setFocus] = useState<Holder | null>(null);
  const known = p.issued !== null && p.available !== null && p.reserved !== null;
  const issued = p.issued ?? 0, available = p.available ?? 0, reserved = p.reserved ?? 0;
  const later = Math.max(0, p.total - reserved - issued - available);
  const part = (n: number) => percent((n / p.total) * 100);

  const sale = blocksForSale(p.total, p.reserved);
  const [saleBlocks, laterBlocks, issuedBlocks] = shareOut(sale, [available, later, issued]);
  const holders: [Holder, string, number, number][] = [
    ["sale", "On sale now", available, saleBlocks],
    ...(later ? [["later", "Not on sale right now", later, laterBlocks] as [Holder, string, number, number]] : []),
    ["issued", "Already issued", issued, issuedBlocks],
    ["reserved", "Reserved, not for sale", reserved, 100 - sale],
  ];
  // Whose block it is, in the order they lie in the drawing.
  const owner = holders.flatMap(([key, , , blocks]) => Array<Holder>(blocks).fill(key));

  return (
    <section className="holders">
      <h3>Who holds the {count(p.total)} shares</h3>
      {known ? (
        <div className="allocation">
          <Blocks shape="solid" yaw={40} slide={{ n: sale || 20, by: DRAWER.solid }} out={sale > 0} label={holders.map(([, text, n]) => `${text}: ${part(n)}`).join(", ")}
            tone={i => (focus && focus !== owner[i] ? "faint" : TONES[owner[i]])} />
          <ul>
            {holders.map(([key, text, n, blocks]) => (
              <li key={key}>
                <button type="button" aria-pressed={focus === key} onClick={() => setFocus(focus === key ? null : key)}>
                  <i className={`dot dot--${key}`} aria-hidden="true" />
                  <span>{text}<small>{plural(n, "share")}{n > 0 && !blocks ? ", less than one block" : ""}</small></span>
                  <b className="num">{part(n)}</b>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : <p className="note" role="status">The share count could not be read right now. It will appear here as soon as the platform answers.</p>}
    </section>
  );
}

/** Every sale phase with its price, how much is left and whether it can be bought. */
export function ProjectPhases({ product: p }: { product: SiteProduct }) {
  if (!p.phases.length) return null;
  return (
    <section className="phases">
      <h3>Sale phases</h3>
      <ul>
        {p.phases.map(phase => {
          const open = phase.state === "open" && !p.comingSoon;
          const sold = phase.left === null || !phase.shares ? 0 : (phase.shares - phase.left) / phase.shares;
          return (
            <li key={phase.number} className={open ? "is-open" : undefined}>
              <p className="phases__name"><b>{phase.name}</b><span>{p.comingSoon ? "Coming soon" : PHASE_STATE_LABELS[phase.state]}</span></p>
              <p className="phases__price"><Known value={phase.price}><span className="num">{usdt(phase.price ?? 0)}</span> USDT per share</Known></p>
              <span className="phases__bar" aria-hidden="true"><i style={{ width: `${sold * 100}%` }} /></span>
              <p className="fine"><Known value={phase.left}>{count(phase.left ?? 0)} of {plural(phase.shares, "share")}</Known> left. {phase.hni ? "For approved HNI investors." : phase.early ? "For approved early-access investors." : "For all investors."}</p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Confirmed revenue. `asking` while the page around it still reads it, or says itself that it could not. */
export function ProjectRevenue({ product: p, asking = false }: { product: SiteProduct; asking?: boolean }) {
  const r = p.revenue;
  const deposits = p.deposits?.slice(0, 5) ?? [];
  const words = r ? (r.funded ? null : "No revenue paid yet.") : asking || p.comingSoon ? null : "We couldn’t load revenue right now.";
  return (
    <section>
      <h3>Revenue so far</h3>
      {words ? <p className="detail__say">{words}</p> : null}
      <dl className="facts">
        <div><dt>Funded, all time</dt><dd><Known value={r}>{usd(r?.funded ?? 0)}</Known></dd></div>
        <div><dt>Funded, last 30 days</dt><dd><Known value={r?.last30}>{usd(r?.last30 ?? 0)}</Known></dd></div>
        <div><dt>Claimed by holders</dt><dd><Known value={r}>{usd(r?.claimed ?? 0)}</Known></dd></div>
        <div><dt>Indicative yield</dt><dd>{p.yield ? `${p.yield} a year` : "Not set"}</dd></div>
      </dl>
      {deposits.length ? (
        <ul className="deposits" aria-label="Latest confirmed deposits">
          {deposits.map(d => (
            <li key={d.id}>
              <span><b className="num">{d.amount}</b><small>{[d.network, d.at === null ? null : clock(d.at)].filter(Boolean).join(", ")}</small></span>
              {d.url ? <a className="chip" href={d.url} target="_blank" rel="noopener noreferrer" aria-label={`View the ${d.amount} deposit on its explorer`}>View</a> : null}
            </li>
          ))}
        </ul>
      ) : null}
      <p className="fine">The indicative yield is entered by the project operator and is not a guaranteed return. Earnings depend on revenue that is actually funded.</p>
    </section>
  );
}

export function ProjectContracts({ product: p }: { product: SiteProduct }) {
  const [copied, setCopied] = useState<number | null>(null);
  const contracts = p.networks.filter(network => network.contract);
  const copy = async (id: number, contract: string) => {
    try {
      await window.navigator.clipboard.writeText(contract);
      setCopied(id);
      setTimeout(() => setCopied(current => (current === id ? null : current)), 1800);
    } catch { /* The address is still on screen to select by hand. */ }
  };
  return (
    <section>
      <h3>Contracts</h3>
      {contracts.length ? <>
        <p className="fine">One project and one share supply, on every network below. Check each contract on its explorer.</p>
        <ul className="contracts">
          {contracts.map(({ id, name, contract, explorer }) => (
            <li key={id}>
              <span>{name}<code title={contract!}>{contract!.slice(0, 8)}…{contract!.slice(-6)}</code></span>
              <button type="button" className="chip" onClick={() => void copy(id, contract!)} aria-label={`Copy the ${name} address`}>{copied === id ? "Copied" : "Copy"}</button>
              {explorer ? <a className="chip" href={explorer} target="_blank" rel="noopener noreferrer" aria-label={`View the ${name} contract on its explorer`}>View</a> : null}
            </li>
          ))}
        </ul>
      </> : <p className="fine">{p.comingSoon ? "The contracts are published when the project launches." : "The contract addresses could not be read right now."}</p>}
    </section>
  );
}

export function ProjectDocuments({ product: p }: { product: SiteProduct }) {
  if (!p.documents.length) return null;
  return (
    <section>
      <h3>Documents</h3>
      <ul className="contracts">
        {p.documents.map(file => (
          <li key={file.url}><span>{file.name}</span><a className="chip" href={file.url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${file.name}`}>Open</a></li>
        ))}
      </ul>
    </section>
  );
}

/** Everything about one project. Used in the sheet and on the project's own page. */
export function ProjectDetail({ product, action }: { product: SiteProduct; action?: ReactNode }) {
  return (
    <div className="detail">
      <div className="detail__top">
        <div className="detail__art"><ProjectArt product={product} /></div>
        <p className="lead">{product.description}</p>
        {action}
      </div>
      <div className="detail__body">
        <ProjectFacts product={product} />
        <ProjectHolders product={product} />
        <ProjectPhases product={product} />
        <ProjectRevenue product={product} />
        <ProjectContracts product={product} />
        <ProjectDocuments product={product} />
      </div>
    </div>
  );
}
