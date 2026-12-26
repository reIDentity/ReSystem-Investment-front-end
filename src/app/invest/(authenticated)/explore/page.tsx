import { InvestorExplore } from "@/components/invest/Explore";
export default function Page() { return <InvestorExplore />; }

// Validate the backend session at request time on every protected navigation.
export const instant = false;
