"use client";
import { useEffect, useRef, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { Holding, fitsInBlock, sharesPerBlock } from "@/components/blocks/Holding";
import { Go } from "@/components/blocks/Pixel";
import { Segmented } from "@/components/blocks/Segmented";
import { Stepper } from "@/components/blocks/Stepper";
import { Known, saleWords } from "@/components/project/ProjectDetail";
import { count, percent, plural, usd, usdt } from "@/lib/format";
import { shareRange, useSite } from "../SiteProvider";

const TICK = 10;
/** A longer ruler counts in bigger steps, so it never becomes wider than browsers can scroll. */
const TICKS = 5000;

/** A ruler you scrub with the thumb. Native scrolling gives it real momentum on phones. */
export function Ruler({ value, min, max, onChange, label, text }: { value: number; min: number; max: number; onChange: (value: number) => void; label: string; text: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const hold = useRef<{ x: number; left: number } | null>(null);
  const auto = useRef<number | null>(null); // a value this component scrolled to by itself
  const scrubbed = useRef(-1e4); // when the visitor last moved the ruler
  const step = Math.max(1, Math.ceil((max - min) / TICKS));
  const ticks = Math.ceil((max - min) / step);

  // Follow changes made elsewhere: the stepper, the presets or another product.
  // While the ruler is moving it is the source, and writing to it would stop its momentum.
  useEffect(() => {
    const el = ref.current;
    if (!el || performance.now() - scrubbed.current < 200) return;
    const at = Math.round((value - min) / step);
    if (Math.round(el.scrollLeft / TICK) === at) return;
    auto.current = at;
    el.scrollLeft = at * TICK;
  }, [value, min, max, step]);

  const scroll = () => {
    const at = Math.min(ticks, Math.max(0, Math.round((ref.current?.scrollLeft ?? 0) / TICK)));
    if (at === auto.current) return;
    auto.current = null;
    scrubbed.current = performance.now();
    const next = Math.min(max, min + at * step);
    if (next !== value) onChange(next);
  };
  const key = (e: KeyboardEvent) => {
    const by = ({ ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10 } as Record<string, number>)[e.key];
    const to = e.key === "Home" ? min : e.key === "End" ? max : by ? value + by : null;
    if (to === null) return;
    e.preventDefault();
    onChange(to);
  };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse" || !ref.current) return;
    hold.current = { x: e.clientX, left: ref.current.scrollLeft };
    ref.current.setPointerCapture(e.pointerId);
  };
  const move = (e: PointerEvent) => { if (hold.current && ref.current) ref.current.scrollLeft = hold.current.left - (e.clientX - hold.current.x); };
  const up = () => { hold.current = null; };

  return (
    <div className="ruler">
      <div className="ruler__scroll" ref={ref} onScroll={scroll} onKeyDown={key} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        tabIndex={0} role="slider" aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={value} aria-valuetext={text}>
        <div className="ruler__ticks" style={{ "--len": `${ticks * TICK + 1}px` } as CSSProperties} />
      </div>
    </div>
  );
}

export function Calculator() {
  const { products, product: p, choose, shares, setShares, open, loading } = useSite();
  // The product in hand stays in the list without a price, so there is a way back to the others.
  const choices = products?.filter(item => item.price !== null || item.id === p?.id) ?? [];
  const head = (
    <div className="calc__head">
      <h2 className="title">How much of it is yours?</h2>
      {choices.length > 1 && p ? <Segmented label="Product" value={p.id} onChange={choose} options={choices.map(item => [item.id, item.name] as const)} /> : null}
    </div>
  );
  if (!p || p.price === null) return (
    <section id="calculate" className="calc"><div className="wrap">
      {head}
      <p className="lead calc__none" role="status">{p?.comingSoon ? `${p.name} has no price yet. It is coming soon.` : p?.stage ? `${p.stage}. ${p.name} has no price right now.` : loading ? "Reading the current prices." : products && !products.length ? "Prices appear here when the first product launches." : "The current prices could not be read. Try again in a moment."}</p>
    </div></section>
  );

  const { min, max } = shareRange(p);
  const perBlock = sharesPerBlock(p.total);
  const each = `${p.total % 100 ? "about " : ""}${plural(perBlock, "share")}`;
  const share = (shares / p.total) * 100;
  const presets = [1, 10, perBlock, Math.round(p.total / 20)].filter((n, i, all) => n >= min && n < max && all.indexOf(n) === i);
  const summary = `${plural(shares, "share")}, ${percent(share)} of ${p.name}`;
  const cost = usdt(shares * p.price);

  return (
    <section id="calculate" className="calc">
      <div className="wrap calc__grid">
        {head}
        <figure className="calc__art">
          <Holding total={p.total} reserved={p.reserved} shares={shares} label={summary} />
          <figcaption>{perBlock > 1 && fitsInBlock(p.total, shares)
            ? `A close look at one block: 1% of ${p.name}, or ${each}.`
            : `All 100 blocks of ${p.name}. Each one is ${each}.`}</figcaption>
        </figure>

        <div className="calc__panel">
          <p className="calc__total"><span className="num" style={{ "--n": cost.length } as CSSProperties}>{cost}</span> USDT</p>
          {max > min ? <Ruler value={shares} min={min} max={max} onChange={setShares} label={`Shares of ${p.name}`} text={summary} /> : null}
          <div className="calc__row">
            <Stepper value={shares} min={min} max={max} onChange={setShares} label={`Shares of ${p.name}`} />
            <div className="chips" role="group" aria-label="Quick amounts">
              {presets.map(n => <button type="button" key={n} className="chip" aria-pressed={shares === n} onClick={() => setShares(n)}>{count(n)}</button>)}
              <button type="button" className="chip" aria-pressed={shares === max} onClick={() => setShares(max)}>Max</button>
            </div>
          </div>
          <dl className="facts">
            <div><dt>Your part of {p.name}</dt><dd>{percent(share)}</dd></div>
            <div><dt>Price per share</dt><dd>{usdt(p.price)} USDT</dd></div>
            <div><dt>Indicative yield, not guaranteed</dt><dd>{p.yield ? `${p.yield} a year` : "Not set"}</dd></div>
            <div><dt>Funded in the last 30 days</dt><dd><Known value={p.revenue?.last30}>{usd(p.revenue?.last30 ?? 0)}</Known></dd></div>
          </dl>
          {p.open
            ? <button type="button" className="btn btn--blue calc__invest" onClick={() => open("invest")}>Invest {cost} USDT<Go /></button>
            : <p className="note calc__closed">{saleWords(p) ?? "Sale status unavailable"}. {p.name} can’t be bought right now.</p>}
          <p className="fine">Prices exclude network fees. New shares earn only from future deposits, and no returns are guaranteed.</p>
        </div>
      </div>
    </section>
  );
}
