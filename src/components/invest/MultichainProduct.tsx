"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type {
  ChainsResponse,
  MultichainPortfolioResponse,
  MultichainRevenueResponse,
  MultichainQuoteResponse,
  MultichainWalletResponse,
  ProjectSupplyResponse,
  TransactionResponse,
} from "@/lib/platform/api.generated";
import type { Project, ProjectState } from "@/lib/platform/types";
import Link from "next/link";
import { api, PlatformError } from "@/lib/platform/client";
import { percentage, safeApproval, units, validWhole } from "@/lib/platform/money";
import { publicIpfsUrl } from "@/lib/platform/media";
import { useActionFeedback } from "../ActionFeedback";
import { usePlatform, useResource } from "./PlatformProvider";
import { Asset as AssetIcon, DataState, InvestorShell, Modal, Panel, Tag } from "./InvestorUI";
import { ReidApprovalQr } from "./platform/ReidMobile";
import { ProjectOverview, SupplyTiles, type ProjectNetwork } from "./ProjectOverview";
import { BUY_BLOCK_LABELS, buyBlock, EARLY_ACCESS_NOTICE, earlyAccessAnswer, isOpen, phasedView, priceHold } from "@/lib/platform/multichain-view";
import { multichainRevenue } from "@/lib/platform/landing-data";
import { ShareAllocation } from "./ShareAllocation";
import { COMING_SOON_LABEL, COMING_SOON_NOTICE, formatShares, HNI_NOTICE, isComingSoon, KYC_NOTICE, lowestQuantity, meetsMinimum, minimumBlocks, purchaseNotice, unitsPerBlockOf } from "@/lib/platform/portal";
import { parseReferralCode, readReferralCookie } from "@/lib/referral-link";
import "./MultichainProduct.css";
import styles from "./ProjectPageDesign.module.css";

type Chain = ChainsResponse["chains"][number];
type PayOption = { key: string; chainId: number; asset: "USDT" | "NATIVE"; label: string; network: string; balance: string; enough: boolean | null; noFee: boolean; coin: string; coinAtomic: bigint | null; coinDecimals: number | null };
const PLAIN: Record<string, string> = { "bsc-testnet": "BNB Smart Chain", sepolia: "Ethereum", "tron-nile": "TRON" };
const plainNetwork = (key: string, name: string) => PLAIN[key] ?? name;
type Asset = "USDT" | "NATIVE";
export type Command = {
  type: "BUY" | "APPROVE_USDT" | "CLAIM";
  projectId: string;
  chainId: number;
  asset?: Asset;
  quantity?: string;
  amountAtomic?: string;
  referralCode?: string;
};

const STATUS: Record<string, string> = {
  CREATED: "Ready for your review",
  SUBMITTING: "Sending to reID",
  AWAITING_APPROVAL: "Waiting for your approval in reID",
  BROADCAST: "Sent to the network",
  CONFIRMED: "Confirmed",
  INDEXED: "Confirmed and recorded",
  REJECTED: "Rejected in reID",
  FAILED: "Failed",
  EXPIRED: "Expired",
  RECONCILIATION_REQUIRED: "Being checked",
};
/** One plain sentence per end state that did not go through. */
const OUTCOME: Record<string, string> = {
  REJECTED: "Rejected: nothing was charged.",
  EXPIRED: "Expired: approvals time out after a few minutes. Start again for a fresh price.",
  FAILED: "Failed: the network did not complete this transaction. The network fee may have been used. Contact Support if you need help.",
};
const FINAL = ["CONFIRMED", "INDEXED", "REJECTED", "FAILED", "EXPIRED"];
const validAtomic = (v: string | null | undefined): v is string => typeof v === "string" && /^[0-9]+$/.test(v);
const count = (v: string | null | undefined) => (validAtomic(v) ? units(v, 0) : "—");
const NO_REVENUE = { data: undefined, isLoading: false, error: undefined, mutate: () => undefined };
const noSubscribe = () => () => undefined;
const storedReferral = () => readReferralCookie(document.cookie);
function usdtSix(atomic: string | null, places: number) {
  if (!validAtomic(atomic)) return 0n;
  return places >= 6 ? BigInt(atomic) / 10n ** BigInt(places - 6) : BigInt(atomic) * 10n ** BigInt(6 - places);
}

export function MultichainProduct({ id }: { id: string }) {
  const project = useResource<Project>(`projects/${id}`);
  const supply = useResource<ProjectSupplyResponse>(`projects/${id}/supply`, 15000);
  const chains = useResource<ChainsResponse>("chains", 0);
  const portfolio = useResource<MultichainPortfolioResponse>("multichain/portfolio", 15000);
  const [now] = useState(() => Date.now());
  const deployments = supply.data?.chains.filter((d) => d.status === "DEPLOYED") ?? [];
  const live = (chains.data?.chains ?? []).filter((c) => deployments.some((d) => d.chainId === c.chainId));
  const wallet = useResource<MultichainWalletResponse>("multichain/wallet", 30000);
  const [payKey, setPayKey] = useState<string | null>(null);
  const { user, session, portal, approvalOrigin } = usePlatform();
  // The referral link code (cookie) is read after hydration; typing replaces it for this order.
  // With the Investment Portal flag off the checkout ignores it entirely.
  const storedCode = useSyncExternalStore(noSubscribe, storedReferral, () => null);
  const cookieCode = portal ? storedCode : null;
  const [typedCode, setTypedCode] = useState<string | null>(null);
  const [typedQuantity, setQuantity] = useState<string | null>(null);
  const current0 = supply.data?.phases.find((ph) => ph.status === "ACTIVE");
  const minBlocks = minimumBlocks(project.error ? undefined : project.data);
  const phaseRemaining = current0 && validAtomic(current0.available) ? BigInt(current0.available) : null;
  const lowest = lowestQuantity(minBlocks, phaseRemaining);
  const quantity = typedQuantity ?? lowest.toString();
  const costMicros = current0 && validWhole(quantity) ? BigInt(current0.priceUsdtMicros) * BigInt(quantity) : null;
  const options: PayOption[] = live
    .filter((c) => deployments.find((d) => d.chainId === c.chainId)?.saleOpen)
    .flatMap((c) => {
      const n = wallet.error ? undefined : wallet.data?.networks.find((x) => x.chainId === c.chainId && x.status === "ok");
      const usdt = n ? usdtSix(n.usdt.balanceAtomic, n.usdt.decimals) : null;
      const coin = n && validAtomic(n.native.balanceAtomic) ? BigInt(n.native.balanceAtomic) : null;
      const where = plainNetwork(c.network, c.name);
      return [
        { key: `${c.chainId}:USDT`, chainId: c.chainId, asset: "USDT" as Asset, label: `USDT on ${where}`, network: c.network, balance: n ? `You have ${units(usdt!.toString(), 6, 2)} USDT` : "Balance unavailable", enough: costMicros === null || usdt === null || !n ? null : usdt >= costMicros, noFee: coin === 0n, coin: c.nativeSymbol, coinAtomic: coin, coinDecimals: n?.native.decimals ?? null },
        // A coin payment is checked against the live quote below; until then only an empty balance is known to be short.
        { key: `${c.chainId}:NATIVE`, chainId: c.chainId, asset: "NATIVE" as Asset, label: `${c.nativeSymbol} on ${where}`, network: c.network, balance: n && coin !== null ? `You have ${units(coin.toString(), n.native.decimals, 4)} ${c.nativeSymbol}` : "Balance unavailable", enough: coin === null ? null : coin > 0n ? null : false, noFee: false, coin: c.nativeSymbol, coinAtomic: coin, coinDecimals: n?.native.decimals ?? null },
      ];
    });
  const pay = options.find((o) => o.key === payKey) ?? options.find((o) => o.asset === "USDT" && o.enough) ?? options.find((o) => o.asset === "USDT") ?? options[0];
  const chain: Chain | undefined = live.find((c) => c.chainId === pay?.chainId) ?? live[0];
  const deployment = deployments.find((d) => d.chainId === chain?.chainId);
  const asset: Asset = pay?.asset ?? "USDT";
  const [command, setCommand] = useState<Command | null>(null);
  const [resume, setResume] = useState<ReviewProgress | undefined>(undefined);
  // The total the investor saw when choosing Buy. A fee-coin quote refreshes every 15 s, so the
  // review keeps this figure instead of losing it when the live quote moves.
  const [total, setTotal] = useState<string | undefined>(undefined);
  // A review closed while still waiting in reID can be reopened from the checkout note.
  const [waiting, setWaiting] = useState<{ command: Command; progress: ReviewProgress; total?: string } | null>(null);
  const revenue = useResource<MultichainRevenueResponse>(`projects/${id}/multichain/revenue`, 60000);
  const p = project.error ? undefined : project.data;
  const s = supply.error ? undefined : supply.data;
  const current = s?.phases.find((ph) => ph.status === "ACTIVE");
  const anyOpen = deployments.some((d) => d.saleOpen);
  // Coming soon (with or without the Investment Portal flag): no quantity, payment or buy controls.
  const comingSoon = isComingSoon(p);
  const saleLimit = !s ? null : comingSoon || !current || !isOpen(current, now) || !deployment?.saleOpen ? 0n : BigInt(current.available);
  const valid = validWhole(quantity);
  const minimumOk = valid && meetsMinimum(BigInt(quantity), minBlocks, phaseRemaining);
  const allowed = minimumOk && saleLimit !== null && BigInt(quantity) <= saleLimit;
  const editingCode = portal && typedCode !== null;
  const referralCode = parseReferralCode(editingCode ? typedCode : cookieCode);
  const codeInvalid = editingCode && typedCode !== "" && !referralCode;
  const sessionUser = session?.user as ({ kycRequired?: unknown; isHni?: unknown } & NonNullable<typeof session>["user"]) | null | undefined;
  const notice = purchaseNotice({ listingStatus: p?.listingStatus, kycStatus: sessionUser?.kycStatus ?? user.kycStatus, requiresHni: current?.requiresHni, kycRequired: sessionUser?.kycRequired, isHni: sessionUser?.isHni }, portal);
  const quote = useResource<MultichainQuoteResponse>(
    chain && allowed ? `projects/${id}/multichain-quote?chainId=${chain.chainId}&asset=${asset}&quantity=${quantity}` : null,
    15000,
  );
  const q = !quote.error && quote.data?.quantity === quantity && quote.data.asset === asset && quote.data.chainId === chain?.chainId ? quote.data : undefined;
  // The quote carries the backend's early-access answer for the active phase.
  const earlyAccess = earlyAccessAnswer(current, q);
  const view = s ? phasedView(s, now, earlyAccess) : undefined;
  const block = buyBlock(notice, earlyAccess);
  // Paying with the network coin: the balance must cover the quoted cost (the network fee comes on top).
  const coinShort = Boolean(q && pay?.asset === "NATIVE" && pay.coinAtomic !== null && q.decimals === pay.coinDecimals && validAtomic(q.costAtomic) && pay.coinAtomic < BigInt(q.costAtomic));
  const enoughOf = (o: PayOption) => (o.key === pay?.key && coinShort ? false : o.enough);
  const hold = q ? priceHold(q.validForSeconds) : null;
  const networkRevenue = p && s && revenue.data && !revenue.error ? multichainRevenue(p, revenue.data, validAtomic(s.sold) ? BigInt(s.sold) : 0n, Math.max(now, Date.parse(revenue.data.readAt) || 0)) : null;
  const holding = portfolio.error ? undefined : portfolio.data?.items.find((i) => i.projectId === id);
  const perBlock = unitsPerBlockOf(holding) !== 1 ? unitsPerBlockOf(holding) : unitsPerBlockOf(p);
  const shares = (v: string | null | undefined) => (validAtomic(v) ? formatShares(v, perBlock) : "—");
  const owned = holding && validAtomic(holding.totalShares) && BigInt(holding.totalShares) > 0n;
  const claimable = holding ? holding.chains.reduce((total, h) => total + usdtSix(h.claimableAtomic, h.usdtDecimals), 0n) : 0n;
  const state: ProjectState | undefined = s ? { totalSupply: s.sold, remainingSupply: s.available, maxFractions: s.maxFractions, saleOpen: anyOpen, purchasePaused: false, fundingPaused: false, headBlock: "", source: "multichain" } : undefined;
  const networks: ProjectNetwork[] = live.map((c) => {
    const d = deployments.find((item) => item.chainId === c.chainId);
    return { chainId: c.chainId, name: c.name, nativeSymbol: c.nativeSymbol, contract: d?.contract ?? null, explorerUrl: d?.explorerUrl ?? null };
  });
  const documents = p?.media?.filter((media) => media.mimeType === "application/pdf" && /^[a-zA-Z0-9]{32,120}$/.test(media.cid)) || [];
  const issuedPercent = s ? percentage(s.sold, s.maxFractions) : "—";
  const canBuy = Boolean(chain && allowed && q && pay && enoughOf(pay) !== false && !(pay.asset === "USDT" && pay.noFee) && !codeInvalid && !comingSoon && !block);
  function adjust(change: bigint) {
    const next = (valid ? BigInt(quantity) : 0n) + change;
    if (next >= lowest && (change < 0n || (saleLimit !== null && next <= saleLimit))) setQuantity(next.toString());
  }

  return (
    <InvestorShell page="product" title={p?.title || "Project details"} subtitle="One project, available on several test networks. Shares bought on any network come from the same supply.">
      <DataState label="Loading this project…" loading={project.isLoading || supply.isLoading} error={project.error || supply.error} onRetry={() => { void project.mutate(); void supply.mutate(); }} />
      <div className={`iv-product-detail iv-pd-page ${styles.content}`}>
        <ProjectOverview
          project={project}
          state={{ data: state, error: supply.error, isLoading: supply.isLoading, mutate: () => supply.mutate() }}
          revenue={NO_REVENUE}
          networkRevenue={{ data: networkRevenue, isLoading: revenue.isLoading, error: revenue.error, mutate: () => revenue.mutate() }}
          saleLimit={saleLimit}
          supplyTotal={s?.maxFractions}
          nativePrice={null}
          usdtPrice={current?.priceUsdtMicros}
          issuedPercent={issuedPercent}
          view={view}
          yourShares={holding ? shares(holding.totalShares) : portfolio.data && !portfolio.error ? "0" : "—"}
          claimTotals={portfolio.data && !portfolio.error ? { REAED: 0n, USDT: claimable } : null}
          ownsShares={!!owned}
          allocationLoading={supply.isLoading}
          networks={networks}
        />

        <Panel className={`iv-invest-panel ${styles.choosePanel}`}>
          <div id="invest" className="iv-invest-anchor" />
          <div className={styles.chooseLayout}>
            <div className={styles.chooseSummary}>
              <div className="iv-panel-toolbar">
                <div><p className="iv-eyebrow">INVEST / {p?.title.toUpperCase() || "PROJECT"}</p><h2>Choose your shares</h2></div>
                <div className="iv-document-links">
                  {documents.length ? documents.map((document) => <a className="iv-button iv-document" href={publicIpfsUrl(document.cid)} target="_blank" rel="noopener noreferrer" key={document.cid}><AssetIcon name="92135" width={16} />{document.filename} ↗</a>) : <span className="iv-pd-document-empty"><AssetIcon name="92135" width={16} />No documents published</span>}
                </div>
              </div>
              <ShareAllocation total={s?.maxFractions} issued={s?.sold} remaining={s?.available} phased view={view} saleLimit={saleLimit} walletLimit={null} asset="USDT" saleOpen={anyOpen} paused={false} noGas={false} phasedLoading={supply.isLoading} selected={allowed ? quantity : undefined} comingSoon={comingSoon} />
            </div>
            <div className={styles.chooseActions}>
              <div className={styles.supplyPanel}>
                <div className="iv-block-legend"><span><i className="iv-pd-issued-key" />ISSUED</span><span><i className="iv-legend-available" />ON SALE</span><span><i className="iv-pd-later-key" />NOT ON SALE</span><span><i className="iv-pd-reserved-key" />RESERVED</span><span><i className="iv-legend-selected" />SELECTED</span><span>SUPPLY OVERVIEW · 2% PER TILE</span></div>
                <div className="iv-block-progress" aria-hidden="true">{issuedPercent !== "—" ? <span style={{ width: issuedPercent }} /> : null}</div>
                <div className="iv-block-grid-wrap"><SupplyTiles issued={s?.sold} maximum={s?.maxFractions} selected={allowed ? quantity : "0"} reserved={s?.reservedBlocks} onSale={saleLimit?.toString()} /></div>
                {comingSoon ? null : <>
                <div className="iv-block-controls">
                  <div>
                    <button type="button" aria-label="Decrease share quantity" disabled={!valid || BigInt(quantity) <= lowest} onClick={() => adjust(-1n)}>−</button>
                    <input id="buy-quantity" type="text" inputMode="numeric" aria-label="Share quantity" value={quantity} onChange={(event) => setQuantity(event.target.value.replace(/\D/g, ""))} />
                    <button type="button" aria-label="Increase share quantity" disabled={!valid || saleLimit === null || BigInt(quantity) >= saleLimit} onClick={() => adjust(1n)}>+</button>
                  </div>
                  <span>{minBlocks > 1 ? `SHARES · MINIMUM ${minBlocks}` : "SHARES"}</span>
                  {["1", "10", "50"].map((value) => <button type="button" aria-pressed={quantity === value} disabled={saleLimit === null || BigInt(value) > saleLimit || !meetsMinimum(BigInt(value), minBlocks, phaseRemaining)} key={value} onClick={() => setQuantity(value)}>{value}</button>)}
                </div>
                {!valid ? <p className="iv-form-error" role="alert">Enter a whole share quantity greater than zero.</p> : !minimumOk ? <p className="iv-form-error" role="alert">{phaseRemaining !== null && phaseRemaining < BigInt(minBlocks) ? `Only ${units(String(phaseRemaining), 0)} shares remain in this phase, so this purchase must be exactly ${units(String(phaseRemaining), 0)}.` : `The minimum purchase for this project is ${minBlocks} ${minBlocks === 1 ? "share" : "shares"}.`}</p> : saleLimit !== null && saleLimit > 0n && !allowed ? <p className="iv-form-error">Choose up to {units(String(saleLimit), 0)} shares.</p> : null}
                </>}
              </div>
              <div className={`iv-order-summary ${styles.orderSummary}`}>
                {comingSoon ? null : <>
                <p className="iv-eyebrow">PAY WITH</p>
                {options.length ? (
                  <div className="iv-pay-options" role="radiogroup" aria-label="Pay with">
                    {options.map((o) => (
                      <label key={o.key} className={pay?.key === o.key ? "is-selected" : ""}>
                        <input type="radio" name="pay-with" checked={pay?.key === o.key} onChange={() => setPayKey(o.key)} />
                        <span><strong>{o.label}</strong><small>{o.balance}</small></span>
                        {enoughOf(o) === false ? <Link href={`/invest/deposit?network=${o.network}${o.asset === "NATIVE" ? "&asset=fee" : ""}`} className="iv-pay-add">Deposit</Link> : null}
                      </label>
                    ))}
                  </div>
                ) : (
                  <p className="iv-muted">{wallet.isLoading ? "Checking your balances…" : "No network is selling this project right now."}</p>
                )}
                {pay?.asset === "USDT" && pay.noFee ? <p className="iv-pay-note">You also need a little {pay.coin} for the network fee. <Link href={`/invest/deposit?network=${pay.network}&asset=fee`}>Add {pay.coin}</Link></p> : null}
                {coinShort && pay ? <p className="iv-pay-note">Your {pay.coin} balance does not cover this total. <Link href={`/invest/deposit?network=${pay.network}&asset=fee`}>Add {pay.coin}</Link></p> : null}
                <dl>
                  <div><dt>Shares</dt><dd>{valid ? count(quantity) : "—"}</dd></div>
                  <div><dt>Price per share</dt><dd>{current ? `${units(current.priceUsdtMicros, 6)} USDT` : "—"}</dd></div>
                  {cookieCode || editingCode ? (
                    <div>
                      <dt>Referral code</dt>
                      <dd>{editingCode ? <input className="iv-input" aria-label="Referral code" autoComplete="off" spellCheck={false} maxLength={16} value={typedCode} onChange={(event) => setTypedCode(event.target.value.replace(/[^a-zA-Z0-9]/g, "").toUpperCase().slice(0, 16))} /> : <>{cookieCode} <button type="button" className="iv-text-link" onClick={() => setTypedCode(cookieCode ?? "")}>Change</button></>}</dd>
                    </div>
                  ) : null}
                </dl>
                {portal && !cookieCode && !editingCode && saleLimit !== null && saleLimit > 0n ? <button type="button" className="iv-text-link" onClick={() => setTypedCode("")}>Add a referral code</button> : null}
                {codeInvalid ? <p className="iv-form-error" role="alert">Enter a referral code of 6 to 16 letters or numbers, or leave it empty.</p> : null}
                <div className="iv-order-total">
                  <span>TOTAL</span>
                  <div>
                    <strong aria-live="polite" aria-busy={quote.isLoading}>{q ? `${q.costDisplay} ${q.symbol}` : quote.isLoading ? "Loading…" : "—"}</strong>
                    <small>{q ? `${q.symbol === "USDT" ? "" : `${units(q.usdMicros, 6)} USDT at today's rate · `}Network fee is paid in addition, from your ${chain?.nativeSymbol ?? "fee coin"} balance${hold ? ` · Price held for ${hold}` : ""}` : saleLimit === 0n ? "Not on sale right now" : "Choose how many shares"}</small>
                  </div>
                </div>
                <DataState error={quote.error} onRetry={() => void quote.mutate()} />
                </>}
                {comingSoon ? <Tag tone="neutral">{COMING_SOON_LABEL}</Tag> : <button className="iv-button iv-primary iv-full" disabled={!canBuy} onClick={() => { if (!chain || !q) return; setResume(undefined); setTotal(`${q.costDisplay} ${q.symbol}`); setCommand({ type: "BUY", projectId: id, chainId: chain.chainId, asset, quantity, amountAtomic: q.costAtomic, ...(referralCode ? { referralCode } : {}) }); }}>{block && saleLimit !== 0n ? BUY_BLOCK_LABELS[block] : q && valid ? `Buy ${count(quantity)} ${quantity === "1" ? "share" : "shares"} · ${q.costDisplay} ${q.symbol}` : "Buy shares"}</button>}
                <p className="iv-muted">{waiting ? <>{waiting.command.type === "CLAIM" ? "Claim" : "Purchase"} waiting for approval – <button type="button" className="iv-text-link" onClick={() => { setResume(waiting.progress); setTotal(waiting.total); setCommand(waiting.command); setWaiting(null); }}>Continue</button></> : notice === "coming_soon" ? COMING_SOON_NOTICE : saleLimit === 0n ? (current && !anyOpen ? "Sales haven't opened yet." : "There are no shares on sale now.") : block === "kyc" ? <>{KYC_NOTICE} <a className="iv-text-link" href={approvalOrigin} target="_blank" rel="noopener noreferrer">Verify in reID</a></> : block === "hni" ? <>{HNI_NOTICE} <Link className="iv-text-link" href="/invest/support">Contact support</Link> to join the waitlist.</> : block === "early_access" ? <>{EARLY_ACCESS_NOTICE} <Link className="iv-text-link" href="/invest/support">Ask support about early access</Link></> : "You'll approve in reID. Paying with USDT needs two approvals: a USDT spending approval, then the purchase."}</p>
                <small>Returns depend on future revenue. Review the exact transaction before signing.</small>
              </div>
            </div>
          </div>
        </Panel>

        {owned && holding ? (
          <Panel title="Your shares on each network" subtitle="Held in your reID wallet">
            <table className="iv-mc-table">
              <thead><tr><th>Network</th><th>Shares</th><th>Earnings to claim</th><th /></tr></thead>
              <tbody>
                {holding.chains.map((h) => (
                  <tr key={h.chainId}>
                    <td>{plainNetwork(h.network, chains.data?.chains.find((c) => c.chainId === h.chainId)?.name ?? h.network)}</td>
                    <td>{shares(h.shares)}</td>
                    <td>{validAtomic(h.claimableAtomic) ? `${units(h.claimableAtomic, h.usdtDecimals)} USDT` : "—"}</td>
                    <td>{validAtomic(h.claimableAtomic) && BigInt(h.claimableAtomic) > 0n ? <button type="button" className="iv-button" onClick={() => { setResume(undefined); setTotal(undefined); setCommand({ type: "CLAIM", projectId: id, chainId: h.chainId }); }}>Claim</button> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
        ) : null}
      </div>
      {command ? (
        <MultichainReview
          command={command}
          network={(() => { const c = live.find((item) => item.chainId === command.chainId); return c ? plainNetwork(c.network, c.name) : ""; })()}
          total={command.type === "BUY" ? total : undefined}
          payWith={command.type === "BUY" ? options.find((o) => o.chainId === command.chainId && o.asset === command.asset)?.label : undefined}
          resume={resume}
          onClose={(progress) => {
            setCommand(null);
            setResume(undefined);
            setWaiting(progress ? { command, progress, total } : null);
            void supply.mutate();
            void portfolio.mutate();
            void quote.mutate();
          }}
        />
      ) : null}
    </InvestorShell>
  );
}

type Step = { command: Command; intent: TransactionResponse | null; error: string; code?: string };
/** Where a review stands, so a review closed while waiting in reID can be reopened. */
export type ReviewProgress = { steps: Step[]; index: number };
const DONE = ["CONFIRMED", "INDEXED"];
const STILL_PROCESSING_MS = 120000;

function stepLabel(command: Command) {
  if (command.type === "APPROVE_USDT") return "USDT spending approval (step 1)";
  if (command.type === "CLAIM") return "Claim your earnings";
  return `Buy ${command.quantity} ${command.quantity === "1" ? "share" : "shares"}`;
}

export function MultichainReview({ command, network, onClose, total, payWith, resume }: {
  command: Command;
  network: string;
  /** Called with the review's progress when it is closed while still waiting in reID. */
  onClose: (progress?: ReviewProgress) => void;
  /** The quoted total for a purchase, e.g. "100 USDT". */
  total?: string;
  /** How a purchase is paid, e.g. "USDT on BNB Smart Chain". */
  payWith?: string;
  resume?: ReviewProgress;
}) {
  const { approvalOrigin } = usePlatform();
  const { notify } = useActionFeedback();
  const chains = useResource<ChainsResponse>("chains", 0);
  const wallet = useResource<MultichainWalletResponse>("multichain/wallet", 30000);
  const portfolio = useResource<MultichainPortfolioResponse>(command.type === "CLAIM" ? "multichain/portfolio" : null, 15000);
  const [steps, setSteps] = useState<Step[]>(resume?.steps ?? [{ command, intent: null, error: "" }]);
  const [index, setIndex] = useState(resume?.index ?? 0);
  const [busy, setBusy] = useState(false);
  // Nothing goes to reID until the investor has seen the summary and chosen "Send to reID".
  const [sent, setSent] = useState(Boolean(resume));
  const [confirmClose, setConfirmClose] = useState(false);
  const [slow, setSlow] = useState<string | null>(null);
  const keys = useRef(new Map<string, string>());
  const step = steps[index];
  const id = step?.intent?.id;
  const status = step?.intent?.status;
  const finished = steps.every((s) => s.intent && DONE.includes(s.intent.status));
  const chain = chains.error ? undefined : chains.data?.chains.find((c) => c.chainId === command.chainId);
  const coin = chain?.nativeSymbol;
  const balances = wallet.error ? undefined : wallet.data?.networks.find((n) => n.chainId === command.chainId && n.status === "ok");
  const noFeeCoin = Boolean(balances && validAtomic(balances.native.balanceAtomic) && BigInt(balances.native.balanceAtomic) === 0n);
  const holding = command.type === "CLAIM" && !portfolio.error ? portfolio.data?.items.find((i) => i.projectId === command.projectId)?.chains.find((c) => c.chainId === command.chainId) : undefined;
  const claimBlocked = command.type === "CLAIM" && noFeeCoin;
  const purchase = command.type !== "CLAIM";
  // Closing now would strand a request that reID is still waiting on.
  const pending = sent && !finished && !step?.error && (busy || (status !== undefined && !FINAL.includes(status)));
  // Only a request past CREATED can be picked up again (the reopened review polls it). While it is
  // still being prepared or submitted, closing passes no progress, so "Continue" is never offered
  // for a review that could not move on; Activity and the "already waiting" message cover it.
  const resumable = pending && !busy && status !== undefined && status !== "CREATED";
  const progress = (): ReviewProgress | undefined => (resumable ? { steps, index } : undefined);
  const processing = status === "BROADCAST" || status === "SUBMITTING";

  function update(i: number, patch: Partial<Step>) {
    setSteps((current) => current.map((s, n) => (n === i ? { ...s, ...patch } : s)));
  }

  async function start(i: number, list: Step[], retry = false) {
    const item = list[i];
    const name = `${i}:${item.command.type}`;
    if (retry || !keys.current.has(name)) keys.current.set(name, crypto.randomUUID());
    setBusy(true);
    update(i, { error: "", code: undefined });
    try {
      const prepared = await api<TransactionResponse>("multichain/transactions", { method: "POST", body: item.command, idempotencyKey: keys.current.get(name)! });
      update(i, { intent: prepared });
      const submitted = prepared.status === "CREATED" ? await api<TransactionResponse>(`multichain/transactions/${prepared.id}/submit`, { method: "POST" }) : prepared;
      update(i, { intent: submitted });
    } catch (e) {
      if (e instanceof PlatformError && e.code === "MC_APPROVE_USDT" && item.command.type === "BUY" && item.command.amountAtomic && !list.some((s) => s.command.type === "APPROVE_USDT")) {
        const allow: Step = { command: { type: "APPROVE_USDT", projectId: item.command.projectId, chainId: item.command.chainId, amountAtomic: item.command.amountAtomic }, intent: null, error: "" };
        const next = [...list.slice(0, i), allow, ...list.slice(i)];
        setSteps(next);
        setIndex(i);
        setBusy(false);
        await start(i, next);
        return;
      }
      update(i, { error: e instanceof Error ? e.message : "This couldn't be started. Try again.", code: e instanceof PlatformError ? e.code : undefined });
    } finally {
      setBusy(false);
    }
  }

  function send() {
    if (sent || claimBlocked) return;
    setSent(true);
    void start(0, steps);
  }

  function requestClose() {
    if (pending) setConfirmClose(true);
    else onClose();
  }

  useEffect(() => {
    if (!id || !status || FINAL.includes(status) || status === "CREATED") return;
    const timer = window.setInterval(async () => {
      try {
        const next = await api<TransactionResponse>(`multichain/transactions/${id}`);
        update(index, { intent: next });
        if (next.status === status || !FINAL.includes(next.status)) return;
        if (DONE.includes(next.status)) {
          if (index + 1 < steps.length) {
            setIndex(index + 1);
            void start(index + 1, steps);
          } else notify(steps[index].command.type === "CLAIM" ? "Earnings claimed." : "Done. Your shares are in your wallet.", { kind: "success" });
        } else update(index, { error: OUTCOME[next.status] ?? "This didn't go through. Nothing more will happen with this request." });
      } catch {
        return;
      }
    }, 4000);
    return () => window.clearInterval(timer);
  });

  // Processing that runs well past the usual minute says so, instead of waiting silently.
  useEffect(() => {
    if (!processing || !id) return;
    const key = `${id}:${status}`;
    const timer = window.setTimeout(() => setSlow(key), STILL_PROCESSING_MS);
    return () => window.clearTimeout(timer);
  }, [processing, id, status]);
  const stillProcessing = processing && slow === `${id}:${status}`;

  const title = command.type === "BUY" ? `Buy ${command.quantity} ${command.quantity === "1" ? "share" : "shares"}` : command.type === "APPROVE_USDT" ? "Approve USDT spending" : "Claim earnings";
  const url = step?.intent ? safeApproval(step.intent.approvalUrl, approvalOrigin) : null;
  const claimAmount = holding && validAtomic(holding.claimableAtomic) ? `${units(holding.claimableAtomic, holding.usdtDecimals)} USDT` : "—";
  const rows: [string, string][] = command.type === "CLAIM"
    ? [["Network", network || "—"], ["Earnings to claim", claimAmount]]
    : [
        ...(command.quantity ? [["Shares", count(command.quantity)] as [string, string]] : []),
        ["Pay with", payWith ?? (command.asset === "NATIVE" ? `${coin ?? "Fee coin"}${network ? ` on ${network}` : ""}` : `USDT${network ? ` on ${network}` : ""}`)],
        ...(command.referralCode ? [["Referral code", command.referralCode] as [string, string]] : []),
      ];
  const feeLine = `Network fee paid separately in ${coin ?? "the network’s fee coin"}.`;
  const what = purchase ? "purchase" : "claim";
  return (
    <Modal title={title} onClose={requestClose} guarded={pending} onDismissed={() => onClose(progress())}>
      <div className="iv-withdraw-summary">
        <dl>
          {rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          {command.type === "BUY" ? <div className="iv-summary-total"><dt>Total</dt><dd>{total ?? "—"}</dd></div> : null}
        </dl>
        <p>{feeLine}</p>
      </div>
      <ol className="iv-flow-steps">
        {steps.map((s, n) => {
          const state = s.intent && DONE.includes(s.intent.status) ? "done" : s.error ? "failed" : n === index ? "active" : "waiting";
          return (
            <li key={`${n}:${s.command.type}`} className={`is-${state}`}>
              <span aria-hidden="true">{state === "done" ? "✓" : n + 1}</span>
              <div><strong>{stepLabel(s.command)}</strong>{state === "done" ? <small>Done</small> : state === "active" ? <small>{s.intent ? STATUS[s.intent.status] ?? "Being checked" : sent ? "Sending to reID" : "Ready for your review"}</small> : null}</div>
            </li>
          );
        })}
      </ol>
      {confirmClose && pending ? (
        <div className="iv-flow-approve" role="alert">
          <p>Your {what} is still waiting for approval in reID. You can come back to it from Activity.</p>
          <div className="iv-action-row">
            <button type="button" className="iv-button" onClick={() => setConfirmClose(false)}>Keep waiting</button>
            <button type="button" className="iv-button iv-primary" onClick={() => onClose(progress())}>Close</button>
          </div>
        </div>
      ) : !sent ? (
        <div className="iv-flow-approve">
          {claimBlocked ? <p>You need a little {coin ?? "of the fee coin"} for the network fee. {chain ? <Link className="iv-text-link" href={`/invest/deposit?network=${chain.network}&asset=fee`}>Add {chain.nativeSymbol}</Link> : null}</p> : null}
          <button type="button" className="iv-button iv-primary" disabled={claimBlocked} onClick={send}>Send to reID</button>
        </div>
      ) : finished ? (
        <div className="iv-flow-done" role="status">
          <strong>{command.type === "CLAIM" ? "Your earnings are on their way to your wallet." : `All done. Your shares are in your reID wallet on ${network}.`}</strong>
          <div className="iv-action-row">
            <button type="button" className="iv-button iv-primary" onClick={() => onClose()}>Close</button>
            <Link className="iv-button" href={command.type === "CLAIM" ? "/invest/earnings" : "/invest/wallet"}>{command.type === "CLAIM" ? "View my earnings" : "View my shares"}</Link>
            <Link className="iv-button" href="/invest/activity">Activity</Link>
          </div>
        </div>
      ) : step?.error ? (
        <div className="iv-flow-error" role="alert">
          <p>{step.error}</p>
          {step.code?.startsWith("KYC_") ? <a className="iv-text-link" href={approvalOrigin} target="_blank" rel="noopener noreferrer">Verify in reID</a> : step.code === "MC_HNI_ONLY" || step.code === "MC_WHITELIST_ONLY" ? <Link className="iv-text-link" href="/invest/support">Contact support</Link> : step.code === "MC_PENDING" ? <Link className="iv-text-link" href="/invest/activity">Open Activity</Link> : null}
          <button type="button" className="iv-button iv-primary" disabled={busy} onClick={() => void start(index, steps, true)}>Try again</button>
        </div>
      ) : status === "AWAITING_APPROVAL" && url ? (
        <div className="iv-flow-approve">
          <p><strong>Approve in your reID app or your browser.</strong> We sent the request to your reID app. Scan this code with the app, or continue in your browser and sign in with your email.</p>
          <ReidApprovalQr url={url} />
          <a className="iv-button iv-primary" href={url} target="_blank" rel="noopener noreferrer">Continue in your browser</a>
        </div>
      ) : stillProcessing ? (
        <p className="iv-muted" role="status">Still processing. You can close this; the {what} stays in <Link className="iv-text-link" href="/invest/activity">Activity</Link>.</p>
      ) : processing ? (
        <p className="iv-muted" role="status">Processing. This usually takes under a minute.</p>
      ) : status === "RECONCILIATION_REQUIRED" ? (
        <p className="iv-muted" role="status">Being checked: we are confirming this transaction with the network. It stays in Activity.</p>
      ) : (
        <p className="iv-muted" role="status">{busy || !status ? "Sending to reID…" : "Preparing the request for reID…"}</p>
      )}
      {step?.intent?.explorerUrl ? <p><a href={step.intent.explorerUrl} target="_blank" rel="noreferrer">View on block explorer ↗</a></p> : null}
    </Modal>
  );
}
