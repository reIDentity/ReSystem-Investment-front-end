import type { MultichainPortfolioResponse, MultichainWalletResponse } from "@/lib/platform/api.generated";
import { units } from "@/lib/platform/money";
import { unitsPerBlockOf } from "@/lib/platform/portal";

export type WalletNetwork = MultichainWalletResponse["networks"][number];
export type Holding = MultichainPortfolioResponse["items"][number];

// One short name per network on every screen; `deposit` names the test network where money is sent.
export const NETWORKS = [
  { key: "bsc-testnet", short: "BNB Smart Chain", deposit: "BNB Smart Chain testnet", coin: "BNB", usdt: "USDT (BEP-20)" },
  { key: "sepolia", short: "Ethereum", deposit: "Ethereum Sepolia (testnet)", coin: "ETH", usdt: "USDT (ERC-20)" },
  { key: "tron-nile", short: "TRON", deposit: "TRON Nile (testnet)", coin: "TRX", usdt: "USDT (TRC-20)" },
] as const;
export const networkName = (key: string, fallback = key) => NETWORKS.find(n => n.key === key)?.short ?? fallback;

/** Configured guidance, not a live quote: a deposit of `amount` usually covers about `purchases` purchases. */
export const FEE_COIN_GUIDE: Partial<Record<string, { amount: string; purchases: number }>> = {
  "tron-nile": { amount: "100", purchases: 3 },
  "bsc-testnet": { amount: "0.01", purchases: 10 },
  sepolia: { amount: "0.05", purchases: 5 },
};

/** The platform sends every amount as a whole number of the smallest unit. */
export const atomic = (value: string | null | undefined): value is string => typeof value === "string" && /^[0-9]+$/.test(value);

/** "1,034.5 USDT", or a dash while the amount is unknown. */
export const amount = (value: string | null | undefined, decimals: number, symbol: string) => (atomic(value) ? `${units(value, decimals, Math.min(decimals, 6))} ${symbol}` : "—");

/**
 * How many units make one share on this network. The contracts of one project can differ: an older one counts whole
 * shares, a newer one hundredths. The project's own unit is only right for its total, and for a platform that sends no other.
 */
export const unitsOn = (chain: Holding["chains"][number], holding: Holding) => unitsPerBlockOf(chain.unitsPerBlock ? chain : holding);

/** USDT with 6 decimals, whatever the network uses. `null` when the amount is unknown. */
export function usdtSix(value: string | null | undefined, decimals: number) {
  if (!atomic(value)) return null;
  return decimals >= 6 ? BigInt(value) / 10n ** BigInt(decimals - 6) : BigInt(value) * 10n ** BigInt(6 - decimals);
}

/** A large USDT figure: cents are enough, unless the amount is smaller than a cent. */
export function usdtFigure(micros: bigint) {
  if (micros % 1000000n === 0n) return units(micros.toString(), 6);
  if (micros < 10000n) return units(micros.toString(), 6);
  const cents = units(micros.toString(), 6, 2);
  return /\.\d$/.test(cents) ? `${cents}0` : cents;
}

const sum = (holdings: readonly Holding[], field: "claimableAtomic" | "claimedAtomic") => {
  let total = 0n, complete = true;
  for (const holding of holdings) for (const chain of holding.chains) {
    const value = usdtSix(chain[field], chain.usdtDecimals);
    if (value === null) complete = false;
    total += value ?? 0n;
  }
  return { total, complete };
};
/** What can be claimed now. `complete` is false when a network could not be read, so the total may be too low. */
export const claimableOf = (holdings: readonly Holding[]) => sum(holdings, "claimableAtomic");
export const claimedOf = (holdings: readonly Holding[]) => sum(holdings, "claimedAtomic");
