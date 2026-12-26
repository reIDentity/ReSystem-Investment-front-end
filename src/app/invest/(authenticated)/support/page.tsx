import { InvestorSupport } from "@/components/invest/Support";
// A notification opens Support with ?ticket=<id> so that its conversation is shown.
export default async function Page({ searchParams }: { searchParams: Promise<{ ticket?: string }> }) {
  const { ticket } = await searchParams;
  const selected = typeof ticket === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(ticket) ? ticket : undefined;
  return <InvestorSupport key={selected || "default"} initialTicket={selected} />;
}

// Validate the backend session at request time on every protected navigation.
export const instant = false;
