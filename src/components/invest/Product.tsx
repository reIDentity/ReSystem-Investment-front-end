"use client";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { ChainsResponse, MultichainPortfolioResponse, MultichainRevenueResponse, ProjectSupplyResponse } from "@/lib/platform/api.generated";
import { usdt } from "@/lib/format";
import { verifiedLandingProject } from "@/lib/platform/landing-data";
import { formatShares, unitsPerBlockOf } from "@/lib/platform/portal";
import { siteProduct, type SiteProduct } from "@/lib/platform/site-product";
import type { Project } from "@/lib/platform/types";
import { Go } from "../blocks/Pixel";
import { ProjectArt, ProjectContracts, ProjectDocuments, ProjectFacts, ProjectHolders, ProjectPhases, ProjectRevenue } from "../project/ProjectDetail";
import { Checkout } from "./Checkout";
import { DataState, GoLink, NetworkPill, Tag } from "./InvestorUI";
import { amount, atomic, networkName, type Holding } from "./networks";
import { useResource } from "./PlatformProvider";
import { useReview, type Reviews } from "./Review";
import { useDockOffer } from "./Shell";
import { useNow } from "./useNow";

type ProjectResource = ReturnType<typeof useResource<Project>>;
type Choice = { shares?: string; network?: string };
/** Every share and percentage is counted from the total, so a record without one cannot be shown. The public site leaves it out as well. */
const NO_TOTAL = Object.assign(new Error("Project record without a share total"), { transient: true });

export function InvestorProduct({ id, ...choice }: { id: string } & Choice) {
  const project = useResource<Project>(`projects/${id}`);
  if (project.data && project.data.deploymentMode !== "MULTICHAIN") return (
    <main className="iv-page">
      <Top name={project.data.title} />
      <div className="iv-content">
        <div className="iv-card iv-nothing">
          <p>This project runs on INFRA, which is coming soon. Projects on BNB Smart Chain, Ethereum and TRON are open now.</p>
          <GoLink className="btn--ink" href="/invest/explore">Explore live projects</GoLink>
        </div>
      </div>
    </main>
  );
  return <MultichainProduct id={id} project={project} {...choice} />;
}

function Top({ name, product, known, owned }: { name: string; product?: SiteProduct; known?: boolean; owned?: string | null }) {
  const [tone, words] = !product ? [] : product.comingSoon ? ["neutral", "Coming soon"] as const : product.open ? ["blue", "Open for investment"] as const : ["neutral", known ? "Purchases closed" : "Availability unverified"] as const;
  return (
    <header className="iv-product__head">
      <div className="iv-product__crumb"><Link className="back" href="/invest/explore">All projects</Link><NetworkPill /></div>
      <h1 className="display">{name}</h1>
      {words || owned ? <p className="iv-product__state">{words ? <Tag tone={tone}>{words}</Tag> : null}{owned ? <span>You own {owned} {owned === "1" ? "share" : "shares"}</span> : null}</p> : null}
    </header>
  );
}

/** Whether an element is on screen. Unknown counts as seen, so nothing appears before it is needed. */
function useSeen(ref: RefObject<HTMLElement | null>, ready: boolean) {
  const [seen, setSeen] = useState(true);
  useEffect(() => {
    if (!ready || !ref.current || typeof IntersectionObserver === "undefined") return;
    const watch = new IntersectionObserver(([entry]) => setSeen(entry.isIntersecting), { rootMargin: "0px 0px -35% 0px" });
    watch.observe(ref.current);
    return () => watch.disconnect();
  }, [ref, ready]);
  return seen;
}

function MultichainProduct({ id, project, ...choice }: { id: string; project: ProjectResource } & Choice) {
  const supply = useResource<ProjectSupplyResponse>(`projects/${id}/supply`, 15000);
  const chains = useResource<ChainsResponse>("chains", 0);
  const portfolio = useResource<MultichainPortfolioResponse>("multichain/portfolio", 15000);
  const revenue = useResource<MultichainRevenueResponse>(`projects/${id}/multichain/revenue`, 60000);
  const now = useNow();
  const review = useReview();
  const checkout = useRef<HTMLElement>(null);
  const arrived = useRef(false);

  // A failed refresh keeps the project and its networks, so what was typed into the checkout stays. Prices and amounts are never kept.
  const counted = atomic(project.data?.maxFractions) && BigInt(project.data.maxFractions) > 0n;
  const p = counted ? project.data : undefined;
  const s = supply.error ? undefined : supply.data;
  const income = revenue.error ? undefined : revenue.data;
  // Revenue is read on the server's clock, so a fresh answer can be a little ahead of this page's own time.
  const row = p ? verifiedLandingProject(p, s ?? null, income ?? null, Math.max(now, Date.parse(income?.readAt ?? "") || 0)) : null;
  const product = row ? siteProduct(row, [row]) : undefined;
  const holding = portfolio.error ? undefined : portfolio.data?.items.find(item => item.projectId === id);
  const per = unitsPerBlockOf(holding) !== 1 ? unitsPerBlockOf(holding) : unitsPerBlockOf(p);
  const owned = holding && atomic(holding.totalShares) && BigInt(holding.totalShares) > 0n ? formatShares(holding.totalShares, per) : null;
  // The first answers decide what the page can say. Asking again after a failure leaves the page as it is.
  const reading = [supply, chains].some(resource => resource.isLoading && !resource.error);
  const ready = Boolean(product) && !reading;
  const refresh = () => { void supply.mutate(); void portfolio.mutate(); };

  const seen = useSeen(checkout, ready);
  useDockOffer(product?.open && product.price !== null && !seen ? { name: product.name, text: `${usdt(product.price)} USDT per share`, label: "Buy shares", href: "#invest" } : null);

  // Another project's page can still be in the background, so only the page on screen owns the anchor.
  useLayoutEffect(() => {
    const section = checkout.current;
    if (!section) return;
    section.id = "invest";
    return () => section.removeAttribute("id");
  }, [ready]);
  // A link to #invest arrives before there is anything to scroll to.
  useEffect(() => {
    if (!ready || arrived.current) return;
    arrived.current = true;
    if (window.location.hash === "#invest") checkout.current?.scrollIntoView();
  }, [ready]);

  return (
    <main className="iv-page iv-product">
      <Top name={p?.title ?? "Project details"} product={ready ? product : undefined} known={Boolean(product?.stage)} owned={owned} />
      <div className="iv-product__wait"><DataState label="Loading this project…" loading={project.isLoading || reading} error={project.error || (project.data && !counted && NO_TOTAL) || supply.error || (!chains.data && chains.error)} onRetry={() => { void project.mutate(); void supply.mutate(); void chains.mutate(); }} /></div>
      {product && p && ready ? <>
        <section className="iv-product__intro">
          <div className="detail__art"><ProjectArt product={product} /></div>
          <div>
            <p className="lead">{product.description}</p>
            <ProjectFacts product={product} />
            {product.open ? <a className="btn btn--blue iv-product__cta" href="#invest">Buy shares<Go /></a> : null}
          </div>
        </section>

        <section className={`iv-buy${product.comingSoon ? " iv-buy--soon" : ""}`} ref={checkout}>
          <div className="wrap">
            <h2>{product.comingSoon ? "Not on sale yet" : "Choose your shares"}</h2>
            {/* Share counts that contradict each other are shown as unknown above, and nothing is sold from them either. */}
            <Checkout project={p} supply={product.available === null ? undefined : s} chains={chains.data?.chains} now={now} review={review} refresh={refresh} {...choice} />
          </div>
        </section>

        <div className="detail iv-product__detail">
          <h2 className="sr-only">About {product.name}</h2>
          {portfolio.error ? <section className="iv-yours"><h3>Your shares on each network</h3><DataState error={portfolio.error} onRetry={() => void portfolio.mutate()} /></section>
            : owned && holding ? <Yours holding={holding} chains={chains.data?.chains} per={per} review={review} refresh={refresh} /> : null}
          <ProjectHolders product={product} />
          <ProjectPhases product={product} />
          <div className="iv-product__revenue"><ProjectRevenue product={product} asking={revenue.isLoading || Boolean(revenue.error)} /><DataState label="Loading revenue…" loading={revenue.isLoading} error={revenue.error} onRetry={() => void revenue.mutate()} /></div>
          <div><ProjectContracts product={product} /><ProjectDocuments product={product} /></div>
        </div>
      </> : null}
      {review.dialog}
    </main>
  );
}

/** What this investor holds of the project, network by network, with anything there is to claim. */
function Yours({ holding, chains, per, review, refresh }: { holding: Holding; chains?: ChainsResponse["chains"]; per: number; review: Reviews; refresh: () => void }) {
  return (
    <section className="iv-yours">
      <h3>Your shares on each network</h3>
      <ul className="iv-rows">
        {holding.chains.map(chain => {
          const name = networkName(chain.network, chains?.find(c => c.chainId === chain.chainId)?.name), open = atomic(chain.claimableAtomic) && BigInt(chain.claimableAtomic) > 0n;
          // The contracts of one project can count in different units, so each network says its own.
          const shares = atomic(chain.shares) ? formatShares(chain.shares, chain.unitsPerBlock ? unitsPerBlockOf(chain) : per) : null;
          return (
            <li key={chain.chainId}>
              <span><b>{name}</b><small>{shares ? `${shares} ${shares === "1" ? "share" : "shares"}` : "—"}</small></span>
              <span className="iv-yours__claim"><span><b className="num">{amount(chain.claimableAtomic, chain.usdtDecimals, "USDT")}</b><small>To claim</small></span>
                {open ? <button type="button" className="btn btn--ink btn--small" aria-label={`Claim ${amount(chain.claimableAtomic, chain.usdtDecimals, "USDT")} on ${name}`} onClick={() => review.open({ command: { type: "CLAIM", projectId: holding.projectId, chainId: chain.chainId }, network: name, after: refresh })}>Claim</button> : null}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
