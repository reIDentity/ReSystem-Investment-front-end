import type { ChainsResponse, ProjectSupplyResponse, SalePhase, SalePhasesResponse } from "./api.generated";
import type { ProjectState } from "./types";

const validAtomic = (v: string | null | undefined): v is string => typeof v === "string" && /^[0-9]+$/.test(v);
const PHASE_STATUS: Record<string, SalePhase["status"]> = { DRAFT: "Draft", ACTIVE: "Active", CLOSED: "Closed" };
type SupplyPhase = ProjectSupplyResponse["phases"][number];
const seconds = (value: string | null) => (value ? String(Math.floor(Date.parse(value) / 1000)) : "0");
const hasEnded = (phase: SupplyPhase, now: number) => Boolean(phase.endsAt) && Date.parse(phase.endsAt!) <= now;
/** Switched on, started and not ended, whether or not shares are left in it. A date that cannot be read does not count as open. */
const isRunning = (phase: SupplyPhase, now: number) =>
  phase.status === "ACTIVE" &&
  (!phase.startsAt || Date.parse(phase.startsAt) <= now) &&
  (!phase.endsAt || Date.parse(phase.endsAt) > now);
export const isOpen = (phase: SupplyPhase, now: number) => isRunning(phase, now) && validAtomic(phase.available) && BigInt(phase.available) > 0n;

/**
 * The phase the platform sells from. An early-access phase and a public one can run at the same time, and then
 * every purchase comes out of the public one. While none runs, it is the one that comes next.
 */
export function currentPhase(supply: ProjectSupplyResponse, now: number): SupplyPhase | undefined {
  const active = supply.phases.filter((phase) => phase.status === "ACTIVE");
  const running = active.filter((phase) => isRunning(phase, now));
  return running.find((phase) => !phase.whitelist) ?? running[0] ?? active.find((phase) => !hasEnded(phase, now)) ?? active[0];
}

export function salePhase(phase: SupplyPhase, now: number): SalePhase {
  return {
    id: String(phase.number),
    revision: "0",
    name: phase.name,
    blocks: phase.blocks,
    sold: phase.sold,
    remaining: phase.available,
    unitPriceAtomic: phase.priceUsdtMicros,
    scheduledPriceAtomic: null,
    scheduledAt: null,
    startsAt: seconds(phase.startsAt),
    endsAt: seconds(phase.endsAt),
    whitelist: phase.whitelist,
    visible: true,
    open: isOpen(phase, now),
    status: PHASE_STATUS[phase.status] ?? "Draft",
    nativeRaised: "0",
    usdtRaised: "0",
  };
}

/**
 * The phase view used by the allocation panels. `walletApproved` is the backend's early-access
 * answer for the signed-in investor (the quote's `whitelisted`), when the active phase is early access.
 */
export function phasedView(supply: ProjectSupplyResponse, now: number, walletApproved?: boolean): Extract<SalePhasesResponse, { mode: "phased" }> {
  const phases = supply.phases.map((phase) => salePhase(phase, now));
  const sum = (whitelist: boolean) => phases.filter((phase) => phase.whitelist === whitelist).reduce((total, phase) => total + BigInt(phase.blocks), 0n);
  const whitelistBlocks = sum(true), publicBlocks = sum(false);
  const unallocated = BigInt(supply.maxFractions) - BigInt(supply.reservedBlocks) - whitelistBlocks - publicBlocks;
  return {
    mode: "phased",
    phaseCount: phases.length,
    totalBlocks: supply.maxFractions,
    reservedBlocks: supply.reservedBlocks,
    unallocatedBlocks: (unallocated > 0n ? unallocated : 0n).toString(),
    whitelistBlocks: whitelistBlocks.toString(),
    publicBlocks: publicBlocks.toString(),
    current: phases.find((phase) => phase.status === "Active") ?? null,
    phases,
    page: 1,
    nextPage: null,
    block: "",
    ...(walletApproved === undefined ? {} : { walletApproved }),
  };
}

/**
 * The early-access answer for the active phase, read from a quote for that phase.
 * `undefined` while unknown (no quote yet, a different phase, or the backend could not tell).
 */
export function earlyAccessAnswer(
  current: { number: number; whitelist: boolean } | undefined,
  quote: { phase?: { number: number; whitelist: boolean } | null; whitelisted?: boolean | null } | undefined,
): boolean | undefined {
  if (!current?.whitelist || !quote?.phase || quote.phase.number !== current.number || !quote.phase.whitelist) return undefined;
  return typeof quote.whitelisted === "boolean" ? quote.whitelisted : undefined;
}

/** Why checkout cannot buy right now, in the backend's refusal order. */
export type BuyBlock = "coming_soon" | "kyc" | "hni" | "early_access" | null;
export function buyBlock(notice: "coming_soon" | "kyc" | "hni" | null, earlyAccess: boolean | undefined): BuyBlock {
  if (notice) return notice;
  return earlyAccess === false ? "early_access" : null;
}
/** The Buy button says why it is disabled. */
export const BUY_BLOCK_LABELS: Record<Exclude<BuyBlock, null>, string> = {
  coming_soon: "Coming soon",
  kyc: "Verify your identity to buy",
  hni: "Approved HNI investors only",
  early_access: "Early-access investors only",
};
export const EARLY_ACCESS_NOTICE = "This phase is for approved early-access investors.";

/** How long the quoted price is held, e.g. 45 → "45 s", 300 → "5 min". Invalid values show nothing. */
export function priceHold(seconds: unknown): string | null {
  if (typeof seconds !== "number" || !Number.isSafeInteger(seconds) || seconds <= 0) return null;
  return seconds >= 120 && seconds % 60 === 0 ? `${seconds / 60} min` : `${seconds} s`;
}

export function multichainState(supply: ProjectSupplyResponse): ProjectState {
  const saleOpen = supply.chains.some((chain) => chain.status === "DEPLOYED" && chain.saleOpen === true);
  return { totalSupply: supply.sold, remainingSupply: supply.available, maxFractions: supply.maxFractions, saleOpen, purchasePaused: false, fundingPaused: false, headBlock: "", source: "multichain" };
}

export function multichainNetworks(supply: ProjectSupplyResponse, chains: ChainsResponse["chains"]) {
  return chains.flatMap((chain) => {
    const deployment = supply.chains.find((item) => item.chainId === chain.chainId && item.status === "DEPLOYED");
    return deployment ? [{ chainId: chain.chainId, name: chain.name, nativeSymbol: chain.nativeSymbol, contract: deployment.contract, explorerUrl: deployment.explorerUrl }] : [];
  });
}

export function multichainSaleLimit(supply: ProjectSupplyResponse, now: number) {
  const current = currentPhase(supply, now);
  const open = supply.chains.some((chain) => chain.status === "DEPLOYED" && chain.saleOpen === true);
  return { current, limit: current && open && isOpen(current, now) ? BigInt(current.available) : 0n };
}

export type PhaseState = "open" | "sold_out" | "paused" | "closed" | "not_open";
export const PHASE_STATE_LABELS: Record<PhaseState, string> = { open: "Open now", sold_out: "Sold out", paused: "Paused", closed: "Closed", not_open: "Not open yet" };
/** One phase in words. `selling`: at least one network has its sale switched on. */
export function phaseState(phase: SupplyPhase, now: number, selling: boolean): PhaseState {
  if (selling && isOpen(phase, now)) return "open";
  if (phase.status === "PAUSED") return "paused";
  if (validAtomic(phase.available) && BigInt(phase.available) === 0n && phase.status !== "DRAFT") return "sold_out";
  if (phase.status === "CLOSED" || hasEnded(phase, now)) return "closed";
  return "not_open";
}

export type SaleStage = "not_started" | "presale" | "public" | "sold_out" | "closed";
export const SALE_STAGE_LABELS: Record<SaleStage, string> = {
  not_started: "Sales not started",
  presale: "Pre-sale open",
  public: "Public sale open",
  sold_out: "Sold out",
  closed: "Sales closed",
};

export function saleStage(supply: ProjectSupplyResponse, now: number): SaleStage {
  const current = currentPhase(supply, now);
  const open = supply.chains.some((chain) => chain.status === "DEPLOYED" && chain.saleOpen === true);
  const started = supply.phases.some((phase) => phase.status === "CLOSED") || BigInt(supply.sold) > 0n;
  if (current) {
    if (BigInt(current.available) === 0n) return "sold_out";
    if (open && isOpen(current, now)) return current.whitelist ? "presale" : "public";
    return started ? "closed" : "not_started";
  }
  if (BigInt(supply.available) === 0n && started) return "sold_out";
  return started ? "closed" : "not_started";
}
