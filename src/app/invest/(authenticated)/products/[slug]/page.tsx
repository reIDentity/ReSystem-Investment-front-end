import { InvestorProduct } from "@/components/invest/Product";

const digits = (value: unknown) => (typeof value === "string" && /^[1-9][0-9]{0,17}$/.test(value) ? value : undefined);

// `shares` and `network` carry a choice made on the public site. Checkout checks both against the live sale.
export default async function Page({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ shares?: string; network?: string }> }) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const shares = digits(query.shares), network = digits(query.network);
  return <InvestorProduct key={[slug, shares, network].join(":")} id={slug} shares={shares} network={network} />;
}

// Validate the backend session at request time on every protected navigation.
export const instant = false;
