import { MultichainHome as InvestorHome } from "@/components/invest/MultichainWallet";
// The Figma Home holding cards (iv-home-holdings, iv-home-holding-card) are styled here.
import "@/components/invest/HomeExplore.css";
export default function Page() { return <InvestorHome />; }

// Validate the backend session at request time on every protected navigation.
export const instant = false;
