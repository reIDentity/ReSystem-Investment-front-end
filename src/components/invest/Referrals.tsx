"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { ReferralCommission, ReferralCommissionPage, ReferralPerson, ReferralSummary } from "@/lib/platform/api.generated";
import { api } from "@/lib/platform/client";
import { formatShares, usdt } from "@/lib/platform/portal";
import { useActionFeedback } from "../ActionFeedback";
import { usePlatform, useResource } from "./PlatformProvider";
import { CopyButton, DataState, InvestorShell, Modal, Panel, Tag } from "./InvestorUI";
import "./MultichainWallet.css";

type Choice = "SHARES" | "CASH";
/**
 * A ledger row. `cashClaimRejectionReason` (audit Q20) is added by the backend
 * referral-notices release; until it is deployed the field is absent and the
 * row shows no reason.
 */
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
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** An unambiguous date such as "21 Dec 2026", in the investor's own time zone. */
export function referralDate(value: string | null | undefined) {
  if (!value || Number.isNaN(Date.parse(value))) return "—";
  const date = new Date(value);
  return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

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
  return `${choiceLabel(row, choice)} for ${row.projectTitle ?? "project"} commission of ${referralDate(row.createdAt)}`;
}

/** What a choice is worth, before it is saved. */
export function choiceSummary(row: ReferralCommission, choice: Choice) {
  return choice === "SHARES" ? `${usdt(row.sharesValueUsdtMicros)} in shares (${percent(row.sharesRateBps)})` : `${usdt(row.cashUsdtMicros)} in cash (${percent(row.cashRateBps)})`;
}

/** The locked result of a saved choice. */
export function chosenSummary(row: ReferralCommission) {
  if (row.choice === "SHARES") return row.shareUnits && /^[0-9]+$/.test(row.shareUnits) ? `${formatShares(row.shareUnits, SHARE_UNITS_PER_SHARE)} shares` : `${usdt(row.amountUsdtMicros)} in shares`;
  if (row.choice === "CASH") return `${usdt(row.amountUsdtMicros)} in cash`;
  return "—";
}

/** The plain status of a commission, and when it will be paid while that matters. */
export function commissionStatus(row: ReferralCommission, now = Date.now()): { label: string; tone: string; note?: string } {
  const paidFrom = `Paid from ${referralDate(row.payableAfter)}`;
  if (row.status === "CANCELLED") return { label: "Cancelled", tone: "neutral" };
  if (row.status === "PAID") return { label: row.paidAt && !Number.isNaN(Date.parse(row.paidAt)) ? `Paid on ${referralDate(row.paidAt)}` : "Paid", tone: "green" };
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

function People({ title, people, empty }: { title: string; people: ReferralPerson[]; empty: string }) {
  return (
    <Panel title={title}>
      {people.length ? (
        <div className="iv-table-scroll">
          <table className="iv-mcw-table">
            <thead><tr><th>Investor</th><th>Joined</th><th>Purchases referred</th></tr></thead>
            <tbody>
              {people.map((person, index) => (
                <tr key={`${person.name}-${index}`}><td>{person.name}</td><td>{referralDate(person.joinedAt)}</td><td>{usdt(person.referredValueUsdtMicros)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="iv-empty">{empty}</p>}
    </Panel>
  );
}

/** Copy link (main), Share link (the phone share sheet, or a copy where there is none) and Copy code. */
function LinkActions({ code, link }: { code: string; link: string }) {
  const { notify } = useActionFeedback();
  const [copied, setCopied] = useState(false);
  const busy = useRef(false);
  useEffect(() => { if (!copied) return; const timer = setTimeout(() => setCopied(false), 2500); return () => clearTimeout(timer); }, [copied]);
  async function copy(message: string) {
    try { await window.navigator.clipboard.writeText(link); setCopied(true); notify(message, { kind: "success" }); }
    catch { setCopied(false); notify("Clipboard access is unavailable. Select and copy the link shown."); }
  }
  async function run(action: () => Promise<void>) {
    if (busy.current) return;
    busy.current = true;
    try { await action(); } finally { busy.current = false; }
  }
  async function share() {
    const nav = window.navigator as Navigator & { share?: (data: ShareData) => Promise<void> };
    if (typeof nav.share !== "function") return copy("Referral link copied to clipboard.");
    try { await nav.share({ title: "reSystem", text: SHARE_TEXT, url: link }); }
    catch (error) { if ((error as { name?: string } | null)?.name !== "AbortError") await copy("Referral link copied to clipboard."); }
  }
  return (
    <div className="iv-action-row">
      <button type="button" className="iv-button iv-small iv-primary" aria-live="polite" onClick={() => void run(() => copy("Referral link copied to clipboard."))}>{copied ? "Copied ✓" : "Copy link"}</button>
      <button type="button" className="iv-button iv-small" onClick={() => void run(share)}>Share link</button>
      <CopyButton value={code} copiedMessage="Referral code copied to clipboard." label="code">Copy code</CopyButton>
    </div>
  );
}

function ChoiceDialog({ row, choice, onClose, onSaved }: { row: ReferralCommission; choice: Choice; onClose: () => void; onSaved: (saved: ReferralCommission) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const sent = useRef(false);
  const { notify } = useActionFeedback();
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
      setError(e instanceof Error ? e.message : "Your choice could not be saved. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title={choice === "SHARES" ? "Take shares" : "Take cash"} onClose={onClose}>
      <p>You will receive {choiceSummary(row, choice)} for this commission{row.projectTitle ? ` on ${row.projectTitle}` : ""}. This choice is final and cannot be changed.</p>
      {choice === "CASH" ? <p className="iv-muted">{CASH_PAYMENT}</p> : null}
      {error ? <p className="iv-form-error" role="alert">{error}</p> : null}
      <div className="iv-form-actions">
        <button type="button" className="iv-button" onClick={onClose}>Cancel</button>
        <button type="button" className="iv-button iv-primary" disabled={busy} onClick={() => void confirm()}>{busy ? "Saving…" : choice === "SHARES" ? "Take shares" : "Take cash"}</button>
      </div>
    </Modal>
  );
}

function CommissionRow({ row, onChoose }: { row: LedgerRow; onChoose: (choice: Choice) => void }) {
  const status = commissionStatus(row);
  const reason = rejectionReason(row);
  const pending = row.status === "PENDING_CHOICE";
  return (
    <tr>
      <td data-cell="date">{referralDate(row.createdAt)}</td>
      <td data-cell="project">{row.projectTitle ?? "Project"}</td>
      <td data-cell="level">{row.level === 1 ? "Direct" : "Second tier"}</td>
      <td data-cell="purchase" data-label="Purchase">{usdt(row.baseUsdtMicros)}</td>
      <td data-cell="status">
        <Tag tone={status.tone}>{status.label}</Tag>
        {status.note ? <small className="iv-block-label">{status.note}</small> : null}
        {reason ? <small className="iv-block-label">Reason: {reason} · <Link className="iv-text-link" href="/invest/support">Contact Support</Link></small> : null}
      </td>
      <td data-cell="payout" data-label={pending ? undefined : "Payout"}>
        {pending ? (
          <>
            <small className="iv-block-label">{optionValue(row, "SHARES")}</small>
            <small className="iv-block-label">{optionValue(row, "CASH")}</small>
            <div className="iv-action-row">
              <button type="button" className="iv-button iv-small" aria-label={choiceAccessibleName(row, "SHARES")} onClick={() => onChoose("SHARES")}>{choiceLabel(row, "SHARES")}</button>
              <button type="button" className="iv-button iv-small" aria-label={choiceAccessibleName(row, "CASH")} onClick={() => onChoose("CASH")}>{choiceLabel(row, "CASH")}</button>
            </div>
          </>
        ) : chosenSummary(row)}
      </td>
    </tr>
  );
}

export function InvestorReferrals() {
  const { approvalOrigin } = usePlatform();
  const summary = useResource<ReferralSummary>("referral", 60000);
  const [cursor, setCursor] = useState<string | null>(null);
  const ledger = useResource<ReferralCommissionPage>(`referral/commissions${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`, 60000);
  const [pending, setPending] = useState<{ row: ReferralCommission; choice: Choice } | null>(null);
  // A saved choice locks its row at once, before the ledger refresh returns.
  const [saved, setSaved] = useState<Record<string, ReferralCommission>>({});
  const data = summary.error ? undefined : summary.data;
  const rows: LedgerRow[] = (ledger.error ? [] : ledger.data?.items ?? []).map((row) => (saved[row.id] && row.status === "PENDING_CHOICE" ? saved[row.id] : row));
  // One error box when both requests fail; its Retry reloads both.
  const bothFailed = Boolean(summary.error && ledger.error);
  // Before verification the tables stay hidden unless they already hold rows.
  const eligible = Boolean(data?.eligible);
  const showLedger = !bothFailed && (data ? eligible || rows.length > 0 || Boolean(cursor) : !summary.isLoading);
  return (
    <InvestorShell page="referrals" title="Referrals" subtitle="Share your link and earn when the investors you refer buy shares">
      <DataState label="Loading your referrals…" loading={summary.isLoading} error={summary.error} onRetry={() => { void summary.mutate(); if (ledger.error) void ledger.mutate(); }} />
      {data ? (
        <Panel className="iv-mcw-summary">
          <p className="iv-eyebrow">YOUR REFERRAL LINK</p>
          {data.eligible && data.referralCode && data.referralLink ? (
            <>
              <strong>{data.referralCode}</strong>
              <p className="iv-mcw-address">{data.referralLink}</p>
              <LinkActions code={data.referralCode} link={data.referralLink} />
            </>
          ) : (
            <>
              <p>{NOT_ELIGIBLE}</p>
              {approvalOrigin ? <a className="iv-button iv-primary" href={approvalOrigin} target="_blank" rel="noopener noreferrer">Open reID to verify ↗</a> : null}
            </>
          )}
          <p className="iv-eyebrow">HOW YOU EARN</p>
          <ul className="iv-mcw-rules">
            {REFERRAL_RULES.map((rule) => <li key={rule}>{rule}</li>)}
          </ul>
        </Panel>
      ) : null}
      {data && (eligible || data.direct.length) ? <People title="Direct referrals" people={data.direct} empty="No one has joined with your link yet." /> : null}
      {data && (eligible || data.tier2.length) ? <People title="Second tier" people={data.tier2} empty="No second-tier referrals yet." /> : null}
      {showLedger ? (
        <Panel title="Commissions">
          <DataState label="Loading your commissions…" loading={ledger.isLoading} error={ledger.error} onRetry={() => void ledger.mutate()} empty={Boolean(ledger.data && !ledger.error && rows.length === 0)}>No commissions yet.</DataState>
          {rows.length ? (
            <div className="iv-table-scroll">
              <table className="iv-mcw-table iv-referral-ledger">
                <thead><tr><th>Date</th><th>Project</th><th>Level</th><th>Purchase</th><th>Status</th><th>Payout</th></tr></thead>
                <tbody>
                  {rows.map((row) => <CommissionRow key={row.id} row={row} onChoose={(choice) => setPending({ row, choice })} />)}
                </tbody>
              </table>
            </div>
          ) : null}
          {ledger.data && !ledger.error && (cursor || ledger.data.nextCursor) ? (
            <div className="iv-action-row">
              {cursor ? <button type="button" className="iv-button" onClick={() => setCursor(null)}>First page</button> : null}
              {ledger.data.nextCursor ? <button type="button" className="iv-button iv-primary" onClick={() => setCursor(ledger.data!.nextCursor)}>Older commissions →</button> : null}
            </div>
          ) : null}
        </Panel>
      ) : null}
      {pending ? (
        <ChoiceDialog
          row={pending.row}
          choice={pending.choice}
          onClose={() => setPending(null)}
          onSaved={(row) => {
            setSaved((current) => ({ ...current, [row.id]: row }));
            setPending(null);
            void ledger.mutate();
          }}
        />
      ) : null}
    </InvestorShell>
  );
}
