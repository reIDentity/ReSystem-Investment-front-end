import { orderedCatalogue, projectCategory } from "@/data/products";
import { publicIpfsUrl } from "./media";
import type { PhaseState } from "./multichain-view";
import { landingPriceUsdtAtomic, purchasableBlocks, uint, valuation, type LandingProject } from "./landing-data";
import { indicativeYieldLabel, isComingSoon, lowestQuantity, minimumBlocks } from "./portal";
import { catalogueProjectPath } from "./public-project";
import type { AssetTotals } from "./valuation";

export type SiteNetwork = { id: number; name: string; contract: string | null; explorer: string | null; open: boolean; funded: number | null };
/** Every figure comes from one verified platform read. USD, with reAED counted at the fixed platform rate. */
export type SiteRevenue = { funded: number; claimed: number; unclaimed: number; last30: number | null; deposits: number | null; days: { date: string; amount: number }[] };
export type SitePhase = { number: number; name: string; early: boolean; hni: boolean; shares: number; left: number | null; price: number | null; state: PhaseState };
/** One confirmed revenue deposit, newest first. */
export type SiteDeposit = { id: string; network: string | null; amount: string; hash: string; url: string | null; at: number | null };
export type SiteDocument = { name: string; url: string };
/** What the project pages show about one project. `null` means the platform has not confirmed it: show it as unknown, never as zero. */
export type SiteProduct = {
  id: string;
  path: string;
  name: string;
  description: string;
  category: string | null;
  comingSoon: boolean;
  /** Sale stage in words, such as "Public sale open". */
  stage: string | null;
  /** Shares can be bought right now. */
  open: boolean;
  /** Buying needs an approved wallet or investor. */
  approval: boolean;
  phase: string | null;
  price: number | null;
  total: number;
  reserved: number | null;
  issued: number | null;
  /** Shares that can be bought right now: the rest of the open phase. */
  available: number | null;
  minimum: number;
  yield: string | null;
  networks: SiteNetwork[];
  revenue: SiteRevenue | null;
  phases: SitePhase[];
  deposits: SiteDeposit[] | null;
  documents: SiteDocument[];
};

const micros = (value: bigint) => Number(value) / 1e6;
/** 1 USDT = 3.6 reAED, the platform's fixed display rate. */
const usd = (amounts: AssetTotals) => micros(valuation(amounts) / (18n * 10n ** 12n));

function siteRevenue(row: LandingProject): SiteRevenue | null {
  if (!row.funded || !row.claimed || !row.reserve) return null;
  return {
    funded: usd(row.funded),
    claimed: usd(row.claimed),
    unclaimed: usd(row.reserve),
    last30: row.last30 ? usd(row.last30) : null,
    deposits: row.payments?.length ?? null,
    days: row.month?.map(day => ({ date: day.date, amount: micros(day.usdtMicros) })) ?? row.series?.days.map(day => ({ date: day.date, amount: usd(day.revenue) })) ?? [],
  };
}

/**
 * How far the share counts of one answer can be trusted. Every share is reserved, still for sale, or taken: issued, or held for a
 * purchase that is not finished. `fits` is false when the counts cannot all be true at once, and then nothing is offered from them.
 * `exact` also asks the sale phases to account for the same shares, and only then is it said who holds how many.
 */
function countShares({ project, chain, phases }: LandingProject) {
  if (!chain) return { fits: false, exact: false };
  const total = BigInt(project.maxFractions), unsold = BigInt(chain.remainingSupply);
  const taken = total - unsold - BigInt(uint(project.reservedBlocks) ? project.reservedBlocks : 0);
  const list = phases?.map(phase => ({ size: BigInt(phase.blocks), left: BigInt(phase.left), state: phase.state })) ?? [];
  // A larger count than this would lose its last digits as a plain number.
  const fits = total <= BigInt(Number.MAX_SAFE_INTEGER) && taken >= BigInt(chain.totalSupply)
    && list.every(phase => phase.left <= phase.size && phase.size <= total && (phase.state !== "open" || phase.left <= unsold));
  const sold = list.reduce((sum, phase) => sum + phase.size - phase.left, 0n);
  const promised = list.reduce((sum, phase) => (phase.state === "closed" ? sum : sum + phase.left), 0n);
  return { fits, exact: fits && (!phases || (sold === taken && promised <= unsold)) };
}

export function siteProduct(row: LandingProject, catalogue: readonly LandingProject[]): SiteProduct {
  const { project, chain, stats } = row;
  const price = landingPriceUsdtAtomic(project), comingSoon = isComingSoon(project);
  const { fits, exact } = countShares(row);
  const available = fits ? purchasableBlocks(row) : null;
  return {
    id: project.id,
    path: catalogueProjectPath(project, catalogue.map(item => item.project)),
    name: project.title,
    description: project.description,
    category: projectCategory(row),
    comingSoon,
    stage: fits || comingSoon ? stats.stage : null,
    open: stats.sale === "Open" && price !== null && available !== null && available > 0n,
    approval: row.approval,
    phase: project.currentPhase ?? null,
    price: price === null ? null : micros(BigInt(price)),
    total: Number(project.maxFractions),
    // The published record already says what is held back, before the sale has been read.
    reserved: chain && !fits ? null : uint(project.reservedBlocks) ? Number(project.reservedBlocks) : chain ? 0 : null,
    issued: chain && exact ? Number(chain.totalSupply) : null,
    available: available === null ? null : Number(available),
    minimum: Number(lowestQuantity(minimumBlocks(project), available)),
    yield: project.deploymentMode === "MULTICHAIN" ? indicativeYieldLabel(project) : stats.yieldPace === "—" ? null : stats.yieldPace,
    networks: row.networks?.map(network => ({ id: network.chainId, name: network.name, contract: network.contract, explorer: network.explorerUrl, open: network.open, funded: network.funded === null ? null : micros(network.funded) })) ?? [],
    revenue: siteRevenue(row),
    phases: row.phases?.map(phase => ({ number: phase.number, name: phase.name, early: phase.early, hni: phase.hni, shares: Number(phase.blocks), left: exact ? Number(phase.left) : null, price: phase.priceUsdtMicros === null ? null : micros(BigInt(phase.priceUsdtMicros)), state: phase.state })) ?? [],
    deposits: row.payments?.map(payment => ({ id: payment.id, network: payment.network ?? null, amount: payment.display, hash: payment.hash, url: payment.url ?? null, at: payment.at ?? null })) ?? null,
    documents: project.media?.filter(file => file.mimeType === "application/pdf" && /^[a-zA-Z0-9]{32,120}$/.test(file.cid)).map(file => ({ name: file.filename, url: publicIpfsUrl(file.cid) })) ?? [],
  };
}

/** The published projects in the order staff saved. */
export function siteProducts(rows: readonly LandingProject[]): SiteProduct[] {
  return orderedCatalogue(rows).map(row => siteProduct(row, rows));
}

/** Where the signed-in checkout opens, carrying the amount and network chosen here. Checkout checks both again. */
export function checkoutPath(id: string, choice: { shares?: number | null; network?: number | null } = {}) {
  const query = new URLSearchParams();
  if (choice.shares) query.set("shares", String(choice.shares));
  if (choice.network) query.set("network", String(choice.network));
  return `/invest/products/${id}${query.size ? `?${query}` : ""}#invest`;
}
export const signInPath = (next: string) => `/invest?next=${encodeURIComponent(next)}`;
