"use client";
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { MultichainPortfolioResponse, ProjectPage, ProjectSupplyResponse } from "@/lib/platform/api.generated";
import { count, percent, plural } from "@/lib/format";
import { api } from "@/lib/platform/client";
import { landingPriceUsdtAtomic, verifiedLandingProject } from "@/lib/platform/landing-data";
import { digitsOf } from "@/lib/platform/money";
import { currentPhase } from "@/lib/platform/multichain-view";
import { COMING_SOON_LABEL, formatShares, isComingSoon, liveFirst, unitsPerBlockOf } from "@/lib/platform/portal";
import { siteProduct, type SiteProduct } from "@/lib/platform/site-product";
import type { Project } from "@/lib/platform/types";
import { Blocks } from "../blocks/Blocks";
import { blocksForSale } from "../blocks/Holding";
import { Go } from "../blocks/Pixel";
import { Segmented } from "../blocks/Segmented";
import { Known, ProjectArt, projectArtLabel, saleWords } from "../project/ProjectDetail";
import { DataState, GoLink, Loading, PageHead, Tag, type TagTone } from "./InvestorUI";
import { atomic, type Holding } from "./networks";
import { useResource } from "./PlatformProvider";
import { useNow } from "./useNow";

const CATEGORIES = ["All", "Finance", "Real-world assets", "Identity", "Services", "Infrastructure"] as const;
type Category = (typeof CATEGORIES)[number];
/** Most catalogue pages a category view will follow; the backend serves 50 projects per page. */
const MAX_CATALOGUE_PAGES = 20;

/** "All" plus only the categories that have at least one project in the complete catalogue. */
export function nonEmptyCategories(projects: readonly { category?: string | null }[]): Category[] {
  return CATEGORIES.filter(name => name === "All" || projects.some(project => project.category === name));
}

/** Where a sale stands. "waiting" is a project that cannot be bought yet, and "unknown" one that could not be read. */
type Sale = "waiting" | "open" | "closed" | "loading" | "unknown";
const onInfra = (project: Project) => project.deploymentMode !== "MULTICHAIN";

/** Blue only when everyone can buy. */
function stateTag(project: Project, p: SiteProduct, sale: Sale): readonly [TagTone, string] {
  if (sale === "waiting") return ["neutral", onInfra(project) ? "INFRA · coming soon" : COMING_SOON_LABEL];
  if (sale === "loading") return ["neutral", "Checking sales…"];
  if (sale === "unknown" || p.stage === null) return ["neutral", "Sales status unavailable"];
  if (sale === "closed") return ["neutral", p.stage];
  return p.approval ? ["amber", "Approval needed"] : ["blue", p.stage];
}

/** The project's blocks. Blue ones can be bought right now, so a sale that is closed or not known leaves them all white. */
function OfferArt({ product: p }: { product: SiteProduct }) {
  // ProjectArt pulls out everything that is not reserved. Here only the open phase counts, and it always shows as one block at least.
  const drawn = { ...p, reserved: p.open && p.available !== null ? p.total - Math.max(p.available, p.total / 100) : null };
  const label = drawn.reserved === null ? projectArtLabel(drawn) : `${blocksForSale(p.total, drawn.reserved)} of 100 blocks of ${p.name} are on sale now`;
  return (
    <figure className="iv-offer__art">
      <div role="img" aria-label={label}><ProjectArt product={drawn} /></div>
      {p.open ? <figcaption className="fine">Blue blocks are on sale now. One block is 1%.</figcaption> : null}
    </figure>
  );
}

/** One figure that helps to decide. A dash stands for a figure that is not known. */
function Fact({ label, value, unit, className, children }: { label: string; value: string | null; unit?: string; className?: string; children?: ReactNode }) {
  return (
    <div className={className}>
      <dt>{label}</dt>
      <dd className="iv-offer__figure" style={{ "--n": Math.max(3, value?.length ?? 0) } as CSSProperties}><Known value={value}><b className="num">{value}</b> {unit ? <small>{unit}</small> : null}</Known></dd>
      {children}
    </div>
  );
}

/** How much of the open phase is left, or why there is nothing to count. */
function Left({ product: p, supply, sale, now, retry }: { product: SiteProduct; supply: ProjectSupplyResponse | null; sale: Sale; now: number; retry: () => void }) {
  // Early access and the public sale can both be open. The price above belongs to the one that sells, so its count does too.
  const read = supply ? currentPhase(supply, now) : undefined;
  const phase = p.phases.find(item => item.state === "open" && item.number === read?.number);
  if (sale === "closed") return <div className="iv-offer__left"><dt>Sale</dt><dd className="iv-offer__words">Not on sale right now</dd></div>;
  if (sale !== "open" || !phase || phase.left === null) return (
    <Fact className="iv-offer__left" label="Left in this phase" value={null}>
      <dd className="fine">{sale === "loading" ? "Loading supply…" : <>Supply unavailable – <button type="button" className="iv-text-link" onClick={retry}>Retry</button></>}</dd>
    </Fact>
  );
  // Read from the phase itself: shares held for a purchase that is not finished are neither left nor sold.
  // More sold than are gone cannot be true, so then nothing is said about it.
  const sold = read && Number(read.sold) <= phase.shares - phase.left ? (Number(read.sold) / phase.shares) * 100 : null;
  return (
    <Fact className="iv-offer__left" label="Left in this phase" value={count(phase.left)} unit={`of ${plural(phase.shares, "share")}`}>
      <dd className="fine iv-offer__sold">
        <i aria-hidden="true">{sold ? <b style={{ "--sold": `${sold}%` } as CSSProperties} /> : null}</i>
        {sold === null ? null : <span>{percent(sold)} sold</span>}
        <span>{p.approval ? `${phase.name}, for approved ${phase.hni ? "HNI" : "early-access"} investors` : saleWords(p)}</span>
      </dd>
    </Fact>
  );
}

/** One project. `half` is one of two next to each other on a wide screen, where the drawing then stands above the words. */
function Offer({ project, holding, now, half }: { project: Project; holding?: Holding; now: number; half: boolean }) {
  const name = useId();
  const waiting = onInfra(project) || isComingSoon(project);
  // A project that cannot be bought yet has no sale to read.
  const supply = useResource<ProjectSupplyResponse>(waiting ? null : `projects/${project.id}/supply`, 60000);
  const read = supply.error ? null : supply.data ?? null;
  const row = verifiedLandingProject(project, read, null, now);
  const p = siteProduct(row, [row]);
  const sale: Sale = waiting ? "waiting" : p.open ? "open" : p.available === 0 ? "closed" : supply.isLoading ? "loading" : "unknown";
  const [tone, state] = stateTag(project, p, sale);
  const per = unitsPerBlockOf(holding) !== 1 ? unitsPerBlockOf(holding) : unitsPerBlockOf(project);
  const owned = holding && atomic(holding.totalShares) && BigInt(holding.totalShares) > 0n ? formatShares(holding.totalShares, per) : null;
  // Printed to the last digit, as checkout does: rounded to cents, 0.015 would read as 0.02.
  // The price of an INFRA project is only its first reference value, so it is not shown before that sale exists.
  const price = onInfra(project) ? null : landingPriceUsdtAtomic(row.project);
  const least = price !== null && p.minimum > 1 ? digitsOf("USDT", (BigInt(price) * BigInt(p.minimum)).toString(), 6) : null;

  return (
    <article className={`iv-offer${half ? " iv-offer--half" : ""}${waiting ? " iv-offer--soon" : ""}`} data-open={p.open ? "" : undefined} aria-labelledby={name}>
      <h2 className="iv-offer__name" id={name} style={{ "--n": project.title.length } as CSSProperties}>{project.title}</h2>
      <p className="iv-offer__state"><Tag tone={tone}>{state}</Tag>{owned ? <span>You own {owned} {owned === "1" ? "share" : "shares"}</span> : null}</p>
      <OfferArt product={p} />
      <div className="iv-offer__about">{project.location ? <p className="iv-offer__where">{project.location}</p> : null}<p>{project.description}</p></div>
      {!waiting || price !== null || p.yield ? (
        <dl className="iv-offer__facts">
          {waiting && price === null ? null : (
            <Fact label="Price per share" value={price === null ? null : digitsOf("USDT", price, 6)} unit="USDT">{least ? <dd className="fine">Min. {count(p.minimum)} shares ≈ {least} USDT</dd> : null}</Fact>
          )}
          {p.yield ? <Fact label="Indicative yield" value={p.yield}><dd className="fine">a year, not guaranteed</dd></Fact>
            : waiting ? null : <div><dt>Indicative yield</dt><dd className="iv-offer__words">Not set</dd></div>}
          {waiting ? null : <Left product={p} supply={read} sale={sale} now={now} retry={() => void supply.mutate()} />}
        </dl>
      ) : null}
      <GoLink className={`iv-offer__go ${waiting ? "btn--line" : "btn--ink"}`} href={`/invest/products/${project.id}`}>View project<span className="sr-only"> {project.title}</span></GoLink>
    </article>
  );
}

/** The frame of a project around a plain solid, while there is no project to show. */
function Blank({ children }: { children: ReactNode }) {
  return (
    <div className="iv-offer iv-offer--blank">
      <div className="iv-offer__art"><Blocks shape="solid" yaw={40} /></div>
      <div className="iv-offer__blank">{children}</div>
    </div>
  );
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
  const now = useNow();
  const list = useRef<HTMLElement>(null);
  // The first page always loads; it also anchors the complete catalogue used for categories.
  const firstPage = useResource<ProjectPage>("projects");
  const projects = useResource<ProjectPage>(`projects${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`);
  const portfolio = useResource<MultichainPortfolioResponse>("multichain/portfolio");
  const holdings = new Map((portfolio.error ? [] : portfolio.data?.items ?? []).map(holding => [holding.projectId, holding]));
  const page = projects.error ? undefined : projects.data;
  const first = firstPage.error ? undefined : firstPage.data;
  const rest = useRemainingCatalogue(first);
  // Categories are filtered across the complete catalogue, so a match on a later page is never missed.
  const catalogue = first && rest.complete ? [...(first.items as Project[]), ...rest.items] : null;
  // If the rest of the catalogue could not be read, every category stays available and says so with Retry,
  // instead of the switch silently disappearing.
  const categories = catalogue ? nonEmptyCategories(catalogue) : rest.failed || rest.retrying ? [...CATEGORIES] : (["All"] as Category[]);
  const category: Category = categories.includes(chosen) ? chosen : "All";
  const filtering = category !== "All";
  const found = filtering ? catalogue?.filter(project => project.category === category) : (page?.items as Project[] | undefined);
  // What can be bought comes first. INFRA projects wait at the end with the Coming soon ones.
  const shown = found && liveFirst(found, project => (onInfra(project) ? { listingStatus: "COMING_SOON" } : project));

  // Another page of projects starts at its top, and the keyboard goes there with it.
  function turn(to: string | null) {
    setCursor(to);
    list.current?.focus({ preventScroll: true });
    list.current?.scrollIntoView?.({ block: "start" });
  }

  return (
    <main className="iv-page">
      <PageHead title="Explore projects" subtitle="Pick a project to see what it does, how it earns and what you could get" />
      <div className="iv-content iv-explore">
        {/* With one category there is nothing to choose. Three options share the width equally, which a long name would not survive. */}
        {categories.length > 2 ? <Segmented label="Project category" value={category} onChange={setCategory} options={categories.map(name => [name, name] as const)} className={categories.some(name => name.length > 10) ? "segmented--many" : ""} /> : null}
        <section className="iv-explore__list" aria-label="Projects" ref={list} tabIndex={-1}>
          {(filtering ? rest.retrying : projects.isLoading) ? <Blank><Loading>Loading projects…</Loading></Blank>
            : filtering ? <DataState error={rest.failed ? CATALOGUE_UNAVAILABLE : undefined} onRetry={rest.retry} />
            : <DataState error={projects.error} onRetry={() => void projects.mutate()} />}
          {shown?.length === 0 ? <Blank><h2>Discover your next investment</h2><p className="lead">Published projects will appear here when they’re ready.</p></Blank> : null}
          {/* Three or more stand in pairs on a wide screen. An odd one out has the first row to itself. */}
          {shown?.length ? <div className="iv-offers">{shown.map((project, i) => <Offer key={project.id} project={project} holding={holdings.get(project.id)} now={now} half={shown.length > 2 && (i > 0 || shown.length % 2 === 0)} />)}</div> : null}
        </section>
        {/* A page that could not be read still offers the way back to the first one. */}
        {!filtering && !projects.isLoading && (cursor || page?.nextCursor) ? (
          <nav className="iv-explore__pages" aria-label="Pages of projects">
            {cursor ? <button type="button" className="btn btn--line" onClick={() => turn(null)}>First page</button> : null}
            {page?.nextCursor ? <button type="button" className="btn btn--ink" onClick={() => turn(page.nextCursor)}>Next projects<Go /></button> : null}
          </nav>
        ) : null}
      </div>
    </main>
  );
}
