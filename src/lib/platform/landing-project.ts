import type { ProjectResponse, ProjectChainResponse } from "./api.generated";
import { indicativeYieldLabel } from "./portal";

const uint = (value: unknown): value is string => typeof value === "string" && /^(0|[1-9][0-9]{0,77})$/.test(value) && BigInt(value) < 2n ** 256n;
const address = (value: unknown) => typeof value === "string" && /^0x[0-9a-f]{40}$/i.test(value) && !/^0x0{40}$/i.test(value);

/** An explicit project ID binds a landing product; titles are never identifiers. */
export function publishedLandingProject(id: string | undefined, value: unknown): ProjectResponse | null {
  if (!id || !value || typeof value !== "object") return null;
  const p = value as ProjectResponse;
  const infraPublication = address(p.contractAddress) && uint(p.publicationBlock) && p.publicationBlock !== "0" && typeof p.publicationTxHash === "string" && /^0x[0-9a-f]{64}$/i.test(p.publicationTxHash);
  if (p.id !== id || p.status !== "PUBLISHED" || !(p.deploymentMode === "MULTICHAIN" || infraPublication) || typeof p.title !== "string" || !p.title.trim() || typeof p.description !== "string" || !uint(p.maxFractions) || p.maxFractions === "0" || !uint(p.totalValueUsdtAtomic) || p.totalValueUsdtAtomic === "0" || !uint(p.unitPriceUsdtAtomic) || !uint(p.unitPriceReaedAtomic)) return null;
  return p;
}

/** What the published record and a verified read of its contract say about the sale. A multichain sale is read from its supply instead. */
export function landingProjectStats(project: ProjectResponse, chain: unknown, now: number) {
  const result = { yieldPace: "—", sale: null as "Open" | "Closed" | null, stage: null as string | null };
  const expected = project.deploymentMode === "MULTICHAIN" ? indicativeYieldLabel(project) : null;
  if (expected) result.yieldPace = expected;
  const c = chain && typeof chain === "object" ? chain as ProjectChainResponse : null;
  if (c && c.chainId === 15324 && c.source === "INFRA RPC" && uint(c.headBlock) && BigInt(c.headBlock) >= BigInt(project.publicationBlock!) && uint(c.totalSupply) && uint(c.remainingSupply) && c.maxFractions === project.maxFractions && c.totalValueUSDT === project.totalValueUsdtAtomic && (project.businessOpportunity ? uint(project.reservedBlocks) && uint(c.unitPriceUSDT) : c.unitPriceUSDT === project.unitPriceUsdtAtomic) && BigInt(c.totalSupply) + BigInt(c.remainingSupply) + BigInt(project.businessOpportunity ? project.reservedBlocks! : "0") === BigInt(project.maxFractions) && typeof c.saleOpen === "boolean" && typeof c.purchasePaused === "boolean") {
    result.sale = c.saleOpen && !c.purchasePaused && c.remainingSupply !== "0" && (!project.businessOpportunity || (!!project.currentPhase && uint(project.phasePriceAtomic) && BigInt(project.phasePriceAtomic) > 0n && uint(project.phaseRemaining) && BigInt(project.phaseRemaining) > 0n && BigInt(project.phaseRemaining) <= BigInt(c.remainingSupply))) ? "Open" : "Closed";
    const bps = String(c.indicativeYieldBps);
    if (uint(bps) && BigInt(bps) <= 4294967295n && uint(c.yieldEffectiveAt) && BigInt(c.yieldEffectiveAt) > 0n && BigInt(c.yieldEffectiveAt) <= BigInt(Math.floor(now / 1000)) && /^0x[0-9a-f]{64}$/i.test(c.yieldPeriod) && !/^0x0{64}$/i.test(c.yieldPeriod)) {
      result.yieldPace = `${BigInt(bps) / 100n}.${(BigInt(bps) % 100n).toString().padStart(2, "0")}%`;
    }
  }
  return result;
}
