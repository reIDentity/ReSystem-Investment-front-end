import { InvestorWithdraw } from "@/components/invest/Wallet";
export default function Page() { return <InvestorWithdraw />; }

// Validate the backend session at request time on every protected navigation.
export const instant = false;
