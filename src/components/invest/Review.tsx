"use client";
import Link from "next/link";
import { useEffect, useEffectEvent, useRef, useState, type CSSProperties } from "react";
import type { ChainsResponse, MultichainPortfolioResponse, MultichainWalletResponse, TransactionResponse } from "@/lib/platform/api.generated";
import { ART } from "@/lib/blocks";
import { api, PlatformError } from "@/lib/platform/client";
import { digitsOf, safeApproval, units } from "@/lib/platform/money";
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
/** Where a review stands, so a review closed before its request was over can be reopened. */
export type ReviewProgress = { steps: Step[]; index: number };

/** What stopped a step: a refusal, or an end that is not a success. */
const problemOf = ({ intent, error }: Step) => error || (intent && OUTCOME[intent.status]) || "";
/** The platform sets the price when it prepares an order. True when that is more than the investor agreed to. */
function dearer({ command, intent }: Step) {
  const cost = intent?.review?.amountAtomic;
  return command.type === "BUY" && atomic(cost) && atomic(command.amountAtomic) && BigInt(cost) > BigInt(command.amountAtomic);
}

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
  /** What the total of a purchase is counted in. The amount is the one in the order, so what is shown is what is sent. */
  unit?: { symbol: string; decimals: number };
  /** How a purchase is paid, e.g. "USDT on BNB Smart Chain". */
  payWith?: string;
  resume?: ReviewProgress;
  /** Called with the review's progress when it is closed before its request is over. */
  onClose: (progress?: ReviewProgress) => void;
  /** Told when an order leaves for the platform and when its answer is there, also after the review was closed. */
  onSending?: (sending: boolean) => void;
};

/** The last look at a purchase or claim, then its approval in reID and what became of it. */
export function Review({ command, network, onClose, onSending, unit, payWith, resume }: ReviewProps) {
  const { approvalOrigin, user } = usePlatform();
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
  // One request at a time: a second tap can come before the button it hits is gone.
  const working = useRef(false);
  // One question at a time: an answer handled twice would start the next step twice.
  const asking = useRef(false);
  // Nothing new is started once the review is closed. "Continue" picks it up again.
  const closed = useRef(false);
  useEffect(() => { closed.current = false; return () => { closed.current = true; }; }, []);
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
  const problem = step ? problemOf(step) : "";
  // The platform has the request and reID does not: it costs more than the investor agreed to, or could not be handed over.
  const unsent = sent && !busy && !problem && status === "CREATED";
  // Closing now would strand a request that reID is still waiting on.
  const pending = sent && !finished && !problem && !unsent && (busy || (status !== undefined && !FINAL.includes(status)));
  // A request the platform has and that is not over can be picked up again: the reopened review asks about it, or offers
  // to send it. While it is still being prepared or submitted, closing passes no progress, so "Continue" is never offered
  // for a review that could not move on; Activity and the "already waiting" message cover it.
  const resumable = sent && !busy && status !== undefined && !FINAL.includes(status);
  const progress = (): ReviewProgress | undefined => (resumable ? { steps, index } : undefined);
  const processing = status === "BROADCAST" || status === "SUBMITTING";

  function update(i: number, patch: Partial<Step>) {
    setSteps(current => current.map((s, n) => (n === i ? { ...s, ...patch } : s)));
  }

  async function start(i: number, list: Step[]) {
    if (working.current) return;
    working.current = true;
    const item = list[i], name = `${i}:${item.command.type}`;
    // Asked again with the same key, the platform answers with the request it already has. So trying again after a lost
    // answer never buys twice. Only a request that is over needs a new key.
    const over = Boolean(item.intent && FINAL.includes(item.intent.status));
    if (over || !keys.current.has(name)) keys.current.set(name, crypto.randomUUID());
    let next: (() => void) | undefined;
    setBusy(true);
    if (purchase) onSending?.(true);
    update(i, { error: "", code: undefined, ...(over ? { intent: null } : {}) });
    try {
      // A request that was prepared but never sent is sent now. It already holds its shares, and a second one would be refused.
      const prepared = item.intent && !over ? item.intent : await api<TransactionResponse>("multichain/transactions", { method: "POST", body: item.command, idempotencyKey: keys.current.get(name)! });
      update(i, { intent: prepared });
      // The platform goes by whoever is signed in now, and that can have changed in another tab.
      if (prepared.walletAddress && prepared.walletAddress.toLowerCase() !== user.wallet.toLowerCase()) throw new Error("Another account is signed in now, so nothing was sent to reID. Reload this page to go on.");
      if (prepared.status === "CREATED" && dearer({ ...item, intent: prepared })) return;
      const answer = prepared.status === "CREATED" ? await api<TransactionResponse>(`multichain/transactions/${prepared.id}/submit`, { method: "POST" }) : prepared;
      update(i, { intent: answer });
      next = () => follow(i, list, answer);
    } catch (e) {
      const code = e instanceof PlatformError ? e.code : undefined;
      if (code === "MC_APPROVE_USDT" && item.command.type === "BUY" && item.command.amountAtomic && !closed.current && !list.some(s => s.command.type === "APPROVE_USDT")) {
        const allow: Step = { command: { type: "APPROVE_USDT", projectId: item.command.projectId, chainId: item.command.chainId, amountAtomic: item.command.amountAtomic }, intent: null, error: "" };
        const both = [...list.slice(0, i), allow, ...list.slice(i)];
        setSteps(both);
        next = () => void start(i, both);
      } else {
        // The platform has ended this request, so the next try asks for a new one at a fresh price.
        if (code === "MC_EXPIRED") keys.current.delete(name);
        update(i, { error: e instanceof Error ? e.message : "This couldn't be started. Try again.", code, ...(code === "MC_EXPIRED" ? { intent: null } : {}) });
      }
    } finally {
      working.current = false;
      setBusy(false);
      if (purchase) onSending?.(false);
    }
    next?.();
  }

  /** The platform has answered for step `i`. Once that step is done, the next one starts by itself. */
  function follow(i: number, list: Step[], answer: TransactionResponse) {
    if (closed.current || !DONE.includes(answer.status)) return;
    if (i + 1 < list.length) {
      setIndex(i + 1);
      void start(i + 1, list);
    } else notify(list[i].command.type === "CLAIM" ? "Earnings claimed." : "Done. Your shares are in your wallet.", { kind: "success", spoken: true });
  }

  /** Goes on with the step that stopped. */
  function goOn(list: Step[]) {
    if (working.current) return;
    setConfirmClose(false);
    setSteps(list);
    void start(index, list);
  }

  /** The same steps, once the investor agrees to what the prepared order costs now. */
  function agreed() {
    const amountAtomic = step.intent?.review?.amountAtomic;
    return amountAtomic && dearer(step) ? steps.map(s => (s === step ? { ...s, command: { ...s.command, amountAtomic } } : s)) : steps;
  }

  function send() {
    if (sent || claimBlocked) return;
    setSent(true);
    void start(0, steps);
  }

  function requestClose() {
    if (pending) setConfirmClose(true);
    else onClose(progress());
  }

  const ask = useEffectEvent(async () => {
    if (asking.current) return;
    asking.current = true;
    try {
      const answer = await api<TransactionResponse>(`multichain/transactions/${id}`);
      if (closed.current) return;
      update(index, { intent: answer });
      follow(index, steps, answer);
    } catch {
      return;
    } finally {
      asking.current = false;
    }
  });
  // A step that is done starts the next one by itself. If the page was left at that very moment, asking once more does it.
  const asks = status !== undefined && status !== "CREATED" && (!FINAL.includes(status) || (DONE.includes(status) && index + 1 < steps.length));
  // The rhythm does not depend on how often the page behind the review is drawn.
  useEffect(() => {
    if (!asks) return;
    const timer = window.setInterval(() => void ask(), 4000);
    return () => window.clearInterval(timer);
  }, [asks]);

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
  // A claim is for what was there when it was prepared. The balance itself is empty once the claim is through.
  const claimed = steps[0]?.intent?.review?.amountAtomic;
  const claim = holding ? amount(atomic(claimed) ? claimed : holding.claimableAtomic, holding.usdtDecimals, "USDT") : "—";
  const rows: [string, string][] = purchase
    ? [
        ...(command.quantity ? [["Shares", units(command.quantity, 0)] as [string, string]] : []),
        ["Pay with", payWith ?? (command.asset === "NATIVE" ? `${coin ?? "Fee coin"}${network ? ` on ${network}` : ""}` : `USDT${network ? ` on ${network}` : ""}`)],
        ...(command.referralCode ? [["Referral code", command.referralCode] as [string, string]] : []),
      ]
    : [["Network", network || "—"]];
  // What the platform prepared, and until then what the investor saw when choosing Buy.
  const order = steps.find(s => s.command.type === "BUY");
  const cost = order?.intent?.review?.amountAtomic ?? order?.command.amountAtomic;
  const total = unit && atomic(cost) ? `${digitsOf(unit.symbol, cost, unit.decimals)} ${unit.symbol}` : "—";
  const money: [string, string] | null = command.type === "BUY" ? ["Total", total] : command.type === "CLAIM" ? [finished ? "Earnings claimed" : "Earnings to claim", claim] : null;
  const what = purchase ? "purchase" : "claim";
  const art = purchase ? ART.buy : ART.claim;

  return (
    <Modal title={title} onClose={requestClose} guarded={pending} onDismissed={() => onClose(progress())}>
      <div className="iv-review">
        <dl className="facts">
          {rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          {money ? <div className="iv-review__total" style={{ "--n": money[1].length } as CSSProperties}><dt>{money[0]}</dt><dd>{money[1]}</dd></div> : null}
        </dl>
        <p className="fine">Network fee paid separately in {coin ?? "the network’s fee coin"}.</p>
      </div>
      <ol className="iv-steps">
        {steps.map((s, n) => {
          const state = s.intent && DONE.includes(s.intent.status) ? "done" : problemOf(s) ? "failed" : n === index ? "active" : "waiting";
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
          <p role="status"><strong>{purchase ? `All done. Your shares are in your reID wallet on ${network}.` : "Your earnings are on their way to your wallet."}</strong></p>
          <div className="connect__art"><Blocks id={purchase ? "buy" : "claim"} cells={art.cells} yaw={art.yaw} pitch={art.pitch} tone={i => (i < art.accent ? "ink" : "white")} /></div>
          <Link className="btn btn--blue btn--wide" href={purchase ? "/invest/wallet" : "/invest/earnings"} onClick={() => onClose()}>{purchase ? "View my shares" : "View my earnings"}<Go /></Link>
          <div className="iv-review__pair">
            <Link className="btn btn--line" href="/invest/activity" onClick={() => onClose()}>Activity</Link>
            <button type="button" className="btn btn--line" onClick={() => onClose()}>Close</button>
          </div>
        </div>
      ) : problem ? (
        <div className="iv-review__state" role="alert">
          <p className="note">{problem} {step.code?.startsWith("KYC_") ? <a className="iv-text-link" href={approvalOrigin} target="_blank" rel="noopener noreferrer">Verify in reID</a> : step.code === "MC_HNI_ONLY" || step.code === "MC_WHITELIST_ONLY" ? <Link className="iv-text-link" href="/invest/support">Contact support</Link> : step.code === "MC_PENDING" ? <Link className="iv-text-link" href="/invest/activity">Open Activity</Link> : null}</p>
          <button type="button" className="btn btn--blue btn--wide" disabled={busy} onClick={() => goOn(steps)}>Try again</button>
        </div>
      ) : unsent ? (
        <div className="iv-review__state" role="alert">
          <p className="note">{dearer(step) ? `The price has gone up since you chose Buy. This order now costs ${total}. ` : null}Nothing has been sent to reID yet.</p>
          <button type="button" className="btn btn--blue btn--wide" onClick={() => goOn(agreed())}>Send to reID<Go /></button>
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

export type ReviewRequest = Omit<ReviewProps, "onClose" | "onSending" | "resume"> & {
  /** Runs when the review is closed, whatever became of it. */
  after?: () => void;
};
export type Reviews = ReturnType<typeof useReview>;

/** Opens reviews one at a time, and remembers one that was closed before its request was over. */
export function useReview() {
  const [request, setRequest] = useState<(ReviewRequest & { resume?: ReviewProgress }) | null>(null);
  const [waiting, setWaiting] = useState<(ReviewRequest & { resume: ReviewProgress }) | null>(null);
  // Orders without an answer yet. One can outlive its review.
  const [sending, setSending] = useState(0);
  return {
    /** Ignored while a review is open, so what is on screen is always what gets sent. */
    open: (next: ReviewRequest) => setRequest(current => current ?? next),
    /** A purchase or claim that can be picked up where it was left. */
    waiting: waiting ? { what: waiting.command.type === "CLAIM" ? "Claim" : "Purchase", resume: () => { if (request) return; setRequest(waiting); setWaiting(null); } } : null,
    /** A closed review's order is still on its way to the platform. Buying again before it has arrived could buy twice. */
    sending: sending > 0 && !request,
    dialog: request ? (
      <Review command={request.command} network={request.network} unit={request.unit} payWith={request.payWith} resume={request.resume} onSending={on => setSending(count => count + (on ? 1 : -1))} onClose={progress => {
        setRequest(null);
        // Looking at another review does not end the wait for an earlier one.
        if (progress) setWaiting({ ...request, resume: progress });
        request.after?.();
      }} />
    ) : null,
  };
}
