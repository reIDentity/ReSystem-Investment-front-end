"use client";
import Link from "next/link";
import type { ReactNode } from "react";
import type { MultichainActivityResponse, MultichainPortfolioResponse, MultichainWalletResponse, ProjectPage } from "@/lib/platform/api.generated";
import { percent, plural } from "@/lib/format";
import { KYC_NOTICE, formatShares, totalShares, unitsPerBlockOf } from "@/lib/platform/portal";
import type { Project } from "@/lib/platform/types";
import { ART } from "@/lib/blocks";
import { Blocks } from "../blocks/Blocks";
import { Holding as HoldingArt, isCloseUp, sharesPerBlock } from "../blocks/Holding";
import { Go, Pixel } from "../blocks/Pixel";
import { ActivityRow } from "./Activity";
import { DataState, Figure, GoLink, Loading, NetworkPill, Panel, Tag, useVerification } from "./InvestorUI";
import { NetworkTowers } from "./NetworkTowers";
import { claimableOf, claimedOf, networkName, usdtFigure, usdtSix, type Holding } from "./networks";
import { usePlatform, useResource } from "./PlatformProvider";

type Resource = { isLoading: boolean; error?: unknown; data?: unknown; mutate: () => unknown };

/** One line of the summary: a figure and the page behind it. A figure that failed offers Retry in place. */
function Summary({ title, value, note, href, of }: { title: string; value: string | null; note: string; href: string; of: Resource }) {
  const words = (small: ReactNode) => <span><span className="iv-eyebrow">{title}</span><small>{small}</small></span>;
  if (of.error) return <div className="iv-kpi">{words(<>Couldn’t load – <button type="button" className="iv-text-link" onClick={() => void of.mutate()}>Retry</button></>)}<strong className="num" aria-label="Unavailable">—</strong></div>;
  const loading = of.isLoading && of.data === undefined;
  return <Link href={href} className="iv-kpi">{words(loading ? "Loading…" : note)}<strong className="num" aria-label={value === null || loading ? "Unavailable" : undefined}>{loading ? "—" : value ?? "—"}</strong><Pixel icon="arrow" /></Link>;
}

/** What was read of an amount. When a network is missing, the part that is known is still shown, and never as the whole. */
const Read = ({ sum }: { sum: { total: bigint; complete: boolean } }) => (sum.complete || sum.total > 0n ? <>{usdtFigure(sum.total)} USDT{sum.complete ? null : <small>Some networks could not be read</small>}</> : <>—</>);

function HoldingCard({ holding, project }: { holding: Holding; project?: Project }) {
  const claimable = claimableOf([holding]), claimed = claimedOf([holding]);
  const per = unitsPerBlockOf(holding);
  const shares = formatShares(holding.totalShares, per);
  const mine = Number(holding.totalShares) / per;
  const total = project && /^[1-9][0-9]*$/.test(project.maxFractions) ? Number(project.maxFractions) : null;
  const reserved = project?.reservedBlocks && /^[0-9]+$/.test(project.reservedBlocks) ? Number(project.reservedBlocks) : null;
  return (
    <article className="iv-holding">
      <div className="iv-holding__art">
        {total ? <HoldingArt total={total} reserved={reserved} shares={mine} label={`${shares} of ${plural(total, "share")} of ${holding.title}`} /> : <Blocks shape="solid" yaw={40} />}
        {total ? <p className="fine">{isCloseUp(total, mine) ? `One block is 1% of the project, or ${plural(sharesPerBlock(total), "share")}. Yours are blue.` : "The project in 100 blocks. Yours are blue."}</p> : null}
      </div>
      <div className="iv-holding__text">
        <header>
          <h3>{holding.title}</h3>
          <Tag tone={claimable.total > 0n ? "green" : "neutral"}>{claimable.total > 0n ? "To claim" : "Holding"}</Tag>
        </header>
        <p className="iv-holding__where">{holding.chains.map(c => networkName(c.network)).join(" · ")}</p>
        <dl className="facts">
          <div><dt>Shares</dt><dd>{shares}{total ? <small>{percent((mine / total) * 100)} of the project</small> : null}</dd></div>
          <div><dt>To claim</dt><dd><Read sum={claimable} /></dd></div>
          <div><dt>Claimed</dt><dd><Read sum={claimed} /></dd></div>
        </dl>
        <div className="iv-holding__actions">
          <Link className="btn btn--line" href="/invest/earnings">My earnings</Link>
          <GoLink className="btn--ink" href={`/invest/products/${holding.projectId}`}>Manage</GoLink>
        </div>
      </div>
    </article>
  );
}

function GetStarted() {
  return (
    <ol className="mini-steps iv-start" aria-label="Get started">
      <li><span><Link className="iv-text-link" href="/invest/deposit">Deposit</Link> USDT and a little fee coin (TRX / BNB / ETH)</span></li>
      <li><span><Link className="iv-text-link" href="/invest/explore">Choose a project</Link></span></li>
      <li><span>Buy shares</span></li>
    </ol>
  );
}

export function InvestorHome() {
  const { user, live, approvalOrigin } = usePlatform();
  const { needed } = useVerification();
  const wallet = useResource<MultichainWalletResponse>("multichain/wallet", 30000);
  const portfolio = useResource<MultichainPortfolioResponse>("multichain/portfolio", 30000);
  const activity = useResource<MultichainActivityResponse>("multichain/activity", 30000);
  const catalogue = useResource<ProjectPage>("projects");
  const w = wallet.error ? undefined : wallet.data;
  const items = portfolio.error ? undefined : portfolio.data?.items;
  const recent = activity.error ? undefined : activity.data?.items;
  const projects = new Map((catalogue.data?.items as Project[] | undefined)?.map(project => [project.id, project]));

  // The platform adds up what it could read. A total of 0 is only a balance when every network was read.
  const total = w ? usdtSix(w.usdtTotalAtomic, w.usdtTotalDecimals) : null;
  const balance = total || w?.complete ? total : null;
  const claimable = items ? claimableOf(items) : null;
  const claimNetworks = new Set((items ?? []).flatMap(h => h.chains.filter(c => (usdtSix(c.claimableAtomic, c.usdtDecimals) ?? 0n) > 0n).map(c => c.network))).size;
  const pending = recent?.filter(item => item.status === "pending").length;

  return (
    <main className="iv-page">
      <section className="iv-hero iv-hero--blue iv-home-hero on-blue">
        <div className="wrap">
          <NetworkPill />
          <h1>Welcome back, {user.name.split(/\s+/)[0]}</h1>
          <p className="iv-balance" role={wallet.error ? "alert" : undefined}><span className="iv-eyebrow">Wallet balance</span> {
            wallet.error ? <>Couldn’t load – <button type="button" className="iv-text-link" onClick={() => void wallet.mutate()}>Retry</button></>
              : !w ? (live ? "Loading…" : "Unavailable right now")
              : w.complete ? "across all networks" : "Some networks could not be read"
          }</p>
          <Link className="iv-balance__link" href="/invest/wallet" aria-label={balance === null ? "Open wallet" : `Open wallet: ${usdtFigure(balance)} USDT`}><Figure value={balance === null ? null : usdtFigure(balance)} unit="USDT" /></Link>
          <div className="iv-home-hero__art">{w && balance ? <NetworkTowers wallet={w} /> : w || wallet.error ? <Blocks id="fund" cells={ART.fund.cells} yaw={ART.fund.yaw} pitch={ART.fund.pitch} tone={i => (i < ART.fund.accent ? "ink" : "white")} /> : null}</div>
          <div className="iv-home-hero__actions">
            <Link className="btn" href="/invest/deposit">Deposit<Go /></Link>
            <Link className="btn btn--ink" href="/invest/explore">Buy shares<Go /></Link>
          </div>
        </div>
      </section>

      <div className="iv-content">
        <div className="iv-kpis">
          <Summary title="Available to claim" of={portfolio} href="/invest/earnings" value={claimable && (claimable.complete || claimable.total > 0n) ? `${usdtFigure(claimable.total)} USDT` : null}
            note={!claimable ? "Earnings in USDT" : !claimable.complete ? "Some networks could not be read" : claimNetworks ? `On ${plural(claimNetworks, "network")} – open My earnings` : "Nothing to claim yet"} />
          <Summary title="Shares held" of={portfolio} href="/invest/wallet" value={items ? totalShares(items) : null} note={items ? plural(items.length, "project") : "Across all projects"} />
          <Summary title="Pending" of={activity} href="/invest/activity" value={pending === undefined ? null : String(pending)} note={pending === undefined ? "Purchases and claims" : pending ? "Purchases and claims waiting" : "Nothing waiting"} />
        </div>
        {live && needed ? <p className="note iv-kyc" role="status">{KYC_NOTICE} <a className="iv-text-link" href={approvalOrigin} target="_blank" rel="noopener noreferrer">Verify in reID ↗</a></p> : null}

        <Panel title="Your holdings">
          {portfolio.isLoading ? <Loading>Loading your shares…</Loading> : <DataState error={portfolio.error} onRetry={() => void portfolio.mutate()} />}
          {items && items.length === 0 ? (
            <div className="iv-card iv-nothing" role="status">
              <strong>You don’t hold any shares yet</strong>
              <p>Explore projects and build your portfolio at your own pace.</p>
              <GoLink className="btn--ink" href="/invest/explore">Explore projects</GoLink>
            </div>
          ) : null}
          {items?.length ? <div className="iv-holdings">{items.map(holding => <HoldingCard key={holding.projectId} holding={holding} project={projects.get(holding.projectId)} />)}</div> : null}
        </Panel>

        <Panel title={recent && recent.length === 0 ? "Get started" : "Recent activity"} action={recent?.length ? <Link className="chip" href="/invest/activity">See all<span className="sr-only"> activity</span></Link> : null}>
          {activity.isLoading ? <Loading>Loading your activity…</Loading> : <DataState error={activity.error} onRetry={() => void activity.mutate()} />}
          {recent && recent.length === 0 ? <GetStarted /> : null}
          {recent?.length ? <ul className="iv-acts">{recent.slice(0, 5).map(item => <ActivityRow key={item.id} item={item} dated />)}</ul> : null}
        </Panel>

        <aside className="iv-soon">
          <strong>More projects coming soon</strong>
          <p>INFRA projects will appear here when INFRA launches.</p>
        </aside>
      </div>
    </main>
  );
}
