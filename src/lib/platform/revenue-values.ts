import type { AssetTotals } from "./money";

const SCALE = 10n ** 27n;
const ASSETS = ["REAED", "USDT"] as const;
const object = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const integer = (value: unknown): value is string => typeof value === "string" && /^(0|[1-9][0-9]{0,81})$/.test(value);
export type VerifiedRevenueSeries = {
  confirmedBlock: string;
  blockHash: string;
  asOf: string;
  totals: { today: AssetTotals; month: AssetTotals; todayPerShare: AssetTotals; monthPerShare: AssetTotals; cumulativePerShare: AssetTotals };
  days: { date: string; revenue: AssetTotals; perShare: AssetTotals }[];
};

function assets(rows: unknown, field: string): AssetTotals | null {
  if (!Array.isArray(rows) || rows.length !== 2) return null;
  const values: AssetTotals = { REAED: 0n, USDT: 0n };
  for (const asset of ASSETS) {
    const matching = rows.filter(row => object(row) && row.asset === asset);
    if (matching.length !== 1 || !object(matching[0]) || matching[0].decimals !== (asset === "USDT" ? 6 : 18) || !integer(matching[0][field])) return null;
    values[asset] = BigInt(matching[0][field] as string);
  }
  return values;
}

/** Only a complete UTC series at an identified canonical block can populate financial slots. */
export function readRevenueSeries(value: unknown): VerifiedRevenueSeries | null {
  if (!object(value) || value.status !== "available" || value.chainId !== 15324 || value.source !== "confirmed canonical INFRA indexer" || value.timezone !== "UTC" || value.scale !== SCALE.toString() || !integer(value.confirmedBlock) || typeof value.blockHash !== "string" || !/^0x[0-9a-f]{64}$/i.test(value.blockHash) || typeof value.asOf !== "string" || value.asOf.length > 40 || !Number.isFinite(Date.parse(value.asOf)) || !Array.isArray(value.days) || value.days.length !== 14) return null;
  const today = assets(value.assets, "todayAtomic"), month = assets(value.assets, "thisMonthAtomic"), todayPerShare = assets(value.assets, "todayPerShareScaled"), monthPerShare = assets(value.assets, "monthPerShareScaled"), cumulativePerShare = assets(value.assets, "cumulativePerShareScaled");
  if (!today || !month || !todayPerShare || !monthPerShare || !cumulativePerShare) return null;
  const anchorDate = new Date(value.asOf).toISOString().slice(0, 10), anchor = Date.parse(`${anchorDate}T00:00:00Z`);
  const days: VerifiedRevenueSeries["days"] = [];
  for (const [index, day] of value.days.entries()) {
    const date = new Date(anchor - (13 - index) * 86400000).toISOString().slice(0, 10);
    if (!object(day) || day.date !== date) return null;
    const revenue = assets(day.assets, "revenueAtomic"), perShare = assets(day.assets, "perShareScaled");
    if (!revenue || !perShare) return null;
    days.push({ date, revenue, perShare });
  }
  for (const asset of ASSETS) {
    if (days[13].revenue[asset] !== today[asset] || days[13].perShare[asset] !== todayPerShare[asset] || month[asset] < days.filter(day => day.date.slice(0, 7) === anchorDate.slice(0, 7)).reduce((sum, day) => sum + day.revenue[asset], 0n) || monthPerShare[asset] < days.filter(day => day.date.slice(0, 7) === anchorDate.slice(0, 7)).reduce((sum, day) => sum + day.perShare[asset], 0n) || cumulativePerShare[asset] < monthPerShare[asset]) return null;
  }
  return { confirmedBlock: value.confirmedBlock, blockHash: value.blockHash, asOf: value.asOf, totals: { today, month, todayPerShare, monthPerShare, cumulativePerShare }, days };
}
