"use client";
import Link from "next/link";
import { useId, useState, useSyncExternalStore, type ReactNode } from "react";
import type { ChainsResponse, MultichainQuoteResponse, MultichainWalletResponse, ProjectSupplyResponse } from "@/lib/platform/api.generated";
import { percent, plural } from "@/lib/format";
import { digitsOf, units, validWhole } from "@/lib/platform/money";
import { BUY_BLOCK_LABELS, buyBlock, currentPhase, EARLY_ACCESS_NOTICE, earlyAccessAnswer, isOpen, priceHold } from "@/lib/platform/multichain-view";
import { COMING_SOON_NOTICE, HNI_NOTICE, isComingSoon, KYC_NOTICE, lowestQuantity, meetsMinimum, minimumBlocks, purchaseNotice } from "@/lib/platform/portal";
import type { Project } from "@/lib/platform/types";
import { parseReferralCode, readReferralCookie } from "@/lib/referral-link";
import { Holding, holdingCaption } from "../blocks/Holding";
import { Go, Pixel } from "../blocks/Pixel";
import { Segmented } from "../blocks/Segmented";
import { DataState, Figure, GoLink } from "./InvestorUI";
import { atomic, networkName, usdtSix } from "./networks";
import { usePlatform, useResource } from "./PlatformProvider";
import type { Reviews } from "./Review";

type Asset = "USDT" | "NATIVE";
/** One way to pay: USDT or the network's own coin, on one network. `enough` is null while it cannot be told. */
type Pay = { key: string; chainId: number; asset: Asset; network: string; where: string; coin: string; balance: string; enough: boolean | null; noFee: boolean; coinAtomic: bigint | null; coinDecimals: number | null };
const PRESETS = ["1", "10", "50"];
const noSubscribe = () => () => undefined;
const storedReferral = () => readReferralCookie(document.cookie);
const shares = (n: bigint) => `${units(n.toString(), 0)} ${n === 1n ? "share" : "shares"}`;
/** At most 6 decimals, unless that would show a real amount as nothing. */
const shortened = (symbol: string, value: string, decimals: number) => { const text = digitsOf(symbol, value, decimals, 6); return text === "0" ? units(value, decimals) : text; };

type Props = {
  project: Project;
  /** Undefined while the sale or its networks could not be read: nothing can be bought then. */
  supply?: ProjectSupplyResponse;
  chains?: ChainsResponse["chains"];
  now: number;
  /** The amount and network picked on the public site. Both are checked here like a typed value. */
  shares?: string;
  network?: string;
  review: Reviews;
  /** Reads the sale and the holdings again once a review is closed. */
  refresh: () => void;
};

/** Choosing how many shares, what to pay with, and going to the review. Nothing is sent from here. */
export function Checkout({ project: p, supply: s, chains, now, shares: askedShares, network: askedNetwork, review, refresh }: Props) {
  const help = useId(), problem = useId(), lack = useId(), fee = useId(), radio = useId();
  const { user, session, portal, approvalOrigin } = usePlatform();
  const wallet = useResource<MultichainWalletResponse>("multichain/wallet", 30000);
  const w = wallet.error ? undefined : wallet.data;
  const [payKey, setPayKey] = useState<string | null>(askedNetwork ? `${askedNetwork}:USDT` : null);
  const [typedQuantity, setQuantity] = useState<string | null>(askedShares ?? null);
  // The referral link code (cookie) is read after hydration; typing replaces it for this order.
  // With the Investment Portal flag off the checkout ignores it entirely.
  const storedCode = useSyncExternalStore(noSubscribe, storedReferral, () => null);
  const cookieCode = portal ? storedCode : null;
  const [typedCode, setTypedCode] = useState<string | null>(null);

  const current = s ? currentPhase(s, now) : undefined;
  const price = atomic(current?.priceUsdtMicros) ? BigInt(current.priceUsdtMicros) : null;
  const remaining = atomic(current?.available) ? BigInt(current.available) : null;
  const minBlocks = minimumBlocks(p);
  const lowest = lowestQuantity(minBlocks, remaining);
  const quantity = typedQuantity ?? lowest.toString();
  const valid = validWhole(quantity);
  const costMicros = price !== null && valid ? price * BigInt(quantity) : null;

  const deployments = s?.chains.filter(d => d.status === "DEPLOYED") ?? [];
  const live = (chains ?? []).filter(c => deployments.some(d => d.chainId === c.chainId));
  const options: Pay[] = live.filter(c => deployments.find(d => d.chainId === c.chainId)?.saleOpen).flatMap(c => {
    const n = w?.networks.find(item => item.chainId === c.chainId && item.status === "ok");
    const usdt = n ? usdtSix(n.usdt.balanceAtomic, n.usdt.decimals) : null;
    const coin = atomic(n?.native.balanceAtomic) ? BigInt(n.native.balanceAtomic) : null;
    const common = { chainId: c.chainId, network: c.network, where: networkName(c.network, c.name), coin: c.nativeSymbol, coinAtomic: coin, coinDecimals: n?.native.decimals ?? null };
    return [
      { ...common, key: `${c.chainId}:USDT`, asset: "USDT", balance: usdt === null ? "Balance unavailable" : `You have ${digitsOf("USDT", usdt.toString(), 6, 2)} USDT`, enough: costMicros === null || usdt === null ? null : usdt >= costMicros, noFee: coin === 0n },
      // A coin payment is checked against the live quote below; until then only an empty balance is known to be short.
      { ...common, key: `${c.chainId}:NATIVE`, asset: "NATIVE", balance: n && coin !== null ? `You have ${units(coin.toString(), n.native.decimals, 4)} ${c.nativeSymbol}` : "Balance unavailable", enough: coin === 0n ? false : null, noFee: false },
    ] satisfies Pay[];
  });
  const pay = options.find(o => o.key === payKey) ?? options.find(o => o.asset === "USDT" && o.enough) ?? options.find(o => o.asset === "USDT") ?? options[0];
  const asset: Asset = pay?.asset ?? "USDT";
  const chain = live.find(c => c.chainId === pay?.chainId) ?? live[0];
  const deployment = deployments.find(d => d.chainId === chain?.chainId);
  const anyOpen = deployments.some(d => d.saleOpen);

  // Coming soon (with or without the Investment Portal flag): no quantity, payment or buy controls.
  const comingSoon = isComingSoon(p);
  const saleLimit = !s || !chains ? null : comingSoon || !current || !isOpen(current, now) || !deployment?.saleOpen ? 0n : BigInt(current.available);
  const minimumOk = valid && meetsMinimum(BigInt(quantity), minBlocks, remaining);
  const allowed = minimumOk && saleLimit !== null && BigInt(quantity) <= saleLimit;

  const editingCode = portal && typedCode !== null;
  const referralCode = parseReferralCode(editingCode ? typedCode : cookieCode);
  const codeInvalid = editingCode && typedCode !== "" && !referralCode;

  const quote = useResource<MultichainQuoteResponse>(chain && allowed ? `projects/${p.id}/multichain-quote?chainId=${chain.chainId}&asset=${asset}&quantity=${quantity}` : null, 15000);
  const q = !quote.error && quote.data?.quantity === quantity && quote.data.asset === asset && quote.data.chainId === chain?.chainId ? quote.data : undefined;
  // The quote carries the backend's early-access answer for the active phase.
  const earlyAccess = earlyAccessAnswer(current, q);
  const sessionUser = session?.user as ({ kycRequired?: unknown; isHni?: unknown } & NonNullable<NonNullable<typeof session>["user"]>) | null | undefined;
  const notice = purchaseNotice({ listingStatus: p.listingStatus, kycStatus: sessionUser?.kycStatus ?? user.kycStatus, requiresHni: current?.requiresHni, kycRequired: sessionUser?.kycRequired, isHni: sessionUser?.isHni }, portal);
  const block = buyBlock(notice, earlyAccess);
  // Paying with the network coin: the balance must cover the quoted cost (the network fee comes on top).
  const coinShort = Boolean(q && pay?.asset === "NATIVE" && pay.coinAtomic !== null && q.decimals === pay.coinDecimals && atomic(q.costAtomic) && pay.coinAtomic < BigInt(q.costAtomic));
  const enoughOf = (o: Pay) => (o.key === pay?.key && coinShort ? false : o.enough);

  const symbol = asset === "USDT" ? "USDT" : pay?.coin ?? "";
  const waitingForPrice = allowed && !q && !quote.error;
  // USDT costs the listed price, shown while the quote confirms it; a network coin is priced by the quote alone.
  const cost = q ? shortened(symbol, q.costAtomic, q.decimals) : waitingForPrice && asset === "USDT" && costMicros !== null ? digitsOf("USDT", costMicros.toString(), 6) : null;
  const hold = q ? priceHold(q.validForSeconds) : null;
  // The price the total was made of. The listed one can be a few seconds older.
  const sharePrice = atomic(q?.priceUsdtMicros) ? q.priceUsdtMicros : price?.toString() ?? null;
  const sharesText = valid ? shares(BigInt(quantity)) : "";
  // Buy never stays grey without a word: a balance that is too small says so, as soon as there is a total to compare with.
  const short = Boolean(pay && cost !== null && enoughOf(pay) === false);
  const noFee = pay?.asset === "USDT" && pay.noFee;
  const canBuy = Boolean(chain && allowed && q && pay && !short && !noFee && !codeInvalid && !comingSoon && !block && !review.sending);

  function adjust(change: bigint) {
    const moved = (valid ? BigInt(quantity) : 0n) + change;
    // From below the minimum, one step up reaches the minimum.
    const next = change > 0n && moved < lowest ? lowest : moved;
    if (next >= lowest && (change < 0n || (saleLimit !== null && next <= saleLimit))) setQuantity(next.toString());
  }
  function buy() {
    if (!chain || !q || !pay) return;
    review.open({
      command: { type: "BUY", projectId: p.id, chainId: chain.chainId, asset, quantity, amountAtomic: q.costAtomic, ...(referralCode ? { referralCode } : {}) },
      network: pay.where,
      // The order carries the total the investor saw when choosing Buy. A fee-coin quote refreshes every 15 s, and the review keeps this one.
      unit: { symbol: q.symbol, decimals: q.decimals },
      payWith: `${asset === "USDT" ? "USDT" : pay.coin} on ${pay.where}`,
      after: () => { refresh(); void quote.mutate(); void wallet.mutate(); },
    });
  }

  const error = !valid ? "Enter a whole share quantity greater than zero."
    : !minimumOk ? (remaining && remaining < BigInt(minBlocks) ? `Only ${shares(remaining)} ${remaining === 1n ? "remains" : "remain"} in this phase, so this purchase must be exactly ${units(remaining.toString(), 0)}.` : `The minimum purchase for this project is ${plural(minBlocks, "share")}.`)
    : saleLimit !== null && saleLimit > 0n && !allowed ? `Choose up to ${shares(saleLimit)}.`
    : null;

  const waiting = review.waiting;
  const resume = waiting ? <p className="note">{waiting.what} waiting for approval – <button type="button" className="iv-text-link" onClick={waiting.resume}>Continue</button></p> : null;
  // What stands in the way of buying, or what happens next.
  const stop: ReactNode = notice === "coming_soon" ? COMING_SOON_NOTICE
    : saleLimit === null ? "The sale could not be checked right now, so nothing can be bought."
    : saleLimit === 0n ? (current && !anyOpen ? "Sales haven't opened yet." : "There are no shares on sale now.")
    : block === "kyc" ? <>{KYC_NOTICE} <a className="iv-text-link" href={approvalOrigin} target="_blank" rel="noopener noreferrer">Verify in reID</a></>
    : block === "hni" ? <>{HNI_NOTICE} <Link className="iv-text-link" href="/invest/support">Contact support</Link> to join the waitlist.</>
    : block === "early_access" ? <>{EARLY_ACCESS_NOTICE} <Link className="iv-text-link" href="/invest/support">Ask support about early access</Link></>
    : review.sending ? "Your last order is still on its way to reID. You can buy again once it is there."
    : null;

  if (comingSoon) return (
    <div className="iv-buy__soon">
      <p className="lead">{stop}</p>
      <GoLink className="btn--ink" href="/invest/explore">Explore live projects</GoLink>
      {resume}
    </div>
  );

  const total = Number(p.maxFractions);
  const chosen = allowed ? Number(quantity) : 0;
  const drawing = <Holding className="iv-order__art" total={total} reserved={s ? Number(s.reservedBlocks) : null} shares={chosen} label={chosen ? `${sharesText}, ${percent((chosen / total) * 100)} of ${p.title}` : undefined} />;

  const coins = options.filter(o => o.asset === "NATIVE").map(o => o.coin);
  return (
    <div className="iv-buy__grid">
      <div className="iv-order">
        <div className="iv-order__total" aria-live="polite" aria-busy={waitingForPrice}>
          <Figure value={cost} unit={symbol} />
          <p className="fine">{q ? [asset === "NATIVE" ? `${digitsOf("USDT", q.usdMicros, 6)} USDT at today's rate` : null, hold ? `Price held for ${hold} once sent to reID` : null].filter(Boolean).join(" · ") || "Confirmed price" : waitingForPrice ? "Checking the price…" : quote.error ? "The price could not be confirmed" : saleLimit === null ? "The price could not be read" : saleLimit === 0n ? "Not on sale right now" : "Choose how many shares"}</p>
        </div>
        {drawing}
        <p className="fine iv-order__scale">{holdingCaption(p.title, total, chosen)}</p>
        <div className="stepper" role="group" aria-label="Number of shares">
          <button type="button" className="cell" aria-label="Decrease share quantity" disabled={!valid || BigInt(quantity) <= lowest} onClick={() => adjust(-1n)}><Pixel icon="minus" /></button>
          <input type="text" inputMode="numeric" autoComplete="off" aria-label="Share quantity" aria-invalid={error ? true : undefined} aria-describedby={error ? problem : undefined} value={quantity} style={{ width: `${Math.max(2, quantity.length) + 0.8}ch` }} onChange={event => setQuantity(event.target.value.replace(/\D/g, "").slice(0, p.maxFractions.length))} />
          <button type="button" className="cell" aria-label="Increase share quantity" disabled={!valid || saleLimit === null || BigInt(quantity) >= saleLimit} onClick={() => adjust(1n)}><Pixel icon="plus" /></button>
        </div>
        <div className="chips" role="group" aria-label="Quick amounts">
          {PRESETS.map(value => <button type="button" key={value} className="chip" aria-pressed={quantity === value} disabled={saleLimit === null || BigInt(value) > saleLimit || !meetsMinimum(BigInt(value), minBlocks, remaining)} onClick={() => setQuantity(value)}>{value}</button>)}
        </div>
        {error ? <p className="note iv-order__error" id={problem} role="alert">{error}</p> : null}
      </div>

      <div className="iv-pay">
        <h3>Pay with</h3>
        {pay && coins.length ? <Segmented label="Pay with" value={asset} onChange={next => setPayKey(`${pay.chainId}:${next}`)} options={[["USDT", "USDT"], ["NATIVE", coins.join(" / ")]] as const} /> : null}
        {options.length ? (
          <fieldset className="networks iv-pay__networks">
            <legend className="sr-only">Network to pay on</legend>
            {options.filter(o => o.asset === asset).map(o => (
              <div key={o.key}>
                <label>
                  <input type="radio" name={radio} checked={pay?.key === o.key} onChange={() => setPayKey(o.key)} />
                  <span>{o.where}<small>{o.balance}</small></span>
                </label>
                {enoughOf(o) === false ? <Link className="chip" href={`/invest/deposit?network=${o.network}${o.asset === "NATIVE" ? "&asset=fee" : ""}`} aria-label={`Deposit ${o.asset === "USDT" ? "USDT" : o.coin} on ${o.where}`}>Deposit</Link> : null}
              </div>
            ))}
          </fieldset>
        ) : <p className="iv-empty">{!s || !chains ? "The networks could not be read right now." : "No network is selling this project right now."}</p>}
        {short && pay ? <p className="note" id={lack}>Your {asset === "USDT" ? `USDT on ${pay.where}` : `${pay.coin} balance`} does not cover this total. <Link className="iv-text-link" href={`/invest/deposit?network=${pay.network}${asset === "USDT" ? "" : "&asset=fee"}`}>{asset === "USDT" ? "Deposit USDT" : `Add ${pay.coin}`}</Link></p> : null}
        {noFee ? <p className="note" id={fee}>You also need a little {pay.coin} for the network fee. <Link className="iv-text-link" href={`/invest/deposit?network=${pay.network}&asset=fee`}>Add {pay.coin}</Link></p> : null}

        <dl className="facts">
          <div><dt>Price per share</dt><dd>{sharePrice === null ? "—" : `${digitsOf("USDT", sharePrice, 6)} USDT`}</dd></div>
          {remaining !== null && saleLimit ? <div><dt>Available at this price</dt><dd>{shares(remaining)}</dd></div> : null}
          {minBlocks > 1 ? <div><dt>Minimum order</dt><dd>{plural(minBlocks, "share")}</dd></div> : null}
          {current?.whitelist ? <div><dt>Early access</dt><dd>{earlyAccess === undefined ? "Checked with the price" : earlyAccess ? "You are approved" : "Not approved yet"}</dd></div> : null}
          <div><dt>Network fee</dt><dd>Paid in addition, from your {chain?.nativeSymbol ?? "fee coin"} balance</dd></div>
          {cookieCode && !editingCode ? <div><dt>Referral code</dt><dd>{cookieCode} <button type="button" className="iv-text-link" onClick={() => setTypedCode(cookieCode)}>Change</button></dd></div> : null}
        </dl>
        {editingCode ? <label className="iv-field">Referral code<input className="iv-input" autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={16} value={typedCode} onChange={event => setTypedCode(event.target.value.replace(/[^a-zA-Z0-9]/g, "").toUpperCase().slice(0, 16))} /></label> : null}
        {portal && !cookieCode && !editingCode && saleLimit !== null && saleLimit > 0n ? <button type="button" className="iv-text-link iv-pay__code" onClick={() => setTypedCode("")}>Add a referral code</button> : null}
        {codeInvalid ? <p className="note" role="alert">Enter a referral code of 6 to 16 letters or numbers, or leave it empty.</p> : null}
        <DataState error={quote.error} onRetry={() => void quote.mutate()} />

        <div className="iv-pay__go">
          {resume}
          {stop ? <p className="note" id={help}>{stop}</p> : null}
          <button type="button" className="btn btn--blue btn--wide" disabled={!canBuy} aria-describedby={[short && lack, noFee && fee, help].filter(Boolean).join(" ")} onClick={buy}>{block && saleLimit !== 0n ? BUY_BLOCK_LABELS[block] : q && valid ? <span>Buy {sharesText} · <span className="iv-keep">{cost} {symbol}</span></span> : "Buy shares"}<Go /></button>
          {stop ? null : <p className="fine" id={help}>{asset === "USDT" ? "You'll approve in reID. Paying with USDT needs two approvals: a USDT spending approval, then the purchase." : "You'll approve the purchase in reID."}</p>}
          <p className="fine">Returns depend on future revenue. Review the exact transaction before signing.</p>
        </div>
      </div>
    </div>
  );
}
