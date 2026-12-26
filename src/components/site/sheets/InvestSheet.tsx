"use client";
import { useId, useState, type CSSProperties } from "react";
import { Holding } from "@/components/blocks/Holding";
import { Segmented } from "@/components/blocks/Segmented";
import { Sheet } from "@/components/blocks/Sheet";
import { Stepper } from "@/components/blocks/Stepper";
import { count, percent, plural, usdt } from "@/lib/format";
import { checkoutPath } from "@/lib/platform/site-product";
import { ReidSignIn } from "../ReidSignIn";
import { shareRange, useSite } from "../SiteProvider";

export function InvestSheet({ open: isOpen }: { open: boolean }) {
  const { products, product: p, choose, shares, setShares, close, signIn } = useSite();
  const [chosen, setChosen] = useState<number | null>(null);
  const group = useId();
  if (!p) return null;
  const buyable = products?.filter(item => item.open) ?? [];
  const network = p.networks.find(n => n.id === chosen && n.open) ?? p.networks.find(n => n.open) ?? null;
  const { min, max } = shareRange(p);
  const ready = p.open && p.price !== null;

  return (
    <Sheet open={isOpen} onClose={close} title="Choose your shares"
      footer={<>
        <ReidSignIn next={checkoutPath(p.id, { shares, network: network?.id })} disabled={!ready} {...signIn} />
        <p className="fine">Next you sign in and check the exact cost. No funds move until you approve.</p>
      </>}>
      {buyable.length > 1 ? <Segmented label="Product" value={p.id} onChange={choose} options={buyable.map(item => [item.id, item.name] as const)} /> : null}

      {ready ? <>
        <div className="order">
          <p className="order__total" style={{ "--n": usdt(shares * p.price!).length } as CSSProperties}><span className="num">{usdt(shares * p.price!)}</span> USDT</p>
          <Stepper value={shares} min={min} max={max} onChange={setShares} label={`Shares of ${p.name}`} />
          <Holding total={p.total} reserved={p.reserved} shares={shares} />
        </div>
        <dl className="facts">
          <div><dt>Price per share</dt><dd>{usdt(p.price!)} USDT</dd></div>
          <div><dt>Your part of {p.name}</dt><dd>{percent((shares / p.total) * 100)}</dd></div>
          <div><dt>Left in this phase</dt><dd>{plural(max, "share")}</dd></div>
          {min > 1 ? <div><dt>Minimum order</dt><dd>{plural(min, "share")}</dd></div> : null}
          <div><dt>Network fee</dt><dd>Extra, in the network’s coin</dd></div>
        </dl>
      </> : <p className="note" role="status">{p.name} can’t be bought right now. Its price or sale status has just changed.</p>}

      {p.networks.length ? (
        <fieldset className="networks">
          <legend>Network</legend>
          {p.networks.map(n => (
            <label key={n.id}>
              <input type="radio" name={group} checked={network?.id === n.id} disabled={!n.open} onChange={() => setChosen(n.id)} />
              <span>{n.name}{n.open ? "" : <small>Not open right now</small>}</span>
            </label>
          ))}
        </fieldset>
      ) : null}

      {p.approval ? <p className="note">This phase is for approved investors. You can check your access after you sign in.</p> : null}
      <p className="note">These are test networks. Check the network in your wallet before you send anything, and send test coins only.</p>
      <p className="fine">Investing carries risk, including loss of the amount invested. The resale marketplace is coming soon, and reselling needs a willing buyer.{p.reserved ? ` ${count(p.reserved)} of ${count(p.total)} shares are reserved and not for sale.` : ""}</p>
    </Sheet>
  );
}
