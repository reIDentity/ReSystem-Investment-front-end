"use client";
import Link from "next/link";
import { useId, type CSSProperties, type ReactNode } from "react";
import type { MultichainPortfolioResponse, MultichainWalletResponse } from "@/lib/platform/api.generated";
import { ART, type Cell } from "@/lib/blocks";
import { units } from "@/lib/platform/money";
import { formatShares } from "@/lib/platform/portal";
import { Blocks } from "../blocks/Blocks";
import { Go, Pixel, type PixelIcon } from "../blocks/Pixel";
import { CopyButton, DataState, Figure, GoLink, Loading, PageHead, Panel, Tag } from "./InvestorUI";
import { NETWORKS, amount, atomic, claimableOf, networkName, unitsOn, usdtFigure, usdtSix, type Holding, type WalletNetwork } from "./networks";
import { usePlatform, useResource } from "./PlatformProvider";

/** What reID reports for each network. `first` is true until the first answer, so a retry does not count. */
function useWallet() {
  const { data, error, isLoading, mutate } = useResource<MultichainWalletResponse>("multichain/wallet", 30000);
  return { wallet: error ? undefined : data, error, isLoading, first: isLoading && !error, mutate };
}

/** Every digit of an amount, with cents written in full: "1,034.50", "0.123456". */
const exact = (micros: bigint) => units(micros.toString(), 6).replace(/\.\d$/, "$&0");
/** Enough of an address to recognise it by. */
const short = (address: string) => `${address.slice(0, 8)}…${address.slice(-6)}`;

/** A large target: what it does at the bottom left, its icon at the top right. A long amount makes its words smaller, so it is never broken over two lines. */
function Tile({ href, icon, tone, soon = false, children }: { href: string; icon: PixelIcon; tone?: "blue" | "ink" | "ready"; soon?: boolean; children: string }) {
  const longest = Math.max(...children.split(" ").map(word => word.length));
  return (
    <li>
      <Link className={`iv-tile${tone ? ` iv-tile--${tone}` : ""}`} href={href}>
        <Pixel icon={icon} />
        <span style={{ "--n": longest } as CSSProperties}>{children}</span>
        {soon ? <> <Tag tone="neutral">Coming soon</Tag></> : null}
      </Link>
    </li>
  );
}

function QuickActions({ claimable }: { claimable: bigint }) {
  return (
    <Panel title="Quick actions">
      <ul className="iv-tiles iv-tiles--five">
        <Tile href="/invest/deposit" icon="down" tone="blue">Deposit funds</Tile>
        <Tile href="/invest/explore" icon="plus" tone="ink">Buy shares</Tile>
        <Tile href="/invest/earnings" icon="revenue" tone={claimable ? "ready" : undefined}>{claimable ? `Claim ${usdtFigure(claimable)} USDT` : "Claim earnings"}</Tile>
        <Tile href="/invest/withdraw" icon="up">Withdraw</Tile>
        <Tile href="/invest/marketplace" icon="shop" soon>Sell shares</Tile>
      </ul>
    </Panel>
  );
}

/** What the wallet holds on one network. `sendIn` is where the money can be sent from. */
function NetworkCard({ network, sendIn }: { network: WalletNetwork; sendIn?: string }) {
  const name = useId();
  const known = NETWORKS.find(n => n.key === network.network);
  const usdt = usdtSix(network.usdt.balanceAtomic, network.usdt.decimals);
  const read = network.status === "ok";
  return (
    <article className="iv-net" aria-labelledby={name}>
      <header>
        <h3 id={name}>{known?.short ?? network.name}</h3>
        <Tag tone={read ? "green" : "amber"}>{read ? "Live" : "Unavailable"}</Tag>
      </header>
      <Figure value={usdt === null ? null : exact(usdt)} unit="USDT" />
      <dl className="facts">
        <div><dt>Fee coin</dt><dd>{amount(network.native.balanceAtomic, network.native.decimals, network.native.symbol)}</dd></div>
        {/* Copied by hand, the short form still gives the whole address, for browsers that refuse the button. */}
        <div><dt>Address</dt><dd><code onCopy={event => { event.preventDefault(); event.clipboardData.setData("text/plain", network.address); }}>{short(network.address)}</code></dd></div>
      </dl>
      {read ? null : <p className="iv-net__why">reID could not read this network right now.{sendIn ? null : ` ${known ? `Your ${known.short} balance` : "This balance"} is not included in the total.`}</p>}
      <div className="iv-net__go">
        <CopyButton value={network.address} />
        <a className="chip" href={network.explorerUrl} target="_blank" rel="noopener noreferrer">Explorer ↗</a>
        {sendIn
          ? <a className="btn btn--ink btn--small" href={sendIn} target="_blank" rel="noopener noreferrer">Send in reID ↗</a>
          : <Link className="btn btn--ink btn--small" href={`/invest/deposit?network=${network.network}`}>Deposit</Link>}
      </div>
    </article>
  );
}

const reading = <Loading>Loading your balances…</Loading>;

/** One card for each network. Until they are read their places are kept, with `children` in the first, so nothing jumps. */
function NetworkCards({ networks, sendIn, children }: { networks?: readonly WalletNetwork[]; sendIn?: string; children?: ReactNode }) {
  return (
    <div className="iv-nets">
      {networks ? networks.map(network => <NetworkCard key={network.chainId} network={network} sendIn={sendIn} />)
        : NETWORKS.map(({ key, short: name }, i) => <div key={key} className="iv-net iv-net--wait"><header><b>{name}</b></header>{i ? null : children}</div>)}
    </div>
  );
}

function Shares({ holdings }: { holdings: readonly Holding[] }) {
  return (
    <ul className="iv-own">
      {holdings.flatMap(holding => holding.chains.map(chain => {
        const shares = atomic(chain.shares) ? formatShares(chain.shares, unitsOn(chain, holding)) : null;
        return (
          <li key={`${holding.projectId}-${chain.chainId}`}>
            <Link href={`/invest/products/${holding.projectId}`}>
              <span className="iv-own__what"><strong>{holding.title}</strong> <span>{networkName(chain.network)}</span></span> <b className="num">{shares === null ? <span aria-label="Unavailable">—</span> : <>{shares} <small>{shares === "1" ? "share" : "shares"}</small></>}</b>
              <Pixel icon="arrow" />
            </Link>
          </li>
        );
      }))}
    </ul>
  );
}

export function InvestorWallet() {
  const { wallet, error, isLoading, first, mutate } = useWallet();
  const portfolio = useResource<MultichainPortfolioResponse>("multichain/portfolio", 30000);
  const holdings = portfolio.error ? undefined : portfolio.data?.items;
  const total = wallet ? usdtSix(wallet.usdtTotalAtomic, wallet.usdtTotalDecimals) : null;
  // With a network missing, a total of nothing only says that the others are empty.
  const known = total !== null && (wallet?.complete || total > 0n);
  const retry = () => { void mutate(); void portfolio.mutate(); };
  return (
    <main className="iv-page">
      <PageHead title="Wallet" subtitle="Your reID wallet on BNB Smart Chain, Ethereum and TRON" />
      <div className="iv-content">
        <section className="iv-funds">
          <h2 className="iv-eyebrow">USDT across all networks</h2>
          <Figure value={known ? usdtFigure(total) : null} unit="USDT" />
          {wallet ? <p className="fine">{wallet.complete ? "Balances read from reID just now." : <strong>Some networks could not be read, so this total may be incomplete.</strong>} Fee coins (TRX / BNB / ETH) are shown on each network and are not converted.</p>
            : isLoading ? reading : <DataState error={error} onRetry={retry} />}
        </section>
        <QuickActions claimable={holdings ? claimableOf(holdings).total : 0n} />
        {wallet || first ? <Panel title="Balances by network" subtitle="Held in your reID wallet"><NetworkCards networks={wallet?.networks} /></Panel> : null}
        <Panel title="Your shares" subtitle="Shares you hold in each project, by network">
          {portfolio.isLoading ? <Loading>Loading your shares…</Loading>
            // One failure is told once: with the balances gone as well, the message above has the Retry for both.
            : portfolio.error && error ? <p className="iv-empty">This information is unavailable right now.</p>
            : <DataState error={portfolio.error} onRetry={retry} />}
          {holdings && !holdings.length ? <div className="iv-card iv-nothing"><strong>You don’t hold any shares yet.</strong><GoLink className="btn--ink" href="/invest/explore">Explore projects</GoLink></div> : null}
          {holdings?.length ? <Shares holdings={holdings} /> : null}
        </Panel>
      </div>
    </main>
  );
}

/** How far the coin has left the wallet, in blocks. */
const LEAVING: Cell = [0, 2, 0];

export function InvestorWithdraw() {
  const { approvalOrigin } = usePlatform();
  const { wallet, error, isLoading, first, mutate } = useWallet();
  const { cells, accent, yaw, pitch } = ART.fund;
  return (
    <main className="iv-page">
      <PageHead title="Withdraw" subtitle="Send funds from your reID wallet" />
      <div className="iv-content">
        <section className="iv-way">
          <div className="iv-cover">
            <h2>Send from the reID app</h2>
            <Blocks id="withdraw" cells={cells} yaw={yaw} pitch={pitch} slide={{ n: accent, by: LEAVING }} tone={i => (i < accent ? "ink" : "white")} />
          </div>
          <div className="iv-way__text">
            <ol>
              <li>Open reID and pick the network.</li>
              <li>Enter the address and amount. Keep a little fee coin (TRX / BNB / ETH) for the network fee.</li>
              <li>Approve in reID, then check the transfer with Explorer below.</li>
            </ol>
            <a className="btn btn--blue" href={approvalOrigin} target="_blank" rel="noopener noreferrer">Open reID<Go /></a>
            <p className="fine">Want to sell shares instead? <Link className="iv-text-link" href="/invest/marketplace">Resale marketplace</Link> (coming soon)</p>
          </div>
        </section>
        <Panel title="Balances you can send from reID">
          {wallet || first ? <NetworkCards networks={wallet?.networks} sendIn={approvalOrigin}>{reading}</NetworkCards>
            : isLoading ? reading : <DataState error={error} onRetry={() => void mutate()} />}
        </Panel>
      </div>
    </main>
  );
}

export function InvestorMarketplace() {
  return (
    <main className="iv-page">
      <PageHead title="Resale marketplace" subtitle="Buy and sell shares with other investors" />
      <div className="iv-content">
        <section className="iv-way">
          <div className="iv-cover iv-cover--shop"><Blocks shape="shop" yaw={33} pitch={25} tone={i => (i < 20 ? "ink" : "white")} /></div>
          <div className="iv-way__text">
            <Tag tone="neutral">Coming soon</Tag>
            <p className="iv-way__lead">Reselling shares on BNB Smart Chain, Ethereum and TRON is coming soon. Until then, your shares stay in your reID wallet and still earn from new deposits.</p>
            <ul className="iv-tiles">
              <Tile href="/invest/earnings" icon="revenue">My earnings</Tile>
              <Tile href="/invest/explore" icon="explore" tone="ink">Explore projects</Tile>
            </ul>
          </div>
        </section>
      </div>
    </main>
  );
}
