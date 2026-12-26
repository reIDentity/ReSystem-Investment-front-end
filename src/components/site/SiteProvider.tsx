"use client";
import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import { siteProducts, type SiteProduct } from "@/lib/platform/site-product";
import { useLanding } from "./LandingData";
import { ConnectSheet } from "./sheets/ConnectSheet";
import { InvestSheet } from "./sheets/InvestSheet";
import { ProductSheet } from "./sheets/ProductSheet";

type SheetName = "product" | "invest" | "connect";
/** How this deployment signs investors in, read on the server. */
export type SignInSetup = { mobileConnect: boolean; linkOrigin: string };
type Site = {
  /** `null` while the platform's answer is missing, which is not the same as an empty catalogue. */
  products: SiteProduct[] | null;
  /** The published names are known, but prices, sales and revenue could not be read again in time. */
  stale: boolean;
  readAt: number | null;
  loading: boolean;
  retry: () => void;
  /** The project the opening story is about. It stays the same for the whole visit. */
  lead: SiteProduct | null;
  /** The project in hand and how many of its shares, shared by every section and sheet. */
  product: SiteProduct | null;
  choose: (id: string) => void;
  shares: number;
  setShares: (shares: number) => void;
  open: (sheet: SheetName, project?: string) => void;
  close: () => void;
  signIn: SignInSetup;
};
const Context = createContext<Site | null>(null);
export function useSite() {
  const value = useContext(Context);
  if (!value) throw new Error("Site provider is missing");
  return value;
}

/** A starting amount people can picture: a few shares of a cheap project, one of an expensive one. */
const starting = (product: SiteProduct) => (product.price !== null && product.price < 100 ? 4 : 1);
/** The amounts that can be chosen: what is for sale now, or anything that is not reserved while the sale is closed. */
export function shareRange(product: SiteProduct) {
  const max = Math.max(1, product.available || product.total - (product.reserved ?? 0));
  return { min: Math.min(max, Math.max(1, product.minimum)), max };
}
function clampShares(product: SiteProduct, shares: number) {
  const { min, max } = shareRange(product);
  return Math.min(max, Math.max(min, Math.round(shares) || min));
}

/** Figures are only shown while they are fresh. The published text and the drawing of a project do not expire. */
const withoutFigures = (product: SiteProduct): SiteProduct => ({
  ...product, stage: null, open: false, approval: false, phase: null, price: null, issued: null, available: null, revenue: null, phases: [], deposits: null,
  networks: product.networks.map(network => ({ ...network, open: false, funded: null })),
});

const REDIRECT_ONLY: SignInSetup = { mobileConnect: false, linkOrigin: "" };

export function SiteProvider({ children, signIn = REDIRECT_ONLY, initial }: { children: ReactNode; signIn?: SignInSetup; initial?: string }) {
  const { projects, fetchedAt, loading, retry } = useLanding();
  const fresh = useMemo(() => (projects ? siteProducts(projects) : null), [projects]);
  const [known, setKnown] = useState(fresh);
  if (fresh && fresh !== known) setKnown(fresh);
  const products = useMemo(() => fresh ?? known?.map(withoutFigures) ?? null, [fresh, known]);
  const [first, setFirst] = useState<string | null>(null);
  const [chosen, choose] = useState<string | null>(initial ?? null);
  const [amounts, setAmounts] = useState<Record<string, number>>({});
  const [sheet, setSheet] = useState<SheetName | null>(null);

  const lead = products?.find(item => item.id === first) ?? products?.find(item => item.open) ?? products?.[0] ?? null;
  // Settled as soon as sales are known, so a later refresh cannot swap the project mid-story.
  if (first === null && lead && (lead.open || products?.every(item => item.stage !== null))) setFirst(lead.id);
  const product = products?.find(item => item.id === chosen) ?? (initial ? null : lead);
  const shares = product ? clampShares(product, amounts[product.id] ?? starting(product)) : 0;
  const id = product?.id;
  const setShares = useCallback((next: number) => { if (id) setAmounts(all => ({ ...all, [id]: next })); }, [id]);
  const open = useCallback((name: SheetName, project?: string) => { if (project) choose(project); setSheet(name); }, []);
  const close = useCallback(() => setSheet(null), []);
  // Leaving the page keeps it in the background for a while. It must not come back with a sheet over it.
  useLayoutEffect(() => close, [close]);

  const stale = fresh === null && products !== null;
  const value = useMemo<Site>(() => ({ products, stale, readAt: fetchedAt, loading, retry, lead, product, choose, shares, setShares, open, close, signIn }),
    [products, stale, fetchedAt, loading, retry, lead, product, shares, setShares, open, close, signIn]);

  return (
    <Context.Provider value={value}>
      {children}
      <ProductSheet open={sheet === "product" && product !== null} />
      <InvestSheet open={sheet === "invest" && product !== null} />
      <ConnectSheet open={sheet === "connect"} />
    </Context.Provider>
  );
}
