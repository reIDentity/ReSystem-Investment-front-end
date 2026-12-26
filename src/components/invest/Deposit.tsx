"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Fragment, useEffect, useId, useRef, useState } from "react";
import type { MultichainWalletResponse } from "@/lib/platform/api.generated";
import { ART, type Cell } from "@/lib/blocks";
import { digitsOf } from "@/lib/platform/money";
import { Blocks } from "../blocks/Blocks";
import { Segmented } from "../blocks/Segmented";
import { CopyButton, DataState, GoLink, Loading, PageHead, Panel, Tag } from "./InvestorUI";
import { FEE_COIN_GUIDE, NETWORKS, amount, atomic, networkName, type WalletNetwork } from "./networks";
import { usePlatform, useResource } from "./PlatformProvider";

const ORDER = ["tron-nile", "bsc-testnet", "sepolia"].map(key => NETWORKS.find(n => n.key === key)!);

/** The address as a code. It is made in the browser, so an address is never sent to an image service. */
function AddressQr({ address, label }: { address: string; label: string }) {
  const [code, setCode] = useState<{ address: string; image: string | null } | null>(null);
  useEffect(() => {
    let current = true;
    void import("qrcode").then(({ toDataURL }) => toDataURL(address, { scale: 10, margin: 2, errorCorrectionLevel: "M" }))
      .then(image => { if (current) setCode({ address, image }); }, () => { if (current) setCode({ address, image: null }); });
    return () => { current = false; };
  }, [address]);
  // Until the new code is ready there is none: the code of another address must never be scanned by mistake.
  const image = code?.address === address ? code.image : undefined;
  return (
    <div className="iv-dep__code">
      {image
        // eslint-disable-next-line @next/next/no-img-element -- made in the browser, never remote media
        ? <img key={address} src={image} width={330} height={330} alt={label} />
        : <p role="status">{image === null ? "The QR code could not be made. Copy the address instead." : "Preparing QR code…"}</p>}
    </div>
  );
}

/** The whole address, set in groups of four so it can be compared. The text itself has no spaces, and copying by hand takes all of it. */
function Address({ value }: { value: string }) {
  return (
    <code data-deposit-wallet className="iv-dep__address" onCopy={event => { event.preventDefault(); event.clipboardData.setData("text/plain", value); }}>
      {value.match(/.{1,4}/g)?.map((part, i) => <Fragment key={i}>{i ? <wbr /> : null}<span>{part}</span></Fragment>)}
    </code>
  );
}

/** What arrived since the page opened, counted from the first reading of each balance. */
function useArrivals(networks: readonly WalletNetwork[] = []) {
  const [counts, setCounts] = useState<Record<string, { from: string; last: string }>>({});
  const balances = networks.flatMap(n => [{ ...n.usdt, symbol: "USDT" }, n.native].flatMap(b => (
    atomic(b.balanceAtomic) ? [{ key: `${b.symbol} on ${networkName(n.network)}`, symbol: b.symbol, now: b.balanceAtomic, decimals: b.decimals }] : []
  )));
  const moved = balances.filter(b => counts[b.key]?.last !== b.now);
  if (moved.length) setCounts({ ...counts, ...Object.fromEntries(moved.map(({ key, now }) => {
    const before = counts[key];
    // A balance that fell was spent. The count starts again there: what is left of a deposit is not a smaller deposit.
    return [key, { from: before && BigInt(now) >= BigInt(before.last) ? before.from : now, last: now }];
  })) });
  return balances.flatMap(({ key, symbol, now, decimals }) => {
    const arrived = BigInt(now) - BigInt(counts[key]?.from ?? now);
    return arrived > 0 ? [`+${digitsOf(symbol, String(arrived), decimals)} ${key}`] : [];
  });
}

/** From where the coin falls into the box, in blocks. */
const ABOVE: Cell = [0, 3, 0];

function Received({ arrivals }: { arrivals: readonly string[] }) {
  const { cells, accent, yaw, pitch } = ART.fund;
  return (
    <div className="iv-dep__got">
      <Blocks id="received" cells={cells} yaw={yaw} pitch={pitch} slide={{ n: accent, by: ABOVE }} out={false} tone={i => (i < accent ? "green" : "white")} />
      <p>Received <strong>{arrivals.join(" and ")}.</strong> Next: choose a project</p>
      <GoLink href="/invest/explore">Buy shares</GoLink>
    </div>
  );
}

/** What the wallet holds on every network. */
function Money({ networks }: { networks: readonly WalletNetwork[] }) {
  return (
    <ul className="iv-dep__money">
      {networks.map(n => (
        <li key={n.chainId}>
          <strong>{networkName(n.network, n.name)}</strong>{" "}
          <small>{n.status === "ok" ? "Up to date" : "Unavailable right now"}</small>{" "}
          <b className="num">{amount(n.usdt.balanceAtomic, n.usdt.decimals, "USDT")}</b>{" "}
          <span className="num">{amount(n.native.balanceAtomic, n.native.decimals, n.native.symbol)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Money sent to the wrong place cannot be fetched back, so every choice is repeated in full next to the address it leads to. */
export function InvestorDeposit() {
  const name = useId(), question = useId();
  const { live } = usePlatform();
  const wallet = useResource<MultichainWalletResponse>("multichain/wallet", 30000);
  const params = useSearchParams();
  const query = params.toString();
  const asked = NETWORKS.find(n => n.key === params.get("network"))?.key ?? "tron-nile";
  const [choice, setChoice] = useState<{ query: string; network: string; fee: boolean } | null>(null);
  // This page stays alive in the background. A link that names a network must win over what was chosen here before.
  if (choice && choice.query !== query) setChoice(null);
  const { network: selected, fee } = choice ?? { network: asked, fee: params.get("asset") === "fee" };
  const step3 = useRef<HTMLHeadingElement>(null);

  // A failed refresh makes the balances unknown, but not the address: that never changes, and somebody may be scanning it.
  const network = wallet.data?.networks.find(n => n.network === selected);
  const w = wallet.error ? undefined : wallet.data;
  const held = w?.networks.find(n => n.network === selected);
  const noFeeCoin = atomic(held?.native.balanceAtomic) && !BigInt(held.native.balanceAtomic);
  const arrivals = useArrivals(wallet.data?.networks);

  const meta = NETWORKS.find(n => n.key === selected)!;
  const [place, testnet] = meta.deposit.split(/ (?=\(?testnet)/);
  const coin = network?.native.symbol ?? meta.coin;
  const what = fee ? coin : meta.usdt;
  const guide = FEE_COIN_GUIDE[selected];
  const address = network?.address;
  const retry = () => void wallet.mutate();

  function choose(next: { network?: string; fee?: boolean }) {
    const now = { network: selected, fee, ...next };
    setChoice({ query, ...now });
    // The address bar follows. Phones often reload a page after another app was in front, and the choice has to survive that.
    window.history.replaceState(null, "", `?network=${now.network}${now.fee ? "&asset=fee" : ""}`);
  }
  function addFeeCoin() {
    choose({ fee: true });
    // The button goes away with this choice. The step it changed takes over the focus and comes into view.
    step3.current?.focus({ preventScroll: true });
    step3.current?.scrollIntoView?.({ block: "nearest" });
  }

  return (
    <main className="iv-page">
      <div className="iv-dep">
        <div className="iv-dep__ask">
          <PageHead title="Deposit" subtitle="Deposit USDT to your reID wallet to buy shares" />
          <section>
            <h2 data-step="1">What are you adding?</h2>
            <Segmented label="What are you adding?" value={fee ? "FEE" : "USDT"} onChange={kind => choose({ fee: kind === "FEE" })} options={[["USDT", "USDT"], ["FEE", `Fee coin (${coin})`]] as const} />
            <p>{fee ? "A small amount pays the network fee for each purchase." : "Digital dollars. You buy shares with these."}</p>
          </section>
          <section>
            <h2 data-step="2" id={question}>Which test network are you sending on?</h2>
            <fieldset className="networks iv-dep__networks" aria-labelledby={question}>
              {ORDER.map(n => {
                const there = w?.networks.find(item => item.network === n.key)?.[fee ? "native" : "usdt"];
                const send = fee ? n.coin : "USDT";
                return (
                  <label key={n.key}>
                    <input type="radio" name={name} value={n.key} checked={n.key === selected} onChange={() => choose({ network: n.key })} />
                    <strong>{n.deposit}</strong>{" "}
                    <span>
                      <small>{fee ? n.coin : n.usdt}</small>{" "}
                      {atomic(there?.balanceAtomic) ? <small className="iv-dep__there">You have <b className="num">{amount(there.balanceAtomic, there.decimals, send)}</b></small> : null}
                    </span>{" "}
                    <small className="iv-dep__rule">Test network: send test {send} only</small>
                  </label>
                );
              })}
              <label>
                <input type="radio" name={name} value="infra" disabled />
                <strong>INFRA</strong>{" "}
                <span><small>reAED and USDT</small></span>{" "}
                <Tag tone="neutral">Coming soon</Tag>
              </label>
            </fieldset>
          </section>
        </div>

        <section className="iv-dep__send">
          <h2 data-step="3" ref={step3} tabIndex={-1} aria-live="polite" aria-atomic="true">
            <span><span>Send {what}</span> <span>to your address on</span></span>{" "}
            <strong key={selected}>{place} <span>{testnet}</span></strong>
          </h2>
          {fee && guide ? <p className="iv-dep__guide">Send about {guide.amount} {coin}. That usually covers about {guide.purchases} purchases; fees vary.</p> : null}
          {address ? (
            <div className="iv-dep__to">
              <AddressQr address={address} label={`QR code for your ${meta.short} address`} />
              <div>
                <Address value={address} />
                <CopyButton value={address} className="btn btn--blue btn--wide" />
                <p className="note">Send on {meta.deposit} only. Money sent on another network can be lost. Real funds sent from an exchange will not arrive here.</p>
              </div>
            </div>
          ) : wallet.isLoading ? <Loading>Loading your address…</Loading> : (
            <div className="iv-dep__none">
              <p>Your address for this network isn’t available right now.</p>
              {wallet.error ? <DataState error={wallet.error} onRetry={retry} /> : live ? <button type="button" className="btn btn--ink" onClick={retry}>Retry</button> : null}
            </div>
          )}
          {address ? (
            <div className="iv-dep__live">
              <div role="status">
                {arrivals.length ? <Received arrivals={arrivals} />
                  : held?.status === "ok" ? <p className="waiting">We’ll show it here when it arrives.</p>
                  : held ? <p>reID could not read this network right now.</p> : null}
              </div>
              {wallet.error ? <DataState error={wallet.error} onRetry={retry} /> : null}
              {held ? <p className="fine">{held.status === "ok" ? `You have ${amount(held.usdt.balanceAtomic, held.usdt.decimals, "USDT")} and ${amount(held.native.balanceAtomic, held.native.decimals, held.native.symbol)} on ${meta.short}. ` : null}This updates every 30 seconds.</p> : null}
              {!fee && noFeeCoin ? <p>You’ll also need a little {coin} for the network fee{guide ? ` (send about ${guide.amount} ${coin})` : ""}. <button type="button" className="iv-text-link" onClick={addFeeCoin}>Add {coin}</button></p> : null}
            </div>
          ) : null}
        </section>
      </div>

      <div className="iv-content">
        <Panel title="Your money" action={<Link className="chip" href="/invest/wallet">Open wallet</Link>}>
          {w ? <Money networks={w.networks} /> : wallet.isLoading ? <Loading>Loading your balances…</Loading> : <p className="iv-empty">This information is unavailable right now.</p>}
        </Panel>
      </div>
    </main>
  );
}
