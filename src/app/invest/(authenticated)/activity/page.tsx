import { MultichainActivity } from "@/components/invest/MultichainWallet";
// A notification opens Activity with ?intent=<id> so that transaction is highlighted.
export default async function Page({ searchParams }: { searchParams: Promise<{ intent?: string }> }) {
  const { intent } = await searchParams;
  const selected = typeof intent === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(intent) ? intent : undefined;
  return <MultichainActivity key={selected || "all"} intent={selected} />;
}

// Validate the backend session at request time on every protected navigation.
export const instant = false;
