"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import useSWRInfinite from "swr/infinite";
import type { Cell } from "@/lib/blocks";
import { day, dayMonth, time } from "@/lib/format";
import type { MultichainActivityResponse } from "@/lib/platform/api.generated";
import { formatShares, unitsPerBlockOf } from "@/lib/platform/portal";
import { Blocks } from "../blocks/Blocks";
import { Pixel, type PixelIcon } from "../blocks/Pixel";
import { DataState, Loading, PageHead, Tag, type TagTone } from "./InvestorUI";
import { NETWORKS, amount, networkName } from "./networks";
import { usePlatform } from "./PlatformProvider";

export type ActivityItem = MultichainActivityResponse["items"][number];

const TYPES: Record<string, { label: string; icon: PixelIcon }> = {
  BUY: { label: "Bought shares", icon: "plus" },
  APPROVE_USDT: { label: "USDT spending approved (purchase step 1)", icon: "check" },
  CLAIM: { label: "Claimed earnings", icon: "revenue" },
  COMMISSION: { label: "Referral reward received", icon: "invite" },
  TRANSFER_IN: { label: "Shares received", icon: "down" },
  TRANSFER_OUT: { label: "Shares sent", icon: "up" },
};
const STATUS: Record<string, { label: string; tone: TagTone }> = {
  confirmed: { label: "Confirmed", tone: "green" },
  pending: { label: "Pending", tone: "blue" },
  failed: { label: "Failed", tone: "amber" },
};

/** One plain line on why a row is pending or failed, and what to do next. */
function ActivityHelp({ item }: { item: ActivityItem }) {
  const { approvalOrigin } = usePlatform();
  if (item.status === "pending") {
    if (item.txHash) return <p className="iv-act__help">Confirming on {networkName(item.network)}, usually a few minutes.</p>;
    return <p className="iv-act__help">Waiting for your approval in reID.{approvalOrigin ? <> <a className="iv-text-link" href={`${approvalOrigin}/tx-approve`} target="_blank" rel="noopener noreferrer">Open reID ↗</a></> : null}</p>;
  }
  if (item.status !== "failed") return null;
  if (!item.txHash) return <p className="iv-act__help">Not sent. Nothing left your wallet.</p>;
  return <p className="iv-act__help">Failed on the network. The fee may have been used. <Link className="iv-text-link" href="/invest/support">Support</Link></p>;
}

export function ActivityRow({ item, highlighted = false, dated = false }: { item: ActivityItem; highlighted?: boolean; dated?: boolean }) {
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => { if (highlighted) row.current?.scrollIntoView?.({ block: "center" }); }, [highlighted]);
  const type = TYPES[item.type] ?? { label: "Account update", icon: "activity" as const };
  const status = STATUS[item.status] ?? { label: item.status, tone: "neutral" as const };
  const value = item.amountAtomic && item.decimals !== null && item.symbol ? amount(item.amountAtomic, item.decimals, item.symbol) : null;
  const shares = item.quantity ? formatShares(item.quantity, unitsPerBlockOf(item)) : null;
  return (
    <li ref={row} className={highlighted ? "iv-act iv-you-row" : "iv-act"} data-type={item.type} data-status={item.status} aria-current={highlighted ? "true" : undefined}>
      <span className="iv-act__icon"><Pixel icon={type.icon} /></span>
      <div className="iv-act__what">
        <strong>{type.label}</strong>
        <p>{item.projectTitle ?? "Project"} · {networkName(item.network)}</p>
      </div>
      <div className="iv-act__how">
        {shares ? <span className="num">{shares} {shares === "1" ? "share" : "shares"}</span> : null}
        {value ? <span className="num">{item.type === "APPROVE_USDT" ? `Limit: ${value}` : value}</span> : null}
      </div>
      <div className="iv-act__more">
        <Tag tone={status.tone}>{status.label}</Tag>
        <time dateTime={item.at}>{dated ? `${dayMonth(item.at)}, ` : null}{time(item.at)}</time>
        {item.explorerUrl ? <a className="iv-text-link" href={item.explorerUrl} target="_blank" rel="noopener noreferrer">View on block explorer ↗</a> : null}
        <ActivityHelp item={item} />
      </div>
    </li>
  );
}

/** Activity ids from the app are `app:<intent id>`; a notification names the intent id. */
const isIntent = (item: ActivityItem, intent: string) => item.id === intent || item.id === `app:${intent}`;

const dayKey = (at: string) => new Date(at).toDateString();
function dayName(at: string) {
  const key = dayKey(at), today = new Date(), yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (key === today.toDateString()) return "Today";
  if (key === yesterday.toDateString()) return "Yesterday";
  return day(at);
}
/**
 * Neighbouring rows of the same day, in the order they came. The id does not depend on the rows, so a new entry leaves the
 * others in place: built anew, the highlighted row would scroll the page back to itself.
 */
function byDay(items: readonly ActivityItem[]) {
  const days: { id: string; name: string; key: string; items: ActivityItem[] }[] = [];
  for (const item of items) {
    const key = dayKey(item.at);
    if (days.at(-1)?.key === key) days.at(-1)!.items.push(item);
    else days.push({ id: `${key} ${days.filter(day => day.key === key).length}`, key, name: dayName(item.at), items: [item] });
  }
  return days;
}

// An empty list: three rows that lie on the floor, each with the place of its symbol in ink. Those come first in the list.
const ROWS = [6, 4, 5].map((length, row) => ({ length, z: row * 2 }));
const LIST = [...ROWS.map(({ z }): Cell => [0, 0, z]), ...ROWS.flatMap(({ length, z }) => Array.from({ length }, (_, x): Cell => [x + 2, 0, z]))];

function NothingYet({ filtered }: { filtered: boolean }) {
  return (
    <div className="iv-none">
      <div className="iv-none__art"><Blocks id="list" cells={LIST} yaw={28} pitch={40} tone={i => (i < ROWS.length ? "ink" : "white")} /></div>
      {filtered
        ? <div className="iv-nothing"><strong>Nothing here with these filters.</strong><p>Choose another network or type to see more.</p></div>
        : <div className="iv-nothing"><strong>No activity yet.</strong><p>Purchases, claims and share transfers will appear here.</p></div>}
    </div>
  );
}

export function ActivityFeed({ network = "", type = "", intent }: { network?: string; type?: string; intent?: string }) {
  const { live, requestResource } = usePlatform();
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
    // Read through the session like every other page, so an answer that comes after its end is not kept.
    (path: string) => requestResource(path) as Promise<MultichainActivityResponse>,
    { revalidateFirstPage: true, refreshInterval: 30000, shouldRetryOnError: false },
  );
  const items = (pages.data ?? []).flatMap(page => page.items);
  const more = pages.data?.at(-1)?.nextCursor;
  // Only the older page being on its way holds the button. The list also refreshes when the investor comes back to the
  // window, and a button that is off at that moment loses the very press that brought them back.
  const loadingMore = pages.isValidating && pages.size > (pages.data?.length ?? 0);
  const found = intent ? items.some(item => isIntent(item, intent)) : false;
  return (
    <>
      {pages.isLoading ? <Loading>Loading your activity…</Loading> : (
        <DataState error={pages.error} onRetry={() => void pages.mutate()} />
      )}
      {pages.data && !pages.error && !items.length ? <NothingYet filtered={Boolean(network || type)} /> : null}
      {intent && pages.data && !pages.error && !found ? (
        <p className="note" role="status">
          {/* Only a fully loaded feed can say the transaction is not recorded yet; an older one may be on a later page. */}
          {more ? "This transaction is further down. Load more to find it." : "This transaction is still being processed. It will appear here once it is recorded."}
        </p>
      ) : null}
      {byDay(items).map(day => (
        <section className="iv-day" key={day.id}>
          <h2>{day.name}</h2>
          <ul className="iv-acts">{day.items.map(item => <ActivityRow key={item.id} item={item} highlighted={Boolean(intent && isIntent(item, intent))} />)}</ul>
        </section>
      ))}
      {more ? <button type="button" className="btn btn--line" disabled={loadingMore} onClick={() => void pages.setSize(pages.size + 1)}>Load more</button> : null}
    </>
  );
}

export function InvestorActivity({ intent }: { intent?: string }) {
  const { portal } = usePlatform();
  const [network, setNetwork] = useState("");
  const [type, setType] = useState("");
  // Referral rewards came with the portal. A platform from before that refuses to filter by them.
  const types = Object.entries(TYPES).filter(([key]) => portal || key !== "COMMISSION");
  return (
    <main className="iv-page">
      <PageHead title="Activity" subtitle="Purchases, claims and share transfers on BNB Smart Chain, Ethereum and TRON" />
      <div className="iv-content iv-activity">
        <div className="iv-filters">
          <label className="iv-field">Network
            <select className="iv-select" value={network} onChange={e => setNetwork(e.target.value)}>
              <option value="">All networks</option>
              {NETWORKS.map(n => <option key={n.key} value={n.key}>{n.short}</option>)}
            </select>
          </label>
          <label className="iv-field">Type
            <select className="iv-select" value={type} onChange={e => setType(e.target.value)}>
              <option value="">All activity</option>
              {types.map(([key, { label }]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
        </div>
        <ActivityFeed key={`${network}-${type}`} network={network} type={type} intent={network || type ? undefined : intent} />
      </div>
    </main>
  );
}
