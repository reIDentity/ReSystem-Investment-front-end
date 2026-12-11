"use client";
import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import useSWRInfinite from "swr/infinite";
import type { MultichainActivityResponse, MultichainPortfolioResponse, MultichainWalletResponse } from "@/lib/platform/api.generated";
import { api } from "@/lib/platform/client";
import { units } from "@/lib/platform/money";
import { formatShares, totalShares, unitsPerBlockOf } from "@/lib/platform/portal";
import { CopyButton, DataState, Initials, InvestorShell, Panel, Tag } from "./InvestorUI";
import { MultichainReview, type Command } from "./MultichainProduct";
import { usePlatform, useResource } from "./PlatformProvider";
import { ProjectIcon } from "./platform/ProjectIcon";
import "./MultichainWallet.css";

type Network = MultichainWalletResponse["networks"][number];
type Activity = MultichainActivityResponse["items"][number];
type Holding = MultichainPortfolioResponse["items"][number];

// One short name per network on every screen; `deposit` names the test network where money is sent.
const NETWORKS = [
  { key: "bsc-testnet", short: "BNB Smart Chain", deposit: "BNB Smart Chain testnet", coin: "BNB", usdt: "USDT (BEP-20)" },
  { key: "sepolia", short: "Ethereum", deposit: "Ethereum Sepolia (testnet)", coin: "ETH", usdt: "USDT (ERC-20)" },
  { key: "tron-nile", short: "TRON", deposit: "TRON Nile (testnet)", coin: "TRX", usdt: "USDT (TRC-20)" },
] as const;
// Configured guidance, not a live quote: roughly how much fee coin covers a few USDT
// purchases (allowance plus purchase) on each test network. Revisit if fees change.
const FEE_COIN_GUIDE: Record<string, { amount: string; purchases: number }> = {
  "tron-nile": { amount: "100", purchases: 3 },
  "bsc-testnet": { amount: "0.01", purchases: 10 },
  sepolia: { amount: "0.05", purchases: 5 },
};
const TYPES: Record<string, string> = {
  BUY: "Bought shares",
  APPROVE_USDT: "USDT spending approved (purchase step 1)",
  CLAIM: "Claimed earnings",
  TRANSFER_IN: "Shares received",
  TRANSFER_OUT: "Shares sent",
};
const STATUS_TONE: Record<string, string> = { confirmed: "green", pending: "blue", failed: "amber" };
const atomic = (value: string | null | undefined): value is string => typeof value === "string" && /^[0-9]+$/.test(value);
const networkName = (key: string) => NETWORKS.find((n) => n.key === key)?.short ?? key;
const amount = (value: string | null | undefined, decimals: number, symbol: string) => (atomic(value) ? `${units(value, decimals, Math.min(decimals, 6))} ${symbol}` : "—");
const usdtSix = (value: string | null | undefined, decimals: number) => {
  if (!atomic(value)) return null;
  return decimals >= 6 ? BigInt(value) / 10n ** BigInt(decimals - 6) : BigInt(value) * 10n ** BigInt(6 - decimals);
};
const claimableOf = (holding: Holding) => holding.chains.reduce((sum, c) => sum + (usdtSix(c.claimableAtomic, c.usdtDecimals) ?? 0n), 0n);
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

function Loading({ children }: { children: ReactNode }) {
  return (
    <div className="iv-loading-state" role="status">
      <span className="iv-skeleton" />
      {children}
    </div>
  );
}

function MoreProjectsSoon() {
  return (
    <div className="iv-mcw-soon">
      <strong>More projects coming soon</strong>
      <span>INFRA projects will appear here when INFRA launches.</span>
    </div>
  );
}

function AddressQr({ value, label }: { value: string; label: string }) {
  const [qr, setQr] = useState<{ value: string; data: string } | null>(null);
  useEffect(() => {
    let current = true;
    void import("qrcode")
      .then(({ toDataURL }) => toDataURL(value, { width: 240, margin: 2, errorCorrectionLevel: "M" }))
      .then((data) => {
        if (current) setQr({ value, data });
      })
      .catch(() => {
        if (current) setQr(null);
      });
    return () => {
      current = false;
    };
  }, [value]);
  return qr?.value === value ? (
    <Image className="iv-mcw-qr" src={qr.data} width={180} height={180} alt={label} unoptimized />
  ) : (
    <p role="status" className="iv-muted">Preparing QR code…</p>
  );
}

function useWallet() {
  return useResource<MultichainWalletResponse>("multichain/wallet", 30000);
}

function NetworkCard({ network, sendIn }: { network: Network; sendIn?: string }) {
  const meta = NETWORKS.find((n) => n.key === network.network);
  return (
    <article className="iv-mcw-network">
      <header>
        <h3>{meta?.short ?? network.name}</h3>
        {network.status === "ok" ? <Tag tone="green">Live</Tag> : <Tag tone="amber">Unavailable</Tag>}
      </header>
      <dl>
        <div>
          <dt>USDT</dt>
          <dd>{amount(network.usdt.balanceAtomic, network.usdt.decimals, "USDT")}</dd>
        </div>
        <div>
          <dt>{network.native.symbol}</dt>
          <dd>{amount(network.native.balanceAtomic, network.native.decimals, network.native.symbol)}</dd>
        </div>
      </dl>
      <p className="iv-muted">Held in your reID wallet</p>
      <div className="iv-action-row">
        <CopyButton value={network.address} />
        <a className="iv-button iv-small" href={network.explorerUrl} target="_blank" rel="noopener noreferrer">
          Explorer ↗
        </a>
        {sendIn ? (
          <a className="iv-button iv-small iv-primary" href={sendIn} target="_blank" rel="noopener noreferrer">
            Send in reID ↗
          </a>
        ) : (
          <Link className="iv-button iv-small iv-primary" href={`/invest/deposit?network=${network.network}`}>
            Deposit
          </Link>
        )}
      </div>
      {network.status !== "ok" ? <p className="iv-muted">reID could not read this network right now. {meta ? `Your ${meta.short} balance` : "This balance"} is not included in the total.</p> : null}
    </article>
  );
}

function QuickActions({ claimable }: { claimable: bigint | undefined }) {
  return (
    <Panel title="Quick actions" className="iv-quick-actions">
      <Link href="/invest/deposit"><Initials name="↓" />Deposit funds</Link>
      <Link href="/invest/explore"><Initials name="+" />Buy shares</Link>
      <Link href="/invest/earnings"><Initials name="$" tone="dark" />{claimable ? `Claim ${units(claimable.toString(), 6)} USDT` : "Claim earnings"}</Link>
      <Link href="/invest/withdraw"><Initials name="↑" tone="neutral" />Withdraw</Link>
      <Link href="/invest/marketplace"><Initials name="⇄" tone="neutral" />Sell shares <Tag tone="neutral">Coming soon</Tag></Link>
    </Panel>
  );
}

export function MultichainWallet() {
  const wallet = useWallet();
  const portfolio = useResource<MultichainPortfolioResponse>("multichain/portfolio", 30000);
  const w = wallet.error ? undefined : wallet.data;
  const items = portfolio.error ? undefined : portfolio.data?.items;
  const holdings = items ?? [];
  const claimable = items?.reduce((sum, h) => sum + claimableOf(h), 0n);
  return (
    <InvestorShell page="wallet" title="Wallet" subtitle="Your reID wallet on BNB Smart Chain, Ethereum and TRON">
      <div className="iv-wallet-top">
        <Panel className="iv-mcw-summary">
          <p className="iv-eyebrow">USDT across all networks</p>
          <strong>{w ? amount(w.usdtTotalAtomic, w.usdtTotalDecimals, "USDT") : "—"}</strong>
          {w ? <p className="iv-muted">{w.complete ? "Balances read from reID just now." : "Some networks could not be read, so this total may be incomplete."} Fee coins (TRX / BNB / ETH) are shown on each network and are not converted.</p> : null}
        </Panel>
        <QuickActions claimable={claimable} />
      </div>
      {wallet.isLoading || portfolio.isLoading ? (
        <Loading>Loading your balances…</Loading>
      ) : (
        <DataState
          error={wallet.error || portfolio.error}
          onRetry={() => {
            void wallet.mutate();
            void portfolio.mutate();
          }}
        />
      )}
      {w ? (
        <div className="iv-mcw-grid">
          {w.networks.map((network) => (
            <NetworkCard key={network.chainId} network={network} />
          ))}
        </div>
      ) : null}
      <Panel title="Your shares" subtitle="Shares you hold in each project, by network">
        {items && holdings.length === 0 ? (
          <p className="iv-empty">
            You don’t hold any shares yet. <Link href="/invest/explore">Explore projects</Link>
          </p>
        ) : null}
        {holdings.length ? (
          <div className="iv-table-scroll">
            <table className="iv-mcw-table">
              <thead>
                <tr>
                  <th>Project</th>
                  <th>Network</th>
                  <th>Shares</th>
                </tr>
              </thead>
              <tbody>
                {holdings.flatMap((h) =>
                  h.chains.map((c) => (
                    <tr key={`${h.projectId}-${c.chainId}`}>
                      <td>
                        <Link href={`/invest/products/${h.projectId}`}>{h.title}</Link>
                      </td>
                      <td>{networkName(c.network)}</td>
                      <td>{formatShares(c.shares, unitsPerBlockOf(h))}</td>
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          </div>
        ) : null}
      </Panel>
    </InvestorShell>
  );
}

const DEPOSIT_ORDER = ["tron-nile", "bsc-testnet", "sepolia"];
type Balances = Record<string, { usdt: string; native: string }>;

/** What arrived since the page opened: balance increases per network, oldest reading kept as the baseline. */
function useArrivals(w: MultichainWalletResponse | undefined) {
  const [baseline, setBaseline] = useState<Balances>({});
  const fresh = (w?.networks ?? []).filter((n) => !(n.network in baseline) && atomic(n.usdt.balanceAtomic) && atomic(n.native.balanceAtomic));
  if (fresh.length) setBaseline({ ...baseline, ...Object.fromEntries(fresh.map((n) => [n.network, { usdt: n.usdt.balanceAtomic!, native: n.native.balanceAtomic! }])) });
  const arrivals: string[] = [];
  for (const n of w?.networks ?? []) {
    const start = baseline[n.network];
    if (!start) continue;
    const name = networkName(n.network);
    if (atomic(n.usdt.balanceAtomic) && BigInt(n.usdt.balanceAtomic) > BigInt(start.usdt))
      arrivals.push(`+${amount((BigInt(n.usdt.balanceAtomic) - BigInt(start.usdt)).toString(), n.usdt.decimals, "USDT")} on ${name}`);
    if (atomic(n.native.balanceAtomic) && BigInt(n.native.balanceAtomic) > BigInt(start.native))
      arrivals.push(`+${amount((BigInt(n.native.balanceAtomic) - BigInt(start.native)).toString(), n.native.decimals, n.native.symbol)} on ${name}`);
  }
  return arrivals;
}

export function MultichainDeposit() {
  const params = useSearchParams();
  const wallet = useWallet();
  const w = wallet.error ? undefined : wallet.data;
  const requested = params.get("network");
  const [choice, setChoice] = useState<string | null>(null);
  const [kind, setKind] = useState<"USDT" | "FEE">(params.get("asset") === "fee" ? "FEE" : "USDT");
  const selected = choice ?? (NETWORKS.some((n) => n.key === requested) ? requested! : "tron-nile");
  const network = w?.networks.find((n) => n.network === selected);
  const meta = NETWORKS.find((n) => n.key === selected)!;
  const ordered = DEPOSIT_ORDER.map((key) => NETWORKS.find((n) => n.key === key)!);
  const coin = network?.native.symbol ?? meta.coin;
  const what = kind === "USDT" ? meta.usdt : coin;
  const guide = FEE_COIN_GUIDE[selected];
  const noFee = network && atomic(network.native.balanceAtomic) && BigInt(network.native.balanceAtomic) === 0n;
  const arrivals = useArrivals(w);
  return (
    <InvestorShell page="deposit" title="Deposit" subtitle="Deposit USDT to your reID wallet to buy shares">
      {wallet.isLoading ? <Loading>Loading your balances…</Loading> : <DataState error={wallet.error} onRetry={() => void wallet.mutate()} />}
      <div className="iv-main-sidebar iv-deposit-page">
        <Panel className="iv-deposit-form">
          <fieldset className="iv-deposit-options">
            <legend>1. What are you adding?</legend>
            <div className="iv-deposit-methods iv-add-two">
              <label className={kind === "USDT" ? "iv-selected-option" : ""}>
                <input type="radio" name="deposit-kind" checked={kind === "USDT"} onChange={() => setKind("USDT")} />
                <span><strong>USDT</strong><small>Digital dollars. You buy shares with these.</small></span>
              </label>
              <label className={kind === "FEE" ? "iv-selected-option" : ""}>
                <input type="radio" name="deposit-kind" checked={kind === "FEE"} onChange={() => setKind("FEE")} />
                <span><strong>Fee coin ({coin})</strong><small>A small amount pays the network fee for each purchase.</small></span>
              </label>
            </div>
          </fieldset>
          <fieldset className="iv-deposit-options">
            <legend>2. Which test network are you sending on?</legend>
            <div className="iv-deposit-methods iv-add-networks">
              {ordered.map((n) => (
                <label key={n.key} className={selected === n.key ? "iv-selected-option" : ""}>
                  <input type="radio" name="deposit-network" checked={selected === n.key} onChange={() => setChoice(n.key)} />
                  <span><strong>{n.deposit}</strong><small>{kind === "USDT" ? n.usdt : n.coin} · Test network: send test {kind === "USDT" ? "USDT" : n.coin} only</small></span>
                </label>
              ))}
              <label className="iv-method-coming">
                <span className="iv-method-coming-content" aria-hidden="true"><input type="radio" disabled tabIndex={-1} /><span><strong>INFRA</strong><small>reAED and USDT</small></span></span>
                <span className="iv-coming-soon">Coming soon</span>
                <span className="sr-only">INFRA — Coming soon, unavailable</span>
              </label>
            </div>
          </fieldset>
          <div>
            <p className="iv-add-step">3. Send {what} to your address</p>
            {network ? (
              <div className="iv-deposit-address">
                <div className="iv-qr"><AddressQr value={network.address} label={`QR code for your ${meta.short} address`} /></div>
                <div>
                  <p>Send <strong>{what}</strong> on <strong>{meta.deposit}</strong> to</p>
                  <code data-deposit-wallet>{network.address}</code>
                  <div className="iv-action-row"><CopyButton value={network.address} /><Tag tone="amber">{meta.short} network only</Tag></div>
                  <small className="iv-add-warning">Send on {meta.deposit} only. Money sent on another network can be lost. Real funds sent from an exchange will not arrive here.</small>
                </div>
              </div>
            ) : (
              <p className="iv-muted">{wallet.isLoading ? "Loading your address…" : "Your address for this network isn’t available right now."}</p>
            )}
          </div>
          {network ? (
            <div className="iv-add-arrival" role="status">
              <strong>{arrivals.length ? `Received ${arrivals.join(" and ")}. Next: choose a project` : "We’ll show it here when it arrives."}</strong>
              {arrivals.length ? <span><Link className="iv-text-link" href="/invest/explore">Buy shares</Link></span> : null}
              <span>You have {amount(network.usdt.balanceAtomic, network.usdt.decimals, "USDT")} and {amount(network.native.balanceAtomic, network.native.decimals, network.native.symbol)} on {meta.short}. This updates every 30 seconds.</span>
              {kind === "FEE" && guide ? <span>Send about {guide.amount} {coin}. That usually covers about {guide.purchases} purchases; fees vary.</span> : null}
              {kind === "USDT" && noFee ? <span>You’ll also need a little {coin} for the network fee{guide ? ` (send about ${guide.amount} ${coin})` : ""}. <button type="button" className="iv-text-link" onClick={() => setKind("FEE")}>Add {coin}</button></span> : null}
            </div>
          ) : null}
        </Panel>
        <Panel title="Your money" className="iv-recent-deposits">
          {w ? (
            w.networks.map((n) => (
              <div className="iv-recent-row" key={n.chainId}>
                <div><strong>{networkName(n.network)}</strong><small className="iv-muted">{n.status === "ok" ? "Up to date" : "Unavailable right now"}</small></div>
                <span><strong>{amount(n.usdt.balanceAtomic, n.usdt.decimals, "USDT")}</strong><small className="iv-muted">{amount(n.native.balanceAtomic, n.native.decimals, n.native.symbol)}</small></span>
              </div>
            ))
          ) : null}
          <div className="iv-action-row"><Link className="iv-button iv-small" href="/invest/wallet">Open wallet</Link></div>
        </Panel>
      </div>
    </InvestorShell>
  );
}

export function MultichainWithdraw() {
  const { approvalOrigin } = usePlatform();
  const wallet = useWallet();
  const w = wallet.error ? undefined : wallet.data;
  return (
    <InvestorShell page="withdraw" title="Withdraw" subtitle="Send funds from your reID wallet">
      <Panel title="Send from the reID app">
        <ol className="iv-mcw-rules">
          <li>Open reID and pick the network.</li>
          <li>Enter the address and amount. Keep a little fee coin (TRX / BNB / ETH) for the network fee.</li>
          <li>Approve in reID, then check the transfer with Explorer below.</li>
        </ol>
        <div className="iv-action-row">
          <a className="iv-button iv-primary" href={approvalOrigin} target="_blank" rel="noopener noreferrer">
            Open reID ↗
          </a>
          <span className="iv-muted">
            Want to sell shares instead? <Link href="/invest/marketplace">Resale marketplace</Link> (coming soon)
          </span>
        </div>
      </Panel>
      {wallet.isLoading ? <Loading>Loading your balances…</Loading> : <DataState error={wallet.error} onRetry={() => void wallet.mutate()} />}
      {w ? (
        <Panel title="Your addresses" subtitle="Balances you can send from reID">
          <div className="iv-mcw-grid">
            {w.networks.map((network) => (
              <NetworkCard key={network.chainId} network={network} sendIn={approvalOrigin} />
            ))}
          </div>
        </Panel>
      ) : null}
    </InvestorShell>
  );
}

export function MultichainEarnings() {
  const portfolio = useResource<MultichainPortfolioResponse>("multichain/portfolio", 30000);
  const [claim, setClaim] = useState<{ command: Command; network: string } | null>(null);
  const items = portfolio.error ? [] : (portfolio.data?.items ?? []);
  const totals = (() => {
    let claimable = 0n,
      claimed = 0n,
      complete = true;
    for (const h of items)
      for (const c of h.chains) {
        const a = usdtSix(c.claimableAtomic, c.usdtDecimals),
          b = usdtSix(c.claimedAtomic, c.usdtDecimals);
        if (a === null || b === null) complete = false;
        claimable += a ?? 0n;
        claimed += b ?? 0n;
      }
    return { claimable, claimed, complete };
  })();
  return (
    <InvestorShell page="earnings" title="My earnings" subtitle="Earnings from the projects you own, paid in USDT on each network">
      {portfolio.isLoading ? <Loading>Loading your earnings…</Loading> : <DataState error={portfolio.error} onRetry={() => void portfolio.mutate()} />}
      {portfolio.data && !portfolio.error ? (
        <div className="iv-mcw-kpis">
          <Panel>
            <p className="iv-eyebrow">Available to claim</p>
            <strong>{units(totals.claimable.toString(), 6)} USDT</strong>
          </Panel>
          <Panel>
            <p className="iv-eyebrow">Claimed so far</p>
            <strong>{units(totals.claimed.toString(), 6)} USDT</strong>
          </Panel>
          {!totals.complete ? <p className="iv-muted">Some amounts could not be read right now, so these totals may be incomplete.</p> : null}
        </div>
      ) : null}
      {portfolio.data && !portfolio.error && items.length === 0 ? (
        <p className="iv-empty">
          You don’t own any shares yet, so there is nothing to claim. <Link href="/invest/explore">Explore projects</Link>
        </p>
      ) : null}
      {items.map((h: Holding) => (
        <Panel key={h.projectId} title={h.title} subtitle={`${formatShares(h.totalShares, unitsPerBlockOf(h))} shares across ${plural(h.chains.length, "network", "networks")}`}>
          <div className="iv-table-scroll">
            <table className="iv-mcw-table iv-mcw-earnings">
              <thead>
                <tr>
                  <th>Network</th>
                  <th>Shares</th>
                  <th>Claimable</th>
                  <th>Claimed so far</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {h.chains.map((c) => {
                  const claimable = atomic(c.claimableAtomic) ? BigInt(c.claimableAtomic) : 0n;
                  // Only a verified zero reads "Nothing to claim yet"; an unknown amount stays a disabled "Claim" (Q4).
                  const nothing = atomic(c.claimableAtomic) && claimable === 0n;
                  return (
                    <tr key={c.chainId}>
                      <td data-label="Network">{networkName(c.network)}</td>
                      <td data-label="Shares">{formatShares(c.shares, unitsPerBlockOf(h))}</td>
                      <td data-label="Claimable">{amount(c.claimableAtomic, c.usdtDecimals, "USDT")}</td>
                      <td data-label="Claimed so far">{amount(c.claimedAtomic, c.usdtDecimals, "USDT")}</td>
                      <td>
                        <button type="button" className="iv-button iv-small iv-primary" disabled={claimable === 0n} onClick={() => setClaim({ command: { type: "CLAIM", projectId: h.projectId, chainId: c.chainId }, network: networkName(c.network) })}>
                          {nothing ? "Nothing to claim yet" : "Claim"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Panel>
      ))}
      {claim ? (
        <MultichainReview
          command={claim.command}
          network={claim.network}
          onClose={() => {
            setClaim(null);
            void portfolio.mutate();
          }}
        />
      ) : null}
    </InvestorShell>
  );
}

/** One plain line on why a row is pending or failed, and what to do next. */
function ActivityHelp({ item }: { item: Activity }) {
  const { approvalOrigin } = usePlatform();
  if (item.status === "pending")
    return item.txHash ? (
      <small className="iv-muted">Confirming on {networkName(item.network)}, usually a few minutes.</small>
    ) : (
      <small className="iv-muted">
        Waiting for your approval in reID.{" "}
        {approvalOrigin ? (
          <a className="iv-text-link" href={`${approvalOrigin}/tx-approve`} target="_blank" rel="noopener noreferrer">
            Open reID ↗
          </a>
        ) : null}
      </small>
    );
  if (item.status === "failed")
    return item.txHash ? (
      <small className="iv-muted">
        Failed on the network. The fee may have been used. <Link className="iv-text-link" href="/invest/support">Support</Link>
      </small>
    ) : (
      <small className="iv-muted">Not sent. Nothing left your wallet.</small>
    );
  return null;
}

function ActivityRow({ item, highlighted = false }: { item: Activity; highlighted?: boolean }) {
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (highlighted) row.current?.scrollIntoView?.({ block: "center" });
  }, [highlighted]);
  const value = item.amountAtomic && item.decimals !== null && item.symbol ? amount(item.amountAtomic, item.decimals, item.symbol) : null;
  const shares = item.quantity ? formatShares(item.quantity, unitsPerBlockOf(item)) : null;
  return (
    <li ref={row} className={highlighted ? "iv-mcw-activity-row iv-you-row" : "iv-mcw-activity-row"} aria-current={highlighted ? "true" : undefined}>
      <div>
        <strong>{TYPES[item.type] ?? item.type}</strong>
        <span className="iv-muted">
          {item.projectTitle ?? "Project"} · {networkName(item.network)}
        </span>
      </div>
      <div>
        {shares ? <span>{shares} {shares === "1" ? "share" : "shares"}</span> : null}
        {value ? <span>{item.type === "APPROVE_USDT" ? `Limit: ${value}` : value}</span> : null}
      </div>
      <div>
        <Tag tone={STATUS_TONE[item.status] ?? "neutral"}>{item.status === "confirmed" ? "Confirmed" : item.status === "pending" ? "Pending" : "Failed"}</Tag>
        <ActivityHelp item={item} />
        <time dateTime={item.at}>{new Date(item.at).toLocaleString()}</time>
        {item.explorerUrl ? (
          <a href={item.explorerUrl} target="_blank" rel="noopener noreferrer">
            View on block explorer ↗
          </a>
        ) : null}
      </div>
    </li>
  );
}

/** Activity ids from the app are `app:<intent id>`; a notification names the intent id. */
const isIntent = (item: Activity, intent: string) => item.id === intent || item.id === `app:${intent}`;

export function MultichainActivityFeed({ network = "", type = "", intent }: { network?: string; type?: string; intent?: string }) {
  const { live } = usePlatform();
  const query = (cursor: string | null) => {
    const q = new URLSearchParams();
    if (network) q.set("network", network);
    if (type) q.set("type", type);
    if (cursor) q.set("cursor", cursor);
    const s = q.toString();
    return `multichain/activity${s ? `?${s}` : ""}`;
  };
  const pages = useSWRInfinite<MultichainActivityResponse>(
    (index, previous: MultichainActivityResponse | null) => (!live ? null : index === 0 ? query(null) : previous?.nextCursor ? query(previous.nextCursor) : null),
    (path: string) => api<MultichainActivityResponse>(path),
    { revalidateFirstPage: true, refreshInterval: 30000, shouldRetryOnError: false },
  );
  const items = (pages.data ?? []).flatMap((p) => p.items);
  const more = pages.data?.at(-1)?.nextCursor;
  const found = intent ? items.some((item) => isIntent(item, intent)) : false;
  return (
    <>
      {pages.isLoading ? (
        <Loading>Loading your activity…</Loading>
      ) : (
        <DataState error={pages.error} empty={!pages.error && items.length === 0} onRetry={() => void pages.mutate()}>
          No activity yet.
        </DataState>
      )}
      {intent && pages.data && !pages.error && !found ? (
        <p className="iv-muted" role="status">
          {/* Only a fully loaded feed can say the transaction is not recorded yet; an older one may be on a later page. */}
          {more ? "This transaction is further down. Load more to find it." : "This transaction is still being processed. It will appear here once it is recorded."}
        </p>
      ) : null}
      {items.length ? (
        <ul className="iv-mcw-activity">
          {items.map((item) => (
            <ActivityRow key={item.id} item={item} highlighted={Boolean(intent && isIntent(item, intent))} />
          ))}
        </ul>
      ) : null}
      {more ? (
        <button type="button" className="iv-button" disabled={pages.isValidating} onClick={() => void pages.setSize(pages.size + 1)}>
          Load more
        </button>
      ) : null}
    </>
  );
}

export function MultichainActivity({ intent }: { intent?: string }) {
  const [network, setNetwork] = useState("");
  const [type, setType] = useState("");
  return (
    <InvestorShell page="activity" title="Activity" subtitle="Purchases, claims and share transfers on BNB Smart Chain, Ethereum and TRON">
      <Panel>
        <div className="iv-mcw-filters">
          <label>
            Network
            <select value={network} onChange={(e) => setNetwork(e.target.value)}>
              <option value="">All networks</option>
              {NETWORKS.map((n) => (
                <option key={n.key} value={n.key}>
                  {n.short}
                </option>
              ))}
            </select>
          </label>
          <label>
            Type
            <select value={type} onChange={(e) => setType(e.target.value)}>
              <option value="">All activity</option>
              {Object.entries(TYPES).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <MultichainActivityFeed key={`${network}-${type}`} network={network} type={type} intent={network || type ? undefined : intent} />
      </Panel>
    </InvestorShell>
  );
}

/** The approved Figma Home holding card (7:844), with this project's own artwork where it has one. */
function HoldingCard({ holding }: { holding: Holding }) {
  const claimable = claimableOf(holding);
  const claimed = holding.chains.reduce((sum, c) => sum + (usdtSix(c.claimedAtomic, c.usdtDecimals) ?? 0n), 0n);
  const readable = (field: "claimableAtomic" | "claimedAtomic") => holding.chains.every((c) => atomic(c[field]));
  return (
    <article className="iv-holding-card iv-home-holding-card">
      <div className="iv-holding-title">
        <ProjectIcon id={holding.projectId} title={holding.title} />
        <div>
          <h3>{holding.title}</h3>
          <small>{holding.chains.map((c) => networkName(c.network)).join(" · ")}</small>
        </div>
        <Tag tone={claimable > 0n ? "green" : "neutral"}>{claimable > 0n ? "To claim" : "Holding"}</Tag>
      </div>
      <dl>
        <div>
          <dt>Shares</dt>
          <dd>{formatShares(holding.totalShares, unitsPerBlockOf(holding))}</dd>
        </div>
        <div>
          <dt>To claim</dt>
          <dd className="iv-home-claim-amount">{readable("claimableAtomic") ? `${units(claimable.toString(), 6)} USDT` : "—"}</dd>
        </div>
        <div>
          <dt>Claimed</dt>
          <dd>{readable("claimedAtomic") ? `${units(claimed.toString(), 6)} USDT` : "—"}</dd>
        </div>
      </dl>
      <div className="iv-two-buttons">
        <Link className="iv-button iv-blue" href="/invest/earnings">My earnings</Link>
        <Link className="iv-button iv-primary" href={`/invest/products/${holding.projectId}`}>Manage</Link>
      </div>
    </article>
  );
}

type Kpi = { title: string; value: string; note: string; href: string; loading: boolean; failed: boolean; retry: () => void };

function KpiCard({ title, value, note, href, loading, failed, retry }: Kpi) {
  // A failed card keeps its slot and offers Retry; a link cannot hold a button.
  if (failed)
    return (
      <div className="iv-panel iv-mcw-kpi">
        <p className="iv-eyebrow">{title}</p>
        <strong>—</strong>
        <small>
          Couldn’t load –{" "}
          <button type="button" className="iv-text-link" onClick={retry}>
            Retry
          </button>
        </small>
      </div>
    );
  return (
    <Link href={href} className="iv-panel iv-mcw-kpi">
      <p className="iv-eyebrow">{title}</p>
      <strong>{loading ? "—" : value}</strong>
      <small>{loading ? "Loading…" : note}</small>
    </Link>
  );
}

function GetStarted() {
  return (
    <p className="iv-empty">
      Get started: 1. <Link href="/invest/deposit">Deposit</Link> USDT and a little fee coin (TRX / BNB / ETH) → 2. <Link href="/invest/explore">Choose a project</Link> → 3. Buy shares
    </p>
  );
}

export function MultichainHome() {
  const { user } = usePlatform();
  const wallet = useWallet();
  const portfolio = useResource<MultichainPortfolioResponse>("multichain/portfolio", 30000);
  const activity = useResource<MultichainActivityResponse>("multichain/activity", 30000);
  const w = wallet.error ? undefined : wallet.data;
  const items = portfolio.error ? undefined : portfolio.data?.items;
  const recent = activity.error ? undefined : activity.data?.items;
  const shares = items ? totalShares(items) : undefined;
  const claimable = items?.reduce((sum, h) => sum + claimableOf(h), 0n);
  const claimNetworks = new Set((items ?? []).flatMap((h) => h.chains.filter((c) => (usdtSix(c.claimableAtomic, c.usdtDecimals) ?? 0n) > 0n).map((c) => c.network))).size;
  const pending = recent?.filter((item) => item.status === "pending").length;
  const state = (resource: { isLoading: boolean; error: unknown; data: unknown; mutate: () => unknown }) => ({ loading: resource.isLoading && resource.data === undefined, failed: Boolean(resource.error), retry: () => void resource.mutate() });
  const cards: Kpi[] = [
    { title: "Wallet balance", value: w ? amount(w.usdtTotalAtomic, w.usdtTotalDecimals, "USDT") : "—", note: w && !w.complete ? "Some networks could not be read" : "USDT across all networks", href: "/invest/wallet", ...state(wallet) },
    { title: "Available to claim", value: claimable === undefined ? "—" : `${units(claimable.toString(), 6)} USDT`, note: claimable === undefined ? "Earnings in USDT" : claimNetworks ? `On ${plural(claimNetworks, "network", "networks")} – open My earnings` : "Nothing to claim yet", href: "/invest/earnings", ...state(portfolio) },
    { title: "Shares held", value: shares === undefined ? "—" : shares, note: items ? plural(items.length, "project", "projects") : "Across all projects", href: "/invest/wallet", ...state(portfolio) },
    { title: "Pending", value: pending === undefined ? "—" : String(pending), note: pending === undefined ? "Purchases and claims" : pending ? "Purchases and claims waiting" : "Nothing waiting", href: "/invest/activity", ...state(activity) },
  ];
  return (
    <InvestorShell page="home" title={`Welcome back, ${user.name.split(/\s+/)[0]}`} subtitle="Your balance, shares and earnings at a glance">
      <div className="iv-mcw-kpis iv-kpis">
        {cards.map((card) => (
          <KpiCard key={card.title} {...card} />
        ))}
      </div>
      <DataState error={wallet.error || portfolio.error} onRetry={() => { void wallet.mutate(); void portfolio.mutate(); }} />
      <Panel className="iv-holdings iv-home-holdings">
        <div className="iv-panel-toolbar"><h2>Your holdings</h2></div>
        {portfolio.isLoading ? <Loading>Loading your shares…</Loading> : null}
        {items && items.length === 0 ? (
          <div className="iv-home-holdings-empty" role="status">
            <strong>You don’t hold any shares yet</strong>
            <p>Explore projects and build your portfolio at your own pace.</p>
            <Link className="iv-button" href="/invest/explore">Explore projects →</Link>
          </div>
        ) : null}
        {items?.length ? (
          <div className="iv-holding-grid">
            {items.map((holding) => (
              <HoldingCard key={holding.projectId} holding={holding} />
            ))}
          </div>
        ) : null}
      </Panel>
      <Panel title="Recent activity">
        {activity.isLoading ? <Loading>Loading your activity…</Loading> : <DataState error={activity.error} onRetry={() => void activity.mutate()} />}
        {recent && recent.length === 0 ? <GetStarted /> : null}
        {recent?.length ? (
          <ul className="iv-mcw-activity">
            {recent.slice(0, 5).map((item) => (
              <ActivityRow key={item.id} item={item} />
            ))}
          </ul>
        ) : null}
        <Link className="iv-button iv-small" href="/invest/activity">
          See all activity
        </Link>
      </Panel>
      <MoreProjectsSoon />
    </InvestorShell>
  );
}

export function MarketplaceComingSoon() {
  return (
    <InvestorShell page="marketplace" title="Resale marketplace" subtitle="Buy and sell shares with other investors">
      <Panel className="iv-mcw-summary">
        <Tag tone="neutral">Coming soon</Tag>
        <p>Reselling shares on BNB Smart Chain, Ethereum and TRON is coming soon. Until then, your shares stay in your reID wallet and keep earning.</p>
        <Link className="iv-button iv-primary" href="/invest/explore">
          Explore projects
        </Link>
      </Panel>
    </InvestorShell>
  );
}
