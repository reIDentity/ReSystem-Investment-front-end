import type { Project } from "./types";
import { products } from "@/data/products";

/** Branded aliases stay bound to their original record, never a same-name replacement. */
export const publicProjectAliasId = (slug: string) => products.find(p => p.id === slug.toLowerCase())?.projectId;
/** A successor requires a missing or verified archived original and an explicit replacement relation. */
export const publicProjectReplacementId = (originalId: string) => products.find(p => p.projectId === originalId)?.replacementProjectId;
export function publicProjectPath(id: string, title: string, suffixLength: 12 | 32 = 12) {
  const alias = products.find(p => p.projectId === id);
  if (alias) return `/projects/${alias.id}`;
  const name = title.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80).replace(/-+$/g, "") || "project";
  return `/projects/${name}-${id.replaceAll("-", "").slice(0, suffixLength).toLowerCase()}`;
}
export function projectIdFromSlug(slug: string, catalogue: readonly Pick<Project, "id">[]) {
  const suffix = /-([0-9a-f]{32}|[0-9a-f]{12})$/.exec(slug.toLowerCase())?.[1];
  if (!suffix) return null;
  const matches = catalogue.filter(p => p.id.replaceAll("-", "").startsWith(suffix));
  return matches.length === 1 ? matches[0].id : null;
}
export function catalogueProjectPath(project: Pick<Project, "id" | "title">, catalogue: readonly Pick<Project, "id">[]) {
  const prefix = project.id.replaceAll("-", "").slice(0, 12);
  const collision = catalogue.some(p => p.id !== project.id && p.id.replaceAll("-", "").startsWith(prefix));
  return publicProjectPath(project.id, project.title, collision ? 32 : 12);
}
export const validProjectId = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

export class PublicProjectError extends Error {
  constructor(public status: number) {
    super(status === 404 ? "This project is not published or is no longer available." : "Project information is temporarily unavailable. Please try again.");
  }
}

const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const uint = (v: unknown): v is string => typeof v === "string" && /^(0|[1-9][0-9]{0,77})$/.test(v) && BigInt(v) < 2n ** 256n;
/** Whether a public answer has the shape its figures are read from. A wrong shape counts as no answer. */
export function validPublicResponse(section: "details" | "supply" | "multichain-revenue", data: unknown) {
  if (!record(data)) return false;
  if (section === "details") return data.media === undefined || (Array.isArray(data.media) && data.media.every(m => record(m) && typeof m.cid === "string" && typeof m.filename === "string" && typeof m.mimeType === "string"));
  if (section === "supply") return typeof data.projectId === "string" && [data.maxFractions, data.reservedBlocks, data.sold, data.available].every(uint)
    && Array.isArray(data.chains) && data.chains.every(c => record(c) && Number.isSafeInteger(c.chainId) && typeof c.name === "string" && typeof c.status === "string" && (c.contract === null || typeof c.contract === "string") && (c.explorerUrl === null || typeof c.explorerUrl === "string"))
    && Array.isArray(data.phases) && data.phases.every(p => record(p) && Number.isSafeInteger(p.number) && typeof p.name === "string" && typeof p.status === "string" && typeof p.whitelist === "boolean" && [p.blocks, p.sold, p.available].every(uint) && (p.priceUsdtMicros === null || uint(p.priceUsdtMicros)));
  if (section === "multichain-revenue") {
    const totals = data.totals;
    return typeof data.projectId === "string" && typeof data.fresh === "boolean" && typeof data.complete === "boolean" && typeof data.readAt === "string" && Number.isFinite(Date.parse(data.readAt))
      && record(totals) && [totals.fundedUsdtMicros, totals.claimedUsdtMicros, totals.unclaimedUsdtMicros, totals.last30DaysUsdtMicros, totals.todayUsdtMicros, totals.monthUsdtMicros].every(uint)
      && Array.isArray(data.days) && data.days.length === 30 && data.days.every(d => record(d) && typeof d.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d.date) && uint(d.usdtMicros))
      && Array.isArray(data.payments) && data.payments.length <= 100 && data.payments.every(p => record(p) && Number.isSafeInteger(p.chainId) && typeof p.name === "string" && typeof p.txHash === "string" && /^0x[0-9a-f]{64}$/i.test(p.txHash) && typeof p.explorerUrl === "string" && /^https:\/\//.test(p.explorerUrl) && uint(p.block) && uint(p.usdtMicros) && (p.at === null || (typeof p.at === "string" && Number.isFinite(Date.parse(p.at)))))
      && typeof data.paymentsTruncated === "boolean";
  }
  return false;
}
