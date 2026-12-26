"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { ChainsResponse, MultichainPortfolioResponse, MultichainWalletResponse, TransactionResponse } from "@/lib/platform/api.generated";
import { ART } from "@/lib/blocks";
import { api, PlatformError } from "@/lib/platform/client";
import { safeApproval, units } from "@/lib/platform/money";
import { useActionFeedback } from "../ActionFeedback";
import { Blocks } from "../blocks/Blocks";
import { Go, Pixel } from "../blocks/Pixel";
import { Modal } from "./Modal";
import { amount, atomic } from "./networks";
import { usePlatform, useResource } from "./PlatformProvider";
import { ReidApprovalQr } from "./platform/ReidMobile";

export type Command = {
  type: "BUY" | "APPROVE_USDT" | "CLAIM";
  projectId: string;
  chainId: number;
  asset?: "USDT" | "NATIVE";
  quantity?: string;
  amountAtomic?: string;
  referralCode?: string;
};

const STATUS: Record<string, string> = {
  CREATED: "Ready for your review",
  SUBMITTING: "Sending to reID",
  AWAITING_APPROVAL: "Waiting for your approval in reID",
  BROADCAST: "Sent to the network",
  CONFIRMED: "Confirmed",
  INDEXED: "Confirmed and recorded",
  REJECTED: "Rejected in reID",
  FAILED: "Failed",
  EXPIRED: "Expired",
  RECONCILIATION_REQUIRED: "Being checked",
};
/** One plain sentence per end state that did not go through. */
const OUTCOME: Record<string, string> = {
  REJECTED: "Rejected: nothing was charged.",
  EXPIRED: "Expired: approvals time out after a few minutes. Start again for a fresh price.",
  FAILED: "Failed: the network did not complete this transaction. The network fee may have been used. Contact Support if you need help.",
};
const FINAL = ["CONFIRMED", "INDEXED", "REJECTED", "FAILED", "EXPIRED"];
const DONE = ["CONFIRMED", "INDEXED"];
const STILL_PROCESSING_MS = 120000;

type Step = { command: Command; intent: TransactionResponse | null; error: string; code?: string };
/** Where a review stands, so a review closed while waiting in reID can be reopened. */
export type ReviewProgress = { steps: Step[]; index: number };

const buying = (command: Command) => `Buy ${units(command.quantity, 0)} ${command.quantity === "1" ? "share" : "shares"}`;
function stepLabel(command: Command) {
  if (command.type === "APPROVE_USDT") return "USDT spending approval (step 1)";
  if (command.type === "CLAIM") return "Claim your earnings";
  return buying(command);
}

type ReviewProps = {
  command: Command;
  /** Where the transaction happens, in words. */
  network: string;
  /** The quoted total for a purchase, e.g. "100 USDT". */
  total?: string;
  /** How a purchase is paid, e.g. "USDT on BNB Smart Chain". */
  payWith?: string;
  resume?: ReviewProgress;
  /** Called with the review's progress when it is closed while still waiting in reID. */
  onClose: (progress?: ReviewProgress) => void;
};

/** The last look at a purchase or claim, then its approval in reID and what became of it. */
export function Review({ command, network, onClose, total, payWith, resume }: ReviewProps) {
  const { approvalOrigin } = usePlatform();
  const { notify } = useActionFeedback();
  const chains = useResource<ChainsResponse>("chains", 0);
  const wallet = useResource<MultichainWalletResponse>("multichain/wallet", 30000);
  const portfolio = useResource<MultichainPortfolioResponse>(command.type === "CLAIM" ? "multichain/portfolio" : null, 15000);
  const [steps, setSteps] = useState<Step[]>(resume?.steps ?? [{ command, intent: null, error: "" }]);
  const [index, setIndex] = useState(resume?.index ?? 0);
  const [busy, setBusy] = useState(false);
  // Nothing goes to reID until the investor has seen the summary and chosen "Send to reID".
  const [sent, setSent] = useState(Boolean(resume));
  const [confirmClose, setConfirmClose] = useState(false);
  const [slow, setSlow] = useState<string | null>(null);
  const keys = useRef(new Map<string, string>());
  const step = steps[index];
  const id = step?.intent?.id;
  const status = step?.intent?.status;
  const finished = steps.every(s => s.intent && DONE.includes(s.intent.status));
  const chain = chains.error ? undefined : chains.data?.chains.find(c => c.chainId === command.chainId);
  const coin = chain?.nativeSymbol;
  const balances = wallet.error ? undefined : wallet.data?.networks.find(n => n.chainId === command.chainId && n.status === "ok");
  const noFeeCoin = Boolean(balances && atomic(balances.native.balanceAtomic) && BigInt(balances.native.balanceAtomic) === 0n);
  const holding = command.type === "CLAIM" && !portfolio.error ? portfolio.data?.items.find(i => i.projectId === command.projectId)?.chains.find(c => c.chainId === command.chainId) : undefined;
  const purchase = command.type !== "CLAIM";
  const claimBlocked = !purchase && noFeeCoin;
  // Closing now would strand a request that reID is still waiting on.
  const pending = sent && !finished && !step?.error && (busy || (status !== undefined && !FINAL.includes(status)));
  // Only a request past CREATED can be picked up again (the reopened review polls it). While it is
  // still being prepared or submitted, closing passes no progress, so "Continue" is never offered
  // for a review that could not move on; Activity and the "already waiting" message cover it.
  const resumable = pending && !busy && status !== undefined && status !== "CREATED";
  const progress = (): ReviewProgress | undefined => (resumable ? { steps, index } : undefined);
  const processing = status === "BROADCAST" || status === "SUBMITTING";

  function update(i: number, patch: Partial<Step>) {
    setSteps(current => current.map((s, n) => (n === i ? { ...s, ...patch } : s)));
  }

  async function start(i: number, list: Step[], retry = false) {
    const item = list[i];
    const name = `${i}:${item.command.type}`;
    if (retry || !keys.current.has(name)) keys.current.set(name, crypto.randomUUID());
    setBusy(true);
    update(i, { error: "", code: undefined });
    try {
      const prepared = await api<TransactionResponse>("multichain/transactions", { method: "POST", body: item.command, idempotencyKey: keys.current.get(name)! });
      update(i, { intent: prepared });
      const submitted = prepared.status === "CREATED" ? await api<TransactionResponse>(`multichain/transactions/${prepared.id}/submit`, { method: "POST" }) : prepared;
      update(i, { intent: submitted });
    } catch (e) {
      if (e instanceof PlatformError && e.code === "MC_APPROVE_USDT" && item.command.type === "BUY" && item.command.amountAtomic && !list.some(s => s.command.type === "APPROVE_USDT")) {
        const allow: Step = { command: { type: "APPROVE_USDT", projectId: item.command.projectId, chainId: item.command.chainId, amountAtomic: item.command.amountAtomic }, intent: null, error: "" };
        const next = [...list.slice(0, i), allow, ...list.slice(i)];
        setSteps(next);
        setIndex(i);
        setBusy(false);
        await start(i, next);
        return;
      }
      update(i, { error: e instanceof Error ? e.message : "This couldn't be started. Try again.", code: e instanceof PlatformError ? e.code : undefined });
    } finally {
      setBusy(false);
    }
  }

  function send() {
    if (sent || claimBlocked) return;
    setSent(true);
    void start(0, steps);
  }

  function requestClose() {
    if (pending) setConfirmClose(true);
    else onClose();
  }

  // One question at a time: an answer handled twice would start the next step twice.
  const asking = useRef(false);
  // An answer that comes after the review was closed starts nothing. "Continue" asks again.
  const closed = useRef(false);
  useEffect(() => { closed.current = false; return () => { closed.current = true; }; }, []);
  useEffect(() => {
    if (!id || !status || FINAL.includes(status) || status === "CREATED") return;
    const timer = window.setInterval(async () => {
      if (asking.current) return;
      asking.current = true;
      try {
        const next = await api<TransactionResponse>(`multichain/transactions/${id}`);
        if (closed.current) return;
        update(index, { intent: next });
        if (next.status === status || !FINAL.includes(next.status)) return;
        if (DONE.includes(next.status)) {
          if (index + 1 < steps.length) {
            setIndex(index + 1);
            void start(index + 1, steps);
          } else notify(steps[index].command.type === "CLAIM" ? "Earnings claimed." : "Done. Your shares are in your wallet.", { kind: "success" });
        } else update(index, { error: OUTCOME[next.status] ?? "This didn't go through. Nothing more will happen with this request." });
      } catch {
        return;
      } finally {
        asking.current = false;
      }
    }, 4000);
    return () => window.clearInterval(timer);
  });

  // Processing that runs well past the usual minute says so, instead of waiting silently.
  useEffect(() => {
    if (!processing || !id) return;
    const key = `${id}:${status}`;
    const timer = window.setTimeout(() => setSlow(key), STILL_PROCESSING_MS);
    return () => window.clearTimeout(timer);
  }, [processing, id, status]);
  const stillProcessing = processing && slow === `${id}:${status}`;

  const title = command.type === "BUY" ? buying(command) : command.type === "APPROVE_USDT" ? "Approve USDT spending" : "Claim earnings";
  const url = step?.intent ? safeApproval(step.intent.approvalUrl, approvalOrigin) : null;
  const rows: [string, string][] = purchase
    ? [
        ...(command.quantity ? [["Shares", units(command.quantity, 0)] as [string, string]] : []),
        ["Pay with", payWith ?? (command.asset === "NATIVE" ? `${coin ?? "Fee coin"}${network ? ` on ${network}` : ""}` : `USDT${network ? ` on ${network}` : ""}`)],
        ...(command.referralCode ? [["Referral code", command.referralCode] as [string, string]] : []),
      ]
    : [["Network", network || "—"], ["Earnings to claim", holding ? amount(holding.claimableAtomic, holding.usdtDecimals, "USDT") : "—"]];
  const what = purchase ? "purchase" : "claim";
  const art = purchase ? ART.buy : ART.claim;

  return (
    <Modal title={title} onClose={requestClose} guarded={pending} onDismissed={() => onClose(progress())}>
      <div className="iv-review">
        <dl className="facts">
          {rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          {command.type === "BUY" ? <div className="iv-review__total"><dt>Total</dt><dd>{total ?? "—"}</dd></div> : null}
        </dl>
        <p className="fine">Network fee paid separately in {coin ?? "the network’s fee coin"}.</p>
      </div>
      <ol className="iv-steps">
        {steps.map((s, n) => {
          const state = s.intent && DONE.includes(s.intent.status) ? "done" : s.error ? "failed" : n === index ? "active" : "waiting";
          return (
            <li key={`${n}:${s.command.type}`} className={`is-${state}`}>
              <i aria-hidden="true">{state === "done" ? <Pixel icon="check" /> : n + 1}</i>
              <span>{stepLabel(s.command)}{state === "done" ? <small>Done</small> : state === "active" ? <small>{s.intent ? STATUS[s.intent.status] ?? "Being checked" : sent ? "Sending to reID" : "Ready for your review"}</small> : null}</span>
            </li>
          );
        })}
      </ol>
      {confirmClose && pending ? (
        <div className="iv-review__state" role="alert">
          <p>Your {what} is still waiting for approval in reID. You can come back to it from Activity.</p>
          <button type="button" className="btn btn--blue btn--wide" onClick={() => setConfirmClose(false)}>Keep waiting</button>
          <button type="button" className="btn btn--line btn--wide" onClick={() => onClose(progress())}>Close</button>
        </div>
      ) : !sent ? (
        <div className="iv-review__state">
          {claimBlocked ? <p className="note">You need a little {coin ?? "of the fee coin"} for the network fee. {chain ? <Link className="iv-text-link" href={`/invest/deposit?network=${chain.network}&asset=fee`}>Add {chain.nativeSymbol}</Link> : null}</p> : null}
          <button type="button" className="btn btn--blue btn--wide" disabled={claimBlocked} onClick={send}>Send to reID<Go /></button>
        </div>
      ) : finished ? (
        <div className="iv-review__state">
          <div className="connect__art"><Blocks id={purchase ? "buy" : "claim"} cells={art.cells} yaw={art.yaw} pitch={art.pitch} tone={i => (i < art.accent ? "ink" : "white")} /></div>
          <p role="status"><strong>{purchase ? `All done. Your shares are in your reID wallet on ${network}.` : "Your earnings are on their way to your wallet."}</strong></p>
          <Link className="btn btn--blue btn--wide" href={purchase ? "/invest/wallet" : "/invest/earnings"} onClick={() => onClose()}>{purchase ? "View my shares" : "View my earnings"}<Go /></Link>
          <div className="iv-review__pair">
            <Link className="btn btn--line" href="/invest/activity" onClick={() => onClose()}>Activity</Link>
            <button type="button" className="btn btn--line" onClick={() => onClose()}>Close</button>
          </div>
        </div>
      ) : step?.error ? (
        <div className="iv-review__state" role="alert">
          <p className="note">{step.error} {step.code?.startsWith("KYC_") ? <a className="iv-text-link" href={approvalOrigin} target="_blank" rel="noopener noreferrer">Verify in reID</a> : step.code === "MC_HNI_ONLY" || step.code === "MC_WHITELIST_ONLY" ? <Link className="iv-text-link" href="/invest/support">Contact support</Link> : step.code === "MC_PENDING" ? <Link className="iv-text-link" href="/invest/activity">Open Activity</Link> : null}</p>
          <button type="button" className="btn btn--blue btn--wide" disabled={busy} onClick={() => void start(index, steps, true)}>Try again</button>
        </div>
      ) : status === "AWAITING_APPROVAL" && url ? (
        <div className="iv-review__state iv-review__approve">
          <p><strong>Approve in your reID app or your browser.</strong> We sent the request to your reID app. Scan this code with the app, or continue in your browser and sign in with your email.</p>
          <a className="btn btn--blue btn--wide" href={url} target="_blank" rel="noopener noreferrer">Continue in your browser<Go /></a>
          <ReidApprovalQr url={url} />
        </div>
      ) : stillProcessing ? (
        <p role="status">Still processing. You can close this; the {what} stays in <Link className="iv-text-link" href="/invest/activity">Activity</Link>.</p>
      ) : status === "RECONCILIATION_REQUIRED" ? (
        <p role="status">Being checked: we are confirming this transaction with the network. It stays in Activity.</p>
      ) : (
        <p className="reid-status is-waiting" role="status">{processing ? "Processing. This usually takes under a minute." : busy || !status ? "Sending to reID…" : "Preparing the request for reID…"}</p>
      )}
      {step?.intent?.explorerUrl ? <p><a className="iv-text-link" href={step.intent.explorerUrl} target="_blank" rel="noopener noreferrer">View on block explorer ↗</a></p> : null}
    </Modal>
  );
}

export type ReviewRequest = Omit<ReviewProps, "onClose" | "resume"> & {
  /** Runs when the review is closed, whatever became of it. */
  after?: () => void;
};
export type Reviews = ReturnType<typeof useReview>;

/** Opens reviews one at a time, and remembers one that was closed while reID was still waiting. */
export function useReview() {
  const [request, setRequest] = useState<(ReviewRequest & { resume?: ReviewProgress }) | null>(null);
  const [waiting, setWaiting] = useState<(ReviewRequest & { resume: ReviewProgress }) | null>(null);
  return {
    open: (next: ReviewRequest) => setRequest(next),
    /** A purchase or claim that can be picked up where it was left. */
    waiting: waiting ? { what: waiting.command.type === "CLAIM" ? "Claim" : "Purchase", resume: () => { setRequest(waiting); setWaiting(null); } } : null,
    dialog: request ? (
      <Review command={request.command} network={request.network} total={request.total} payWith={request.payWith} resume={request.resume} onClose={progress => {
        setRequest(null);
        // Looking at another review does not end the wait for an earlier one.
        if (progress) setWaiting({ ...request, resume: progress });
        request.after?.();
      }} />
    ) : null,
  };
}
