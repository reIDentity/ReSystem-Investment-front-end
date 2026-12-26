// Editorial content. Project facts, prices and revenue never live here: they come from the platform.

/** The four symbols the hero blocks form, in order: key, dollar sign, shop, bank. */
export const SCENES = [
  { title: "Digital identity", text: "Verified once, then recognised without a password." },
  { title: "Everyday payments", text: "Stablecoins pegged to USD, EUR, GBP and more." },
  { title: "Businesses and merchants", text: "Merchant passports, and secure verification across the network." },
  { title: "Financial infrastructure", text: "Every confirmed deposit and claim is recorded on-chain." },
] as const;

export type CompareWith = "equity" | "token";
export const COMPARE: { columns: Record<CompareWith, string>; rows: { question: string; share: string | null; equity: string; token: string }[] } = {
  columns: { equity: "Private equity", token: "Crypto token" },
  rows: [
    { question: "Where returns come from", share: "Actual project revenue deposits", equity: "Dividends or a future exit", token: "Price changes" },
    { question: "What you can see", share: "On-chain funding and claims", equity: "Quarterly or yearly reports", token: "A price chart" },
    // Filled with the lowest price currently open.
    { question: "Minimum ticket", share: null, equity: "Varies by offering", token: "Varies by token" },
    { question: "Getting money out", share: "Transfer. Resale to a willing buyer is coming soon", equity: "Often locked for years", token: "Any time, at market price" },
    { question: "Income while you hold", share: "Claim allocated, funded rewards", equity: "Sometimes", token: "Rarely" },
    { question: "Identity and custody", share: "reID, with shares in your own wallet", equity: "Paper certificates or a registry", token: "Exchange or own wallet" },
  ],
};

export const STEPS = [
  { title: "Sign in with reID", text: "Use the reID app or your browser, then approve. There are no passwords, and you are verified once for every product." },
  { title: "Fund your wallet", text: "Add USDT, or the network coin (BNB, ETH or TRX), to your reID wallet. Funds are ready after network confirmation. The platform runs on test networks for now, so send test coins only." },
  { title: "Buy your shares", text: "Pick a product, choose how many whole shares, and confirm with reID. Confirmed shares arrive in your wallet." },
  { title: "Claim what you’re allocated", text: "Each confirmed revenue deposit is split between the shares held at that moment. Claim yours in USDT." },
] as const;

export const QUESTIONS = [
  { q: "How are my earnings calculated?", a: "Authorised project operators deposit actual revenue in USDT on each network. Each deposit is shared by the issued shares held at that time. Past allocations stay with their original holder after a transfer." },
  { q: "What is the minimum and maximum?", a: "You can buy whole shares, starting with one unless a project sets a higher minimum. For a phased project, only the shares left in the open phase are for sale. A private phase also needs approval for your wallet. You see the price and your balance before you approve. The network fee is extra." },
  { q: "Can I take my money out?", a: "Shares have no transfer lock, and you can claim allocated rewards to your wallet when they are available. Recovering your investment through resale needs a willing buyer, and the resale marketplace is still coming soon. There is no guaranteed cash-out." },
  { q: "How do I pay?", a: "Add USDT or the network coin to your reID wallet on BNB Smart Chain, Ethereum or TRON, then confirm each purchase with reID. If you pay in USDT, keep a little of the network’s coin for the fee. These are test networks for now, so send test coins only." },
  { q: "Are returns guaranteed?", a: "No. Earnings depend on revenue actually funded into the project contract. Revenue changes from month to month, so earnings can be higher or lower than any estimate." },
  { q: "Why do I need reID?", a: "reID verifies you once for every product, so you can sign in without passwords and confirm purchases in the reID app or your browser. You may need to finish that identity check before your first purchase." },
] as const;

/** Marks from the brand library. INFRA's is drawn in white and sits on a dark tile; reAED is a coin with a separate glyph. */
export const ECOSYSTEM: { name: string; icon: string; glyph?: string; kind?: "tile" | "coin" }[] = [
  { name: "INFRA", icon: "6dd3e", kind: "tile" },
  { name: "INFRA reAED", icon: "2b460", glyph: "3227d", kind: "coin" },
  { name: "reID", icon: "962bf" },
  { name: "Fractionaire", icon: "0037c" },
  { name: "reInvest", icon: "57882" },
  { name: "reMarketplace", icon: "b1c06" },
  { name: "Crypto Estate Tech", icon: "bed37" },
  { name: "21MINE", icon: "bf234" },
  { name: "DESERT TECH", icon: "43707" },
  { name: "reWallet", icon: "ea0a7" },
];
export const ecosystemIcon = (name: string) => `/images/figma/20-9702-${name}.svg`;

/** What happens after "Continue with reID". */
export const REID_STEPS = ["Continue with the reID app or your email.", "Review and approve profile and wallet access in the reID app or your browser."] as const;
