"use client";
import { useMemo, useState, type CSSProperties } from "react";
import { Blocks } from "@/components/blocks/Blocks";
import { Pixel } from "@/components/blocks/Pixel";
import { Segmented } from "@/components/blocks/Segmented";
import { Known } from "@/components/project/ProjectDetail";
import type { Cell } from "@/lib/blocks";
import { UNKNOWN, clock, count, percent, plural, shortDate, usd, usdt } from "@/lib/format";
import type { SiteProduct } from "@/lib/platform/site-product";
import { useSite } from "../SiteProvider";

/** Adds up only when every part is known: a missing read must not look like less revenue. */
function sum<T>(list: readonly T[], pick: (item: T) => number | null) {
  return list.reduce<number | null>((total, item) => { const value = pick(item); return total === null || value === null ? null : total + value; }, 0);
}
export type Day = { date: string; amount: number };

/** Daily revenue of several projects, for the days every one of them reports. `null` when one of them is unknown. */
export function dailyRevenue(products: readonly SiteProduct[]): Day[] | null {
  const reports = products.map(p => new Map(p.revenue?.days.map(day => [day.date, day.amount])));
  const dates = [...(reports[0]?.keys() ?? [])].filter(date => reports.every(report => report.has(date))).sort().slice(-30);
  return dates.length ? dates.map(date => ({ date, amount: reports.reduce((total, report) => total + report.get(date)!, 0) })) : null;
}

/** Up to 30 days, one block each. A day with revenue grows a stack, up to five blocks for the best day. */
export function Days({ days, none = "Daily revenue could not be read right now." }: { days: Day[] | null; none?: string }) {
  const [at, setAt] = useState<number | null>(null);
  const top = days ? Math.max(...days.map(d => d.amount)) : 0;
  const { cells, owner, id } = useMemo(() => {
    const heights = days?.map(d => (d.amount ? Math.max(1, Math.round((d.amount / top) * 5)) : 0)) ?? Array.from({ length: 30 }, () => 0);
    const list = heights.flatMap((height, i) => Array.from({ length: height + 1 }, (_, y) => ({ cell: [i % 10, y, Math.floor(i / 10)] as Cell, day: i })));
    return { cells: list.map(c => c.cell), owner: list.map(c => c.day), id: `days-${heights.join("-")}` };
  }, [days, top]);
  const shown = at === null ? undefined : days?.[at];

  return (
    // A finger lifts off after every tap, so only a mouse that leaves clears the chosen day.
    <div className="days" onPointerLeave={e => { if (e.pointerType === "mouse") setAt(null); }}>
      <Blocks id={id} cells={cells} loose yaw={34} pitch={34}
        label={!days ? "Daily revenue is unavailable" : top ? `Daily confirmed deposits, highest ${usd(top)}` : `No confirmed deposits on any of the last ${plural(days.length, "day")}`}
        tone={i => (days && owner[i] === at ? "blue" : days?.[owner[i]].amount ? "green" : "char")}
        block={i => ({ "data-up": days && owner[i] === at ? "" : undefined, onPointerEnter: () => setAt(owner[i]), onPointerDown: () => setAt(owner[i]) } as object)} />
      <p className="num">{!days ? none : shown ? <><b>{shortDate(shown.date)}</b> {usd(shown.amount)}</> : <>Each block is one day, {shortDate(days[0].date)} to {shortDate(days[days.length - 1].date)}</>}</p>
      {/* A block can only be pointed at. The same amounts, to read and to reach without a pointer. */}
      {days && top ? (
        <details>
          <summary>Days with a deposit<Pixel icon="plus" /></summary>
          <ul>{days.filter(d => d.amount).reverse().map(d => <li key={d.date}><span>{shortDate(d.date)}</span><b className="num">{usd(d.amount)}</b></li>)}</ul>
        </details>
      ) : null}
    </div>
  );
}

// A plate of 100 blocks, counted from the front row.
const PLATE = Array.from({ length: 100 }, (_, i): Cell => [i % 10, 0, 9 - Math.floor(i / 10)]);

/** A worked example of the allocation rule. It is arithmetic with example numbers, not a forecast. */
function Split() {
  const [deposit, setDeposit] = useState(1000);
  const [held, setHeld] = useState(25);
  const [run, setRun] = useState(0);
  const issued = 500;
  const mine = (held / issued) * 100;

  return (
    <div className="split">
      <Blocks key={run} id="plate" cells={PLATE} loose yaw={38} pitch={36} className={`split__art${run ? " is-running" : ""}`}
        label={`Your part of the example deposit is ${percent(mine)}`} tone={i => (i < mine ? "blue" : "char")}
        block={i => ({ style: { "--k": i, "--part": i < mine && i > mine - 1 ? `${Math.round((mine - i) * 100)}%` : undefined } as CSSProperties })} />
      <div className="split__text">
        <h3>What happens when a deposit lands</h3>
        <p>Every confirmed deposit is divided between the shares issued at that moment. Try it with example numbers.</p>
        <label className="range">
          <span>Example deposit<b className="num">{usdt(deposit)} USDT</b></span>
          <input type="range" min="100" max="10000" step="100" value={deposit} onChange={e => setDeposit(Number(e.target.value))} style={{ "--f": (deposit - 100) / 9900 } as CSSProperties} />
        </label>
        <label className="range">
          <span>Shares you hold, of {issued} issued<b className="num">{held}</b></span>
          <input type="range" min="1" max="250" value={held} onChange={e => setHeld(Number(e.target.value))} style={{ "--f": (held - 1) / 249 } as CSSProperties} />
        </label>
        <p className="split__result">You could claim <b className="num">{usdt((deposit * held) / issued)} USDT</b></p>
        <button type="button" className="btn btn--line" onClick={() => setRun(n => n + 1)}>Play the deposit</button>
        <p className="fine">Example only. Deposits aren’t scheduled or guaranteed, and your part shrinks as more shares are issued.</p>
      </div>
    </div>
  );
}

type Period = "last30" | "funded";
export function Revenue() {
  const { products, readAt, loading } = useSite();
  const [period, setPeriod] = useState<Period>("last30");
  const [who, setWho] = useState("all");
  // Projects that have not launched have no revenue to read.
  const launched = useMemo(() => products?.filter(p => !p.comingSoon) ?? [], [products]);
  const chosen = launched.some(p => p.id === who) ? who : "all";
  const list = useMemo(() => (chosen === "all" ? launched : launched.filter(p => p.id === chosen)), [chosen, launched]);
  const amount = products && list.length ? sum(list, p => p.revenue?.[period] ?? null) : null;
  const ever = list.length ? sum(list, p => p.revenue?.funded ?? null) : null;
  const deposits = list.length ? sum(list, p => p.revenue?.deposits ?? null) : null;
  const days = useMemo(() => dailyRevenue(list), [list]);
  const networks = [...new Map(list.flatMap(p => p.networks).map(n => [n.id, n.name]))]
    .map(([id, name]) => ({ id, name, funded: sum(list.flatMap(p => p.networks.filter(n => n.id === id)), n => n.funded) }));
  const money = (value: number | null) => <Known value={value}>{usd(value ?? 0)}</Known>;
  const figure = amount === null ? UNKNOWN : usd(amount);
  const words = amount === null ? (loading ? "Reading confirmed revenue from the platform." : products && !launched.length ? "Revenue appears here when the first product launches." : "Revenue could not be read right now. It will appear here as soon as the platform answers.")
    : ever === 0 ? "No revenue has been funded yet. The first confirmed deposit will appear here."
    : period === "last30" ? (amount ? "Confirmed revenue funded in the last 30 days." : "No revenue was funded in the last 30 days.")
    : deposits ? `Confirmed revenue from ${plural(deposits, "deposit")}.` : "Confirmed revenue since launch.";

  return (
    <section id="revenue" className="revenue">
      <div className="wrap">
        <h2 className="title">Every dollar in, <br />every dollar out.</h2>
        <div className="revenue__filters">
          {launched.length > 1 ? <Segmented dark label="Product" value={chosen} onChange={setWho} options={[["all", "All"], ...launched.map(p => [p.id, p.name] as const)]} /> : null}
          <Segmented dark label="Period" value={period} onChange={setPeriod} options={[["last30", "30 days"], ["funded", "All time"]]} />
        </div>

        <div className="revenue__main">
          <div>
            <p className="revenue__figure num" style={{ "--n": Math.max(3, figure.length) } as CSSProperties} aria-label={amount === null ? "Unavailable" : undefined}>{figure}</p>
            <p className="lead">{words}</p>
          </div>
          <Days days={days} none={loading || (products && !launched.length) ? "Each block will be one day of revenue." : undefined} />
        </div>

        <dl className="ledger">
          <div><dt>Waiting to be claimed</dt><dd>{money(list.length ? sum(list, p => p.revenue?.unclaimed ?? null) : null)}</dd></div>
          <div><dt>Claimed by holders</dt><dd>{money(list.length ? sum(list, p => p.revenue?.claimed ?? null) : null)}</dd></div>
          <div><dt>Shares issued</dt><dd>{(() => { const issued = list.length ? sum(list, p => p.issued) : null; return <Known value={issued}>{count(issued ?? 0)}</Known>; })()}</dd></div>
          {networks.map(n => <div key={n.id}><dt>{n.name}</dt><dd>{money(n.funded)}</dd></div>)}
        </dl>
        {readAt ? <p className="fine">Read from the platform on {clock(readAt)}.</p> : null}

        <Split />
      </div>
    </section>
  );
}
