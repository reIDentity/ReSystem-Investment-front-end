"use client";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { MultichainPortfolioResponse, ProjectPage, ProjectSupplyResponse } from "@/lib/platform/api.generated";
import { multichainSaleLimit, multichainState, saleStage, SALE_STAGE_LABELS } from "@/lib/platform/multichain-view";
import type { Project } from "@/lib/platform/types";
import { percentage, units } from "@/lib/platform/money";
import { COMING_SOON_LABEL, formatShares, isComingSoon, minimumBlocks, unitsPerBlockOf } from "@/lib/platform/portal";
import { api } from "@/lib/platform/client";
import { projectArtworkUrl } from "@/lib/platform/media";
import { useResource } from "./PlatformProvider";
import { DataState, InvestorShell, Tag } from "./InvestorUI";
import "./HomeExplore.css";
import "./Explore.css";

const CATEGORIES = ["All", "Finance", "Real-world assets", "Identity", "Services", "Infrastructure"] as const;
type Category = (typeof CATEGORIES)[number];
/** Most catalogue pages a category view will follow; the backend serves 50 projects per page. */
const MAX_CATALOGUE_PAGES = 20;

/** "All" plus only the categories that have at least one project in the complete catalogue. */
export function nonEmptyCategories(projects: readonly { category?: string | null }[]): Category[] {
  return CATEGORIES.filter(name => name === "All" || projects.some(project => project.category === name));
}

export function ProjectCard({ project, ownedQuantity }: { project: Project; ownedQuantity?: string }) {
  const multichain = project.deploymentMode === "MULTICHAIN";
  // Coming soon cards use the existing INFRA coming-soon card: a stage tag and no sale figures.
  const comingSoon = isComingSoon(project);
  const shared = useResource<ProjectSupplyResponse>(multichain && !comingSoon ? `projects/${project.id}/supply` : null, 60000);
  const [now] = useState(() => Date.now());
  const image = project.media?.find(m => m.mimeType.startsWith("image/") && /^[a-zA-Z0-9]{32,120}$/.test(m.cid));
  const sharedSupply = shared.error ? undefined : shared.data;
  const supply = sharedSupply ? multichainState(sharedSupply) : undefined;
  const sale = sharedSupply ? multichainSaleLimit(sharedSupply, now) : undefined;
  const current = sale?.current;
  const issued = supply ? percentage(supply.totalSupply, project.maxFractions) : "—";
  const price = current?.priceUsdtMicros ?? null;
  const minBlocks = minimumBlocks(project);
  const minimumCost = price != null && /^[0-9]+$/.test(price) ? units((BigInt(price) * BigInt(minBlocks)).toString(), 6) : null;
  const owned = ownedQuantity && /^[0-9]+$/.test(ownedQuantity) && BigInt(ownedQuantity) > 0n;
  const stage = sharedSupply ? saleStage(sharedSupply, now) : null;
  const stageLabel = !multichain ? "INFRA · coming soon" : comingSoon ? COMING_SOON_LABEL : stage ? SALE_STAGE_LABELS[stage] : shared.isLoading ? "Checking sales…" : "Sales status unavailable";
  const stageTone = !comingSoon && (stage === "presale" || stage === "public") ? "green" : "neutral";
  return <Link className="iv-product-card iv-explore-card" href={`/invest/products/${project.id}`}>
    <div className="iv-product-placeholder iv-explore-image">{image ? <Image src={projectArtworkUrl(project.id, image.cid)} alt={project.title} width={640} height={360} unoptimized /> : <span className="sr-only">Project image not supplied</span>}<span className="iv-explore-tags"><Tag tone={stageTone}>{stageLabel}</Tag>{owned ? <Tag tone="dark">You own {formatShares(ownedQuantity, unitsPerBlockOf(project))}</Tag> : null}</span><span className="iv-explore-project-mark" aria-hidden="true" /></div>
    <h2>{project.title}</h2><small>{project.location || ""}</small><p>{project.description}</p>
    {multichain && !comingSoon ? <>
      <div className="iv-product-supply"><span>{issued === "—" ? shared.isLoading ? "Loading supply…" : "Supply unavailable" : `${issued} sold`}</span><span>{supply?.remainingSupply != null ? `${units(supply.remainingSupply, 0)} shares left` : "—"}</span></div>
      <div className="iv-progress" aria-hidden="true">{issued !== "—" ? <span style={{ width: issued }} /> : null}</div>
      {sale && <p>{sale.limit > 0n ? `${units(sale.limit.toString(), 0)} shares available at this price` : "Not on sale right now"}{minBlocks > 1 && minimumCost ? ` · Min. ${minBlocks} shares ≈ ${minimumCost} USDT` : ""}</p>}
      <div className="iv-product-revenue"><span>Price per share</span><strong>{price != null ? `${units(price, 6)} USDT` : "—"}</strong></div>
    </> : null}
  </Link>;
}

/**
 * Every catalogue page after the first, followed only when the catalogue has more than one page.
 * `failed` means a later page could not be read (or the catalogue is longer than the pages followed);
 * `retry` reads them again, and `retrying` is true while it does.
 */
function useRemainingCatalogue(first: ProjectPage | undefined) {
  const [loaded, setLoaded] = useState<{ from: string; attempt: number; items: Project[]; complete: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const from = first?.nextCursor ?? null;
  useEffect(() => {
    if (!from) return;
    let cancelled = false;
    (async () => {
      const items: Project[] = [];
      let cursor: string | null = from;
      for (let page = 1; cursor && page < MAX_CATALOGUE_PAGES; page++) {
        const next: ProjectPage = await api<ProjectPage>(`projects?cursor=${encodeURIComponent(cursor)}`);
        items.push(...(next.items as Project[]));
        cursor = next.nextCursor;
      }
      if (!cancelled) setLoaded({ from, attempt, items, complete: !cursor });
    })().catch(() => { if (!cancelled) setLoaded({ from, attempt, items: [], complete: false }); });
    return () => { cancelled = true; };
  }, [from, attempt]);
  const retry = () => setAttempt(value => value + 1);
  if (!first || first.nextCursor === null) return { items: [] as Project[], complete: true, failed: false, retrying: false, retry };
  const same = loaded && loaded.from === from ? loaded : null;
  if (same && same.attempt === attempt) return { items: same.items, complete: same.complete, failed: !same.complete, retrying: false, retry };
  return { items: [] as Project[], complete: false, failed: false, retrying: Boolean(same && !same.complete), retry };
}

/** Shown when a category is chosen but the rest of the catalogue could not be read. */
const CATALOGUE_UNAVAILABLE = Object.assign(new Error("Project catalogue unavailable"), { transient: true });

export function InvestorExplore() {
  const [cursor, setCursor] = useState<string | null>(null);
  const [chosen, setCategory] = useState<Category>("All");
  // The first page always loads; it also anchors the complete catalogue used for categories.
  const firstPage = useResource<ProjectPage>("projects");
  const projects = useResource<ProjectPage>(`projects${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`);
  const portfolio = useResource<MultichainPortfolioResponse>("multichain/portfolio");
  const holdings = new Map((portfolio.error ? [] : portfolio.data?.items || []).map(holding => [holding.projectId, holding.totalShares]));
  const items = (projects.error ? [] : projects.data?.items || []) as Project[];
  const first = firstPage.error ? undefined : firstPage.data;
  const rest = useRemainingCatalogue(first);
  // Categories are filtered across the complete catalogue, so a match on a later page is never missed.
  const catalogue = first && rest.complete ? [...(first.items as Project[]), ...rest.items] : null;
  // If the rest of the catalogue could not be read, every category stays available and says so with Retry,
  // instead of the tabs silently disappearing.
  const categories = catalogue ? nonEmptyCategories(catalogue) : rest.failed || rest.retrying ? [...CATEGORIES] : (["All"] as Category[]);
  const category: Category = categories.includes(chosen) ? chosen : "All";
  const filtering = category !== "All";
  const shown = filtering ? (catalogue ?? []).filter(project => project.category === category) : items;
  const ready = filtering ? catalogue !== null : !!projects.data && !projects.error;
  return <InvestorShell page="explore" title="Explore projects" subtitle="Pick a project to see what it does, how it earns and what you could get">
    <div className="iv-explore-page">
      <div className="iv-tabs iv-categories" role="tablist" aria-label="Project category">{categories.map(name => <button key={name} role="tab" aria-selected={category === name} onClick={() => setCategory(name)}>{name}</button>)}</div>
      <DataState label="Loading projects…" loading={projects.isLoading} error={projects.error} onRetry={() => void projects.mutate()} />
      {filtering && !catalogue ? <DataState label="Loading projects…" loading={rest.retrying} error={rest.failed ? CATALOGUE_UNAVAILABLE : undefined} onRetry={rest.retry} /> : null}
      {ready && shown.length === 0 ? <section className="iv-explore-empty"><h2>Discover your next investment</h2><p>Published projects will appear here when they’re ready.</p></section> : null}
      <div className="iv-products iv-explore-grid">{shown.map(project => <ProjectCard key={project.id} project={project} ownedQuantity={holdings.get(project.id)} />)}</div>
      {!filtering && projects.data && !projects.error && (cursor || projects.data.nextCursor) ? <div className="iv-explore-pagination"><div>{cursor ? <button className="iv-button" onClick={() => setCursor(null)}>First page</button> : null}{projects.data.nextCursor ? <button className="iv-button iv-primary" onClick={() => setCursor(projects.data!.nextCursor)}>Next projects →</button> : null}</div></div> : null}
    </div>
  </InvestorShell>;
}
