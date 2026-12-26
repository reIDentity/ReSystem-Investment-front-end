"use client";
import Link from "next/link";
import { useEffect, useId, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import type { ReferralCommission, ReferralCommissionPage, ReferralPerson, ReferralSummary } from "@/lib/platform/api.generated";
import type { Cell } from "@/lib/blocks";
import { count, day } from "@/lib/format";
import { api } from "@/lib/platform/client";
import { formatShares, usdt } from "@/lib/platform/portal";
import { useActionFeedback } from "../ActionFeedback";
import { Blocks } from "../blocks/Blocks";
import { Holding } from "../blocks/Holding";
import { Go } from "../blocks/Pixel";
import { CopyButton, DataState, Figure, NetworkPill, Panel, Tag, type TagTone } from "./InvestorUI";
import { Modal } from "./Modal";
import { usePlatform, useResource } from "./PlatformProvider";
import { useNow } from "./useNow";

type Choice = "SHARES" | "CASH";
/** A ledger row. An older backend leaves `cashClaimRejectionReason` out, and the row then shows no reason. */
export type LedgerRow = ReferralCommission & { cashClaimRejectionReason?: string | null };
/** Referral share payouts are counted in 1/100 of a share. */
const SHARE_UNITS_PER_SHARE = 100;
// Referral notices are not live yet, so the cash line promises only what this page shows.
export const CASH_PAYMENT = "Cash is paid by the reSystem team after the hold. Its status changes to Paid here when the team has paid it.";
// Rates and the hold are set per project and environment; these are the usual values, and each row shows its own.
export const REFERRAL_RULES = [
  "Direct referrals: you usually earn 30% of their purchase in shares or 15% in cash. Each commission shows its own rate.",
  "Second-tier referrals: you usually earn 10% of their purchase in shares or 5% in cash.",
  `Choose shares or cash for each commission. It is paid after a hold, usually 14 days from the confirmed purchase; each commission shows its date. ${CASH_PAYMENT}`,
] as const;
export const NOT_ELIGIBLE = "Your referral link appears once your identity is verified in reID.";
const SHARE_TEXT = "Join me on reSystem with my referral link.";

const percent = (bps: number) => `${bps / 100}%`;

/** What each option is worth, shown as text before the investor chooses. */
export function optionValue(row: ReferralCommission, choice: Choice) {
  return choice === "SHARES" ? `Shares: ${usdt(row.sharesValueUsdtMicros)} worth (${percent(row.sharesRateBps)})` : `Cash: ${usdt(row.cashUsdtMicros)} (${percent(row.cashRateBps)})`;
}

/** The row button text, with the amount when it is known. */
export function choiceLabel(row: ReferralCommission, choice: Choice) {
  const amount = usdt(choice === "SHARES" ? row.sharesValueUsdtMicros : row.cashUsdtMicros);
  if (amount === "—") return choice === "SHARES" ? "Take shares" : "Take cash";
  return choice === "SHARES" ? `Take ${amount} in shares` : `Take ${amount} cash`;
}

/** The accessible name of a row button: its visible text plus the row it acts on. */
export function choiceAccessibleName(row: ReferralCommission, choice: Choice) {
  return `${choiceLabel(row, choice)} for ${row.projectTitle ?? "project"} commission of ${day(row.createdAt)}`;
}

/** What a choice is worth, before it is saved. */
export function choiceSummary(row: ReferralCommission, choice: Choice) {
  return choice === "SHARES" ? `${usdt(row.sharesValueUsdtMicros)} in shares (${percent(row.sharesRateBps)})` : `${usdt(row.cashUsdtMicros)} in cash (${percent(row.cashRateBps)})`;
}

/** The locked result of a saved choice. */
export function chosenSummary(row: ReferralCommission) {
  if (row.choice === "CASH") return `${usdt(row.amountUsdtMicros)} in cash`;
  if (row.choice !== "SHARES") return "—";
  if (!row.shareUnits || !/^[0-9]+$/.test(row.shareUnits)) return `${usdt(row.amountUsdtMicros)} in shares`;
  const shares = formatShares(row.shareUnits, SHARE_UNITS_PER_SHARE);
  return `${shares} ${shares === "1" ? "share" : "shares"}`;
}

/** The plain status of a commission, and when it will be paid while that matters. */
export function commissionStatus(row: ReferralCommission, now = Date.now()): { label: string; tone: TagTone; note?: string } {
  const paidFrom = `Paid from ${day(row.payableAfter)}`;
  if (row.status === "CANCELLED") return { label: "Cancelled", tone: "neutral" };
  if (row.status === "PAID") return { label: row.paidAt && !Number.isNaN(Date.parse(row.paidAt)) ? `Paid on ${day(row.paidAt)}` : "Paid", tone: "green" };
  if (row.status === "PENDING_CHOICE") return { label: "Choose now", tone: "blue", note: paidFrom };
  if (row.cashClaimStatus === "REJECTED") return { label: "Cash payment rejected", tone: "amber" };
  if (row.cashClaimStatus === "COMPLETED") return { label: "Paid", tone: "green" };
  if (row.cashClaimStatus !== "PROCESSED" && Date.parse(row.payableAfter) > now) return { label: "Waiting for hold to end", tone: "neutral", note: paidFrom };
  return { label: "Being paid", tone: "blue" };
}

/** The backend's reason for a refused cash payment, or null when it sends none. */
export function rejectionReason(row: LedgerRow) {
  if (row.cashClaimStatus !== "REJECTED") return null;
  const value = row.cashClaimRejectionReason;
  return typeof value === "string" && value.trim() ? value.trim().slice(0, 500) : null;
}

/** People stand six in a row, and the drawing stops after four rows of each kind. */
const ROW = 6;
const DRAWN = 4 * ROW;
const across = (direct: number, tier2: number) => Math.min(ROW, Math.max(direct, tier2));

/** One block for each person, with room to stand: direct referrals in front, the second tier behind them. */
function crowd(direct: number, tier2: number) {
  const cells: Cell[] = [];
  let z = 0;
  for (const group of [direct, tier2]) {
    for (let left = group; left > 0; left -= ROW, z -= 2) {
      const row = Math.min(ROW, left);
      for (let i = 0; i < row; i++) cells.push([across(direct, tier2) - row + i * 2, 0, z]);
    }
    z -= 1;
  }
  return cells;
}

/** Everyone who joined, as blocks. Until somebody has, a neutral symbol stands here. */
function PeopleArt({ direct, tier2 }: { direct: number; tier2: number }) {
  if (!direct && !tier2) return <Blocks className="iv-crowd__nobody" shape="arrow" yaw={33} pitch={26} />;
  const front = Math.min(DRAWN, direct), back = Math.min(DRAWN, tier2);
  return (
    <figure className="iv-crowd" style={{ "--across": across(front, back) } as CSSProperties}>
      <Blocks id={`people-${front}-${back}`} cells={crowd(front, back)} tone={i => (i < front ? "white" : "ink")} yaw={22} pitch={30} />
      <ul>
        {direct ? <li><b className="num">{count(direct)}</b> direct</li> : null}
        {tier2 ? <li className="is-behind"><b className="num">{count(tier2)}</b> second tier</li> : null}
      </ul>
      <figcaption className="fine">Each block is one person who joined.{front && back ? " Direct referrals stand in front, the second tier behind them." : ""}{direct > front || tier2 > back ? ` The drawing stops at ${DRAWN} of each.` : ""}</figcaption>
    </figure>
  );
}

/** How many letters of a code are much wider than the rest, so the code can be sized to stay on one line. */
const wideLetters = (code: string) => code.replace(/[^WM]/gi, "").length;

/** Copy link (main), Share link (the phone share sheet, or a copy where there is none) and Copy code. */
function LinkActions({ code, link }: { code: string; link: string }) {
  const { notify } = useActionFeedback();
  const [copied, setCopied] = useState(false);
  const busy = useRef(false);
  useEffect(() => { if (!copied) return; const timer = setTimeout(() => setCopied(false), 2500); return () => clearTimeout(timer); }, [copied]);
  async function copy() {
    try { await window.navigator.clipboard.writeText(link); setCopied(true); notify("Referral link copied to clipboard.", { kind: "success", spoken: true }); }
    catch { setCopied(false); notify("Clipboard access is unavailable. Select and copy the link shown."); }
  }
  async function share() {
    const nav = window.navigator as Navigator & { share?: (data: ShareData) => Promise<void> };
    if (typeof nav.share !== "function") return copy();
    try { await nav.share({ title: "reSystem", text: SHARE_TEXT, url: link }); }
    catch (error) { if ((error as { name?: string } | null)?.name !== "AbortError") await copy(); }
  }
  async function run(action: () => Promise<void>) {
    if (busy.current) return;
    busy.current = true;
    try { await action(); } finally { busy.current = false; }
  }
  return (
    <div className="iv-refer__actions">
      <button type="button" className="btn iv-refer__main" aria-live="polite" onClick={() => void run(copy)}>{copied ? "Copied ✓" : "Copy link"}</button>
      <button type="button" className="btn btn--ink" onClick={() => void run(share)}>Share link</button>
      <CopyButton className="btn btn--text" value={code} copiedMessage="Referral code copied to clipboard." label="code">Copy code</CopyButton>
    </div>
  );
}

/** A rule names its subject, then says it in one sentence. What follows is small print. */
const RULE = /^(.+?)[:.] (.+?\.)(?: (.+))?$/;
/** The colours of the drawing above: direct, second tier, and what is yours to choose. */
const RULE_TONES = ["white", "ink", "blue"] as const;

function Rules() {
  return (
    <ol className="iv-rules">
      {REFERRAL_RULES.map((rule, index) => {
        const [, subject, text, more] = RULE.exec(rule)!;
        return (
          <li key={subject}>
            <Blocks id="one" cells={[[0, 0, 0]]} tone={() => RULE_TONES[index]} />
            <h3>{subject}</h3>
            <p>{text.split(/(\d+(?:%| days))/).map((part, i) => (i % 2 ? <b key={i} className="num">{part}</b> : part))}</p>
            {more ? <p className="fine">{more}</p> : null}
          </li>
        );
      })}
    </ol>
  );
}

/** A list longer than this opens on request, so the commissions below stay within reach. */
const LISTED = 8;
/** A list that gets shorter or turns a page starts at its top again, not where the button was. */
const showTop = (event: MouseEvent) => event.currentTarget.closest("section")?.scrollIntoView?.();

function People({ title, people, empty }: { title: string; people: ReferralPerson[]; empty: string }) {
  const [all, setAll] = useState(false);
  const list = useId();
  const long = people.length > LISTED;
  return (
    <Panel title={title}>
      {people.length ? (
        <ul className="iv-rows iv-people" id={list}>
          {(long && !all ? people.slice(0, LISTED - 2) : people).map((person, index) => (
            <li key={`${person.name}-${index}`}>
              <span><b>{person.name}</b><small>Joined {day(person.joinedAt)}</small></span>
              <span><b className="num">{usdt(person.referredValueUsdtMicros)}</b><small>Purchases referred</small></span>
            </li>
          ))}
        </ul>
      ) : <p className="iv-empty">{empty}</p>}
      {long ? <button type="button" className="btn btn--text" aria-expanded={all} aria-controls={list} onClick={event => { if (all) showTop(event); setAll(!all); }}>{all ? "Show fewer" : `Show all ${count(people.length)}`}</button> : null}
    </Panel>
  );
}

/** An amount and what it is paid in, such as "50 USDT in shares". A narrow column breaks the line between the two. */
function Payout({ words }: { words: string }) {
  const end = words.indexOf(" USDT ") + 5;
  return end < 5 ? words : <>{words.slice(0, end)} <span>{words.slice(end + 1)}</span></>;
}

function CommissionRow({ row, now, onChoose }: { row: LedgerRow; now: number; onChoose: (choice: Choice) => void }) {
  const status = commissionStatus(row, now);
  const reason = rejectionReason(row);
  const open = row.status === "PENDING_CHOICE";
  return (
    <li className={`iv-commission${open ? " is-open" : ""}`}>
      <p className="iv-commission__what"><strong>{row.projectTitle ?? "Project"}</strong><small>{row.level === 1 ? "Direct" : "Second tier"} · <span>{day(row.createdAt)}</span></small></p>
      <p className="iv-commission__base"><b className="num">{usdt(row.baseUsdtMicros)}</b><small>Purchase</small></p>
      <p className="iv-commission__status"><Tag tone={status.tone}>{status.label}</Tag>{status.note ? <small>{status.note}</small> : null}</p>
      {open ? (
        <ul className="iv-commission__choose" aria-label="Choose how you are paid">
          {(["SHARES", "CASH"] as const).map(choice => (
            <li key={choice}>
              <button type="button" className="btn btn--ink" aria-label={choiceAccessibleName(row, choice)} onClick={() => onChoose(choice)}><b><Payout words={choiceLabel(row, choice)} /></b></button>
              <small>{optionValue(row, choice)}</small>
            </li>
          ))}
        </ul>
      ) : <p className="iv-commission__pays"><b className="num"><Payout words={chosenSummary(row)} /></b><small>Payout</small></p>}
      {reason ? <p className="iv-commission__why">Reason: {reason} · <Link className="iv-text-link" href="/invest/support">Contact Support</Link></p> : null}
    </li>
  );
}

function ChoiceDialog({ row, choice, onClose, onSaved, onFailed }: { row: ReferralCommission; choice: Choice; onClose: () => void; onSaved: (saved: ReferralCommission) => void; onFailed: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const sent = useRef(false);
  const shown = useRef(false);
  const { notify } = useActionFeedback();
  const title = choice === "SHARES" ? "Take shares" : "Take cash";
  const base = usdt(row.baseUsdtMicros);
  useEffect(() => { shown.current = true; return () => { shown.current = false; }; }, []);
  async function confirm() {
    if (sent.current) return;
    sent.current = true;
    setBusy(true);
    setError("");
    try {
      const saved = await api<ReferralCommission>(`referral/commissions/${row.id}/choice`, { method: "POST", body: { choice } });
      notify(choice === "SHARES" ? "Saved. This commission will be paid in shares." : "Saved. This commission will be paid in cash.", { kind: "success" });
      onSaved(saved);
    } catch (e) {
      sent.current = false;
      const message = e instanceof Error ? e.message : "Your choice could not be saved. Try again.";
      // The answer can arrive after the investor has closed the dialog, and must not get lost then.
      if (shown.current) setError(message); else notify(message);
      onFailed();
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title={title} onClose={onClose}>
      <p className="iv-choice__what">You will receive {choiceSummary(row, choice)} for this commission{row.projectTitle ? ` on ${row.projectTitle}` : ""}.</p>
      <figure className="iv-choice__part">
        <Holding total={100} reserved={0} shares={(choice === "SHARES" ? row.sharesRateBps : row.cashRateBps) / 100} />
        <figcaption className="fine">One block is 1% of the {base === "—" ? "" : `${base} `}purchase. Yours are blue.</figcaption>
      </figure>
      <p className="note">This choice is final and cannot be changed.</p>
      {choice === "CASH" ? <p className="fine">{CASH_PAYMENT}</p> : null}
      {error ? <p className="iv-form-error" role="alert">{error}</p> : null}
      <button type="button" className="btn btn--blue btn--wide" disabled={busy} aria-busy={busy} onClick={() => void confirm()}>{busy ? "Saving…" : title}</button>
    </Modal>
  );
}

export function InvestorReferrals() {
  const { approvalOrigin } = usePlatform();
  const now = useNow(60000);
  const summary = useResource<ReferralSummary>("referral", 60000);
  const [cursor, setCursor] = useState<string | null>(null);
  const ledger = useResource<ReferralCommissionPage>(`referral/commissions${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`, 60000);
  const [pending, setPending] = useState<{ row: ReferralCommission; choice: Choice } | null>(null);
  // A saved choice locks its row at once, before the ledger refresh returns.
  const [saved, setSaved] = useState<Record<string, ReferralCommission>>({});
  const data = summary.error ? undefined : summary.data;
  const page = ledger.error ? undefined : ledger.data;
  const rows: LedgerRow[] = (page?.items ?? []).map(row => (saved[row.id] && row.status === "PENDING_CHOICE" ? saved[row.id] : row));
  // One error box when both requests fail; its Retry reloads both.
  const bothFailed = Boolean(summary.error && ledger.error);
  // Before verification the lists stay hidden unless they already hold something.
  const eligible = Boolean(data?.eligible);
  const showDirect = data && (eligible || data.direct.length > 0);
  const showTier2 = data && (eligible || data.tier2.length > 0);
  // The e-mail about a new commission leads here, and on a phone the list is several screens below the code.
  const undecided = rows.filter(row => row.status === "PENDING_CHOICE").length;
  const showLedger = !bothFailed && (data ? eligible || rows.length > 0 || Boolean(cursor) : !summary.isLoading);
  const turn = (to: string | null) => (event: MouseEvent) => { showTop(event); setCursor(to); };
  return (
    <main className="iv-page">
      <section className="iv-hero iv-hero--blue iv-refer on-blue">
        <div className="wrap">
          <div className="iv-refer__head">
            <NetworkPill />
            <h1>Referrals</h1>
            <p>Share your link and earn when the investors you refer buy shares</p>
            {showLedger && undecided ? <a className="iv-refer__choose" href="#commissions">Choose shares or cash for your {undecided === 1 ? "commission" : "commissions"}</a> : null}
          </div>
          <div className="iv-refer__link" style={{ "--wide": wideLetters(data?.referralCode ?? "") } as CSSProperties}>
            <DataState label="Loading your referrals…" loading={summary.isLoading} error={summary.error} onRetry={() => { void summary.mutate(); if (ledger.error) void ledger.mutate(); }} />
            {data ? (eligible && data.referralCode && data.referralLink ? <>
              <p className="iv-eyebrow">Your referral code</p>
              <Figure value={data.referralCode} />
              <p className="iv-refer__url">{data.referralLink}</p>
              <LinkActions code={data.referralCode} link={data.referralLink} />
            </> : <>
              <p className="iv-refer__locked">{NOT_ELIGIBLE}</p>
              {approvalOrigin ? <a className="btn iv-refer__main" href={approvalOrigin} target="_blank" rel="noopener noreferrer">Open reID to verify<Go /></a> : null}
            </>) : null}
          </div>
          <div className="iv-refer__art">{summary.isLoading ? null : <PeopleArt direct={data?.direct.length ?? 0} tier2={data?.tier2.length ?? 0} />}</div>
        </div>
      </section>

      <div className="iv-content">
        <Panel title="How you earn"><Rules /></Panel>
        {showDirect || showTier2 ? (
          <div className="iv-tiers">
            {showDirect ? <People title="Direct referrals" people={data.direct} empty="No one has joined with your link yet." /> : null}
            {showTier2 ? <People title="Second tier" people={data.tier2} empty="No second-tier referrals yet." /> : null}
          </div>
        ) : null}
        {showLedger ? (
          <Panel className="iv-commissions" id="commissions" title="Commissions">
            <DataState label="Loading your commissions…" loading={ledger.isLoading} error={ledger.error} onRetry={() => void ledger.mutate()} empty={Boolean(page && rows.length === 0)}>No commissions yet.</DataState>
            {rows.length ? <ul className="iv-ledger">{rows.map(row => <CommissionRow key={row.id} row={row} now={now} onChoose={choice => setPending({ row, choice })} />)}</ul> : null}
            {cursor || page?.nextCursor ? (
              <div className="iv-action-row iv-ledger__pages">
                {cursor ? <button type="button" className="btn btn--line" onClick={turn(null)}>First page</button> : null}
                {page?.nextCursor ? <button type="button" className="btn btn--line" onClick={turn(page.nextCursor)}>Older commissions →</button> : null}
              </div>
            ) : null}
          </Panel>
        ) : null}
      </div>

      {pending ? (
        <ChoiceDialog
          row={pending.row}
          choice={pending.choice}
          onClose={() => setPending(null)}
          onSaved={row => {
            setSaved(current => ({ ...current, [row.id]: row }));
            setPending(null);
            void ledger.mutate();
          }}
          // An answer that got lost on the way may still have been saved, so the list is read again.
          onFailed={() => void ledger.mutate()}
        />
      ) : null}
    </main>
  );
}
