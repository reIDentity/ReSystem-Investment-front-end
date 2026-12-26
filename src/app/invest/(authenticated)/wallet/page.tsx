import { InvestorWallet } from "@/components/invest/Wallet";
export default function Page() { return <InvestorWallet />; }

// Validate the backend session at request time on every protected navigation.
export const instant = false;
