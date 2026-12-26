"use client";
import Link from "next/link";
import { useId } from "react";
import type { MultichainPortfolioResponse } from "@/lib/platform/api.generated";
import { ART, cellsOf } from "@/lib/blocks";
import { UNKNOWN, plural } from "@/lib/format";
import { formatShares, unitsPerBlockOf } from "@/lib/platform/portal";
import { Blocks } from "../blocks/Blocks";
import { Pixel } from "../blocks/Pixel";
import { DataState, Figure, GoLink, Loading, NetworkPill } from "./InvestorUI";
import { blocksOf } from "./NetworkTowers";
import { amount, atomic, claimableOf, claimedOf, networkName, unitsOn, usdtFigure, usdtSix, type Holding } from "./networks";
import { useResource } from "./PlatformProvider";
import { useReview, type Reviews } from "./Review";

type Chain = Holding["chains"][number];
type Total = ReturnType<typeof claimableOf>;

/** What can be claimed on one network. `null` is an amount that could not be read, which is not the same as nothing. */
const due = (chain: Chain) => (atomic(chain.claimableAtomic) ? BigInt(chain.claimableAtomic) : null);
const hasDue = (holding: Holding) => holding.chains.some(chain => (due(chain) ?? 0n) > 0n);
/** A total of which nothing could be read is unknown. It is never shown as zero. */
const figureOf = ({ total, complete }: Total) => (complete || total > 0n ? usdtFigure(total) : null);
const sharesOf = (quantity: string, perShare: number) => {
  const shares = atomic(quantity) ? formatShares(quantity, perShare) : UNKNOWN;
  return `${shares} ${shares === "1" ? "share" : "shares"}`;
};

/** An amount as text. One that is not known shows a dash, and is read out as a word. */
function Amount({ text }: { text: string | null }) {
  return text === null || text === UNKNOWN ? <><span aria-hidden="true">{UNKNOWN}</span><span className="sr-only">Unavailable</span></> : text;
}

/** 100 blocks as a beam: each slice across is a tenth. Listed from the right, front and ground, so the last block of either part stays in view. */
const BEAM = cellsOf([10, 2, 5]).sort((p, q) => q[0] - p[0] || q[2] - p[2] || p[1] - q[1]);

/** Everything earned so far. The part that is ready to claim stands a little apart from the part that was claimed. */
function Earned({ ready, claimed }: { ready: Total; claimed: Total }) {
  const all = ready.total + claimed.total;
  if (!ready.complete || !claimed.complete || all === 0n) return <Blocks id="claim" cells={ART.claim.cells} yaw={ART.claim.yaw} pitch={ART.claim.pitch} tone={i => (i < ART.claim.accent ? "white" : "char")} />;
  // The two parts always make 100, and neither is drawn as nothing while it is something.
  const blue = claimed.total > 0n ? Math.min(99, blocksOf(ready.total, all)) : 100;
  return (
    <figure>
      <Blocks id="earned" cells={BEAM} yaw={28} pitch={26} room={[11, 2, 5]} slide={{ n: blue, by: [1, 0, 0] }} tone={i => (i < blue ? "blue" : "white")} label={`${blue} of 100 blocks are ready to claim, ${100 - blue} are already claimed`} />
      <figcaption className="fine">Your earnings in 100 blocks. {blue ? "Blue is ready to claim." : "All of them are claimed."}</figcaption>
    </figure>
  );
}

/** One network: what is held there, what was claimed so far and what can be claimed now. */
function NetworkRow({ holding, chain, onClaim }: { holding: Holding; chain: Chain; onClaim: () => void }) {
  const ready = due(chain), name = networkName(chain.network);
  // An amount too small for six decimals can still be claimed, so it must not read as zero.
  const words = ready && usdtSix(chain.claimableAtomic, chain.usdtDecimals) === 0n ? "<0.000001 USDT" : amount(chain.claimableAtomic, chain.usdtDecimals, "USDT");
  return (
    <li>
      <b>{name}</b>
      <p><span className="num">{sharesOf(chain.shares, unitsOn(chain, holding))}</span> <span className="num">Claimed <Amount text={amount(chain.claimedAtomic, chain.usdtDecimals, "USDT")} /></span></p>
      {/* Only a verified zero reads "Nothing to claim yet"; an unknown amount keeps a disabled Claim (Q4). */}
      {ready === 0n ? <span className="iv-earned__none">Nothing to claim yet</span> : <>
        <strong className="num"><Amount text={words} /></strong>
        <button type="button" className="btn btn--ink btn--small" disabled={ready === null} aria-label={`Claim ${ready === null ? "" : `${words} `}from ${holding.title} on ${name}`} onClick={onClaim}>Claim</button>
      </>}
    </li>
  );
}

function Project({ holding, review, refresh }: { holding: Holding; review: Reviews; refresh: () => void }) {
  const id = useId();
  const own = figureOf(claimableOf([holding]));
  return (
    <article className="iv-earned" aria-labelledby={id}>
      <header>
        <div>
          <h2 id={id}><Link href={`/invest/products/${holding.projectId}`}>{holding.title}<Pixel icon="arrow" /></Link></h2>
          <p>{sharesOf(holding.totalShares, unitsPerBlockOf(holding))} on {plural(holding.chains.length, "network")}</p>
        </div>
        {holding.chains.length > 1 ? <p className="iv-earned__own"><strong className="num"><Amount text={own && `${own} USDT`} /></strong> to claim</p> : null}
      </header>
      <ul>
        {holding.chains.map(chain => (
          <NetworkRow key={chain.chainId} holding={holding} chain={chain}
            onClaim={() => review.open({ command: { type: "CLAIM", projectId: holding.projectId, chainId: chain.chainId }, network: networkName(chain.network), after: refresh })} />
        ))}
      </ul>
    </article>
  );
}

export function InvestorEarnings() {
  const portfolio = useResource<MultichainPortfolioResponse>("multichain/portfolio", 30000);
  const review = useReview();
  const items = portfolio.error ? undefined : portfolio.data?.items;
  const ready = claimableOf(items ?? []), claimed = claimedOf(items ?? []);
  const before = items ? figureOf(claimed) : null;
  const refresh = () => void portfolio.mutate();
  // Projects with something to claim come first. The rest keep their order.
  const projects = [...(items ?? [])].sort((a, b) => Number(hasDue(b)) - Number(hasDue(a)));

  return (
    <main className="iv-page">
      <section className="iv-hero iv-hero--ink iv-earn">
        <div className="wrap">
          <NetworkPill />
          <h1>My earnings</h1>
          <p className="iv-eyebrow">Available to claim</p>
          <Figure value={items ? figureOf(ready) : null} unit="USDT" />
          <p className="iv-earn__claimed">Claimed so far <b className="num"><Amount text={before && `${before} USDT`} /></b></p>
          {ready.complete && claimed.complete ? null : <p className="fine iv-earn__partly">Some amounts could not be read right now, so these totals may be incomplete.</p>}
          <div className="iv-earn__art">{portfolio.isLoading ? null : <Earned ready={ready} claimed={claimed} />}</div>
        </div>
      </section>

      <div className="iv-content">
        {review.waiting ? <p className="note iv-earn__waiting" role="status">{review.waiting.what} waiting for approval – <button type="button" className="iv-text-link" onClick={review.waiting.resume}>Continue</button></p> : null}
        {portfolio.isLoading ? <Loading>Loading your earnings…</Loading> : <DataState error={portfolio.error} onRetry={refresh} />}
        {items && items.length === 0 ? (
          <div className="iv-card iv-nothing" role="status">
            <strong>You don’t own any shares yet, so there is nothing to claim.</strong>
            <p>Earnings from the projects you own are paid in USDT on each network.</p>
            <GoLink className="btn--ink" href="/invest/explore">Explore projects</GoLink>
          </div>
        ) : null}
        {projects.map(holding => <Project key={holding.projectId} holding={holding} review={review} refresh={refresh} />)}
      </div>
      {review.dialog}
    </main>
  );
}
