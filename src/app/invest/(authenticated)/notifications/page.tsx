import { InvestorNotifications } from "@/components/invest/Notifications";
export default function Page() { return <InvestorNotifications />; }

// Validate the backend session at request time on every protected navigation.
export const instant = false;
