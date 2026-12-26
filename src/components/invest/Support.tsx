"use client";
import Link from "next/link";
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import useSWR, { useSWRConfig } from "swr";
import type { Cell } from "@/lib/blocks";
import { day, time } from "@/lib/format";
import type { TicketPage, TicketResponse } from "@/lib/platform/api.generated";
import { api } from "@/lib/platform/client";
import { messageId, privateAttachmentPath, readPrivateAttachments, validatePrivateImage, type PendingAttachment, type PrivateAttachment } from "@/lib/platform/support-attachments";
import { useSupportHistory, useSupportRequestKey } from "@/lib/use-support-history";
import { useActionError, useActionFeedback, useFeedbackMessage } from "../ActionFeedback";
import { Blocks } from "../blocks/Blocks";
import { Go, Pixel } from "../blocks/Pixel";
import { DataState, PageHead, Panel, Tag } from "./InvestorUI";
import { Modal } from "./Modal";
import { usePlatform, useResource } from "./PlatformProvider";

type TicketMessage = NonNullable<TicketResponse["messages"]>[number];

const TICKET_STATUS: Record<string, string> = { OPEN: "Open", IN_PROGRESS: "In progress", RESOLVED: "Resolved", CLOSED: "Closed" };
const isDone = (status: string) => status === "RESOLVED" || status === "CLOSED";
// The backend needs a message body; an image sent on its own carries this line.
const IMAGE_ONLY_REPLY = "Image attached";
const IMAGES_UNAVAILABLE = "Private images could not be loaded. Refresh this conversation.";

const pageOf = (path: string, cursor: string | null) => (cursor ? `${path}?cursor=${encodeURIComponent(cursor)}` : path);

/** A status this app does not know yet is shown in its own words. */
function StatusTag({ status }: { status: string }) {
  const words = status.replaceAll("_", " ").toLowerCase();
  return <Tag tone={isDone(status) ? "neutral" : "blue"}>{TICKET_STATUS[status] ?? words.charAt(0).toUpperCase() + words.slice(1)}</Tag>;
}

/** A private image, small. It opens the way it always has, and its name takes over when the picture cannot be shown. */
function PrivateImage({ href, name }: { href: string; name: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <a className={failed ? "iv-text-link" : "iv-shot"} href={href} download rel="nofollow">
      {/* eslint-disable-next-line @next/next/no-img-element -- A private image comes straight from the signed-in route, never through the image optimizer. */}
      {failed ? name : <img src={href} alt={name} loading="lazy" onError={() => setFailed(true)} />}
    </a>
  );
}

function Line({ message, mine, files }: { message: TicketMessage; mine: boolean; files: readonly PrivateAttachment[] }) {
  return (
    <li className={mine ? "iv-line iv-line--mine" : "iv-line"}>
      <small>{mine ? "You" : "reSystem Support"} · <time dateTime={message.createdAt}>{day(message.createdAt)}, {time(message.createdAt)}</time></small>
      <p>{message.body}</p>
      {files.length ? (
        <div className="iv-line__images">
          {files.map(file => file.deletedAt
            ? <small key={file.id}>Image removed</small>
            : <PrivateImage key={file.id} href={`/api/platform/${privateAttachmentPath(file.ticketId)}/attachments/${file.id}/content`} name={file.filename || "Private image.webp"} />)}
        </div>
      ) : null}
    </li>
  );
}

/**
 * The idempotency keys of replies, one per ticket. A key stays until its reply is known to be saved, also while
 * another ticket is open, so the same words sent again after an unclear answer are still one message.
 */
function useReplyKeys() {
  const sent = useRef(new Map<string, { text: string; key: string }>());
  return {
    key(ticket: string, text: string) {
      const last = sent.current.get(ticket);
      if (last?.text === text) return last.key;
      const key = crypto.randomUUID();
      sent.current.set(ticket, { text, key });
      return key;
    },
    clear(ticket: string, text: string) { if (sent.current.get(ticket)?.text === text) sent.current.delete(ticket); },
  };
}

type ConversationProps = {
  id: string;
  /** What the list already says about this ticket, for the heading while the rest is read. */
  known?: TicketResponse;
  /** The list failed as well and says so, with a Retry for both. One failure is told once. */
  told: boolean;
  keys: ReturnType<typeof useReplyKeys>;
  /** Keeps this ticket open, also when a newer one takes the first place in the list. */
  keep: () => void;
  refreshList: () => Promise<unknown>;
};
/**
 * One ticket. Each ticket gets its own instance, so a draft, an error or a late answer
 * can never end up in the conversation that is opened next.
 */
function Conversation({ id, known, told, keys, keep, refreshList }: ConversationProps) {
  const { user, live, notify } = usePlatform();
  const path = `support/${id}`;
  const ticket = useResource<TicketResponse>(path, 15000);
  const images = useSWR(live ? [user.id, `${path}/attachments:all`] : null, () => readPrivateAttachments(id, api), { refreshInterval: 15000, shouldRetryOnError: false });
  const history = useSupportHistory(`${user.id}:${id}`, ticket.error ? undefined : ticket.data, before => api<TicketResponse>(`${path}?before=${encodeURIComponent(before)}`));
  const [reply, setReply] = useState("");
  const [image, setImage] = useState<PendingAttachment | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useActionError();
  const pending = useRef(false);
  const picker = useRef<HTMLInputElement>(null);
  const field = useId();
  // Whether this conversation is still in front of the investor. An answer that comes later is not announced.
  const shown = useRef(false);
  useEffect(() => { shown.current = true; return () => { shown.current = false; }; }, []);
  const imagesFailed = Boolean(images.error) && !ticket.error;
  const failure = history.error || (imagesFailed ? IMAGES_UNAVAILABLE : "");
  useFeedbackMessage(failure);
  // What went wrong here is no longer announced once another ticket is open.
  const { clear } = useActionFeedback();
  useEffect(() => () => clear(error), [clear, error]);
  useEffect(() => () => clear(failure), [clear, failure]);

  async function respond(event: FormEvent) {
    event.preventDefault();
    if ((!reply.trim() && !image) || pending.current) return;
    const text = reply.trim() || IMAGE_ONLY_REPLY;
    let saved = image?.messageId;
    pending.current = true; setBusy(true); setError("");
    try {
      if (!saved) {
        const message = await api(`${path}/messages`, { method: "POST", body: { body: text }, idempotencyKey: keys.key(id, text) });
        if (image) { saved = messageId(message); setImage({ ...image, messageId: saved }); }
      }
      if (image && saved) {
        const form = new FormData(); form.append("file", image.file);
        await api(`${privateAttachmentPath(id)}/messages/${saved}/attachments`, { method: "POST", body: form, idempotencyKey: image.key });
      }
      // The draft goes together with its key, also when the page has been left: sent text that stays behind could be sent twice.
      keys.clear(id, text); setReply(""); setImage(null);
      if (shown.current) notify("Your reply was saved.", { kind: "success" });
      // Explicit reads propagate failures; ordinary SWR revalidation may resolve
      // stale data even when its GET failed. Never turn a refresh into a retry of the write.
      const refreshed = await Promise.allSettled([
        ticket.mutate(api<TicketResponse>(path), { revalidate: false, throwOnError: true }),
        refreshList(),
        images.mutate(readPrivateAttachments(id, api), { revalidate: false, throwOnError: true }),
      ]);
      if (shown.current && refreshed.some(result => result.status === "rejected")) notify("Your reply was saved, but the conversation could not fully refresh. Refresh to see the latest messages and images; do not send the reply again.");
    } catch (cause) {
      if (shown.current) setError(saved && image ? "Your reply is saved. The private image upload could not be confirmed. Retry Send with the same image to check or finish its upload without sending another reply." : (cause as Error).message);
    } finally { pending.current = false; setBusy(false); }
  }
  function attach(file: File | undefined) {
    if (!file) return;
    try { validatePrivateImage(file); setImage({ file, key: crypto.randomUUID(), messageId: image?.messageId }); setError(""); keep(); }
    catch (cause) { setError((cause as Error).message); }
  }

  if (told && ticket.error) return null;
  const head = ticket.data ?? known;
  const done = Boolean(ticket.data && isDone(ticket.data.status));
  return (
    <>
      <header className="iv-talk__head">
        <p>{head ? "Your support ticket" : "We’re here to help"}</p>
        {head ? <StatusTag status={head.status} /> : null}
        <h2>{head?.subject ?? "Your conversation"}</h2>
      </header>
      <DataState label="Loading this conversation…" loading={ticket.isLoading} error={ticket.error} onRetry={() => { void ticket.mutate(); void images.mutate(); }} />
      {history.hasOlder ? <button type="button" className="chip iv-talk__older" disabled={history.busy} onClick={() => void history.loadOlder()}>{history.busy ? "Loading…" : "Load older messages"}</button> : null}
      {history.error ? <p className="iv-form-error">{history.error}</p> : null}
      {!ticket.error && history.messages.length ? (
        <ol className="iv-lines">
          {history.messages.map(message => <Line key={message.id} message={message} mine={message.authorId === user.id} files={images.error ? [] : images.data?.filter(file => file.messageId === message.id) ?? []} />)}
        </ol>
      ) : !ticket.isLoading && !ticket.error ? <div className="iv-talk__start"><strong>Start the conversation</strong><p>Send a message below to continue this ticket.</p></div> : null}
      {error ? <p className="iv-form-error">{error}</p>
        : imagesFailed ? <div className="iv-form-error"><p>{IMAGES_UNAVAILABLE}</p><button type="button" className="chip" onClick={() => void images.mutate()}>Retry</button></div> : null}
      {ticket.data && !ticket.error ? (
        <form className="iv-write" onSubmit={respond}>
          <label className={done ? undefined : "sr-only"} htmlFor={field}>{done ? "Reply to reopen this ticket" : "Your reply"}</label>
          <textarea className="iv-textarea" id={field} aria-describedby={`${field}-privacy`} rows={2} placeholder="Write your reply…" minLength={1} maxLength={5000} required={!image} disabled={busy || Boolean(image?.messageId)} value={reply} onChange={event => { setReply(event.target.value); keep(); }} />
          <input ref={picker} type="file" accept="image/png,image/jpeg,image/webp" hidden aria-label="Choose private support image" onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; attach(file); }} />
          {image ? <p className="iv-write__image"><span>Image: {image.file.name}</span> <button type="button" className="iv-text-link" disabled={busy} onClick={() => setImage(null)}>Remove</button></p> : null}
          <button type="button" className="cell" aria-label={image ? `Private image selected: ${image.file.name}` : "Attach private image"} title={image ? `${image.file.name} · private to this ticket` : "Attach a private PNG, JPEG or WebP image, up to 3 MB"} aria-pressed={Boolean(image)} disabled={busy} onClick={() => picker.current?.click()}><Pixel icon="plus" /></button>
          <p className="fine" id={`${field}-privacy`}>Keep passwords, recovery phrases and private keys out of messages. Images stay private to this ticket.</p>
          <button className="btn btn--ink" disabled={busy || (!reply.trim() && !image)} aria-busy={busy}>{busy ? "Saving…" : "Send"}</button>
        </form>
      ) : null}
    </>
  );
}

/** The form for a new ticket. What was typed stays when it is closed, and when saving it fails. */
function useNewTicket(onSaved: (id: string) => Promise<unknown>) {
  const { notify } = usePlatform();
  const [open, setOpen] = useState(false);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useActionError();
  const request = useSupportRequestKey();
  const pending = useRef(false);
  const ready = subject.trim().length >= 3 && body.trim().length >= 5;
  async function create(event: FormEvent) {
    event.preventDefault();
    if (pending.current || !ready) return;
    const ticket = { subject: subject.trim(), body: body.trim() };
    pending.current = true; setBusy(true); setError("");
    try {
      const saved = await api<TicketResponse>("support", { method: "POST", body: ticket, idempotencyKey: request.key([ticket.subject, ticket.body]) });
      request.clear(); setOpen(false); setSubject(""); setBody("");
      notify("Support request saved.", { kind: "success" });
      await onSaved(saved.id).catch(() => notify("Your support request was saved, but the ticket list could not refresh. Refresh the page to see it; do not create it again."));
    } catch (cause) { setError((cause as Error).message); }
    finally { pending.current = false; setBusy(false); }
  }
  const form = open ? (
    <Modal title="New ticket" onClose={() => setOpen(false)}>
      <form className="iv-ask" onSubmit={create}>
        <label className="iv-field">Subject<input className="iv-input" minLength={3} maxLength={200} required value={subject} onChange={event => setSubject(event.target.value)} /></label>
        <label className="iv-field">How can we help?<textarea className="iv-textarea" rows={6} minLength={5} maxLength={5000} required value={body} onChange={event => setBody(event.target.value)} /></label>
        <p className="fine">Keep passwords, recovery phrases and private keys out of messages.</p>
        {error ? <p className="iv-form-error">{error}</p> : null}
        <button className="btn btn--ink btn--wide" disabled={busy || !ready} aria-busy={busy}>{busy ? "Saving…" : "Create ticket"}</button>
      </form>
    </Modal>
  ) : null;
  return { form, start: () => { setOpen(true); setError(""); } };
}

/** The questions the team is asked most. Each answer opens on its own. */
function Answers() {
  const { approvalOrigin } = usePlatform();
  const go = (href: string, label: string) => <Link className="iv-text-link" href={href}>{label}</Link>;
  const reid = approvalOrigin ? <a className="iv-text-link" href={approvalOrigin} target="_blank" rel="noopener noreferrer">reID</a> : "reID";
  const answers: [string, ReactNode][] = [
    ["How do I start investing?", <>{go("/invest/deposit", "Deposit")} USDT and a little fee coin (TRX / BNB / ETH) to your reID wallet on BNB Smart Chain, Ethereum or TRON. Choose a published project in {go("/invest/explore", "Explore")}, pick the network, select whole shares and review the exact cost. Approve the request in reID, then follow confirmation in {go("/invest/activity", "Activity")}. A deposit alone does not buy shares.</>],
    ["Why do I need a fee coin when paying with USDT?", <>Network fees are paid in each network’s own fee coin: BNB on BNB Smart Chain, ETH on Ethereum and TRX on TRON. A USDT purchase may need a USDT spending approval first, followed by a separate purchase approval. Review each request in reID. {go("/invest/deposit?asset=fee", "Deposit a fee coin")}</>],
    ["How are my earnings calculated?", <>Each project revenue deposit is shared across investor-held shares at that time. Earnings already allocated to you stay yours after a transfer or sale. See them in {go("/invest/earnings", "My earnings")}.</>],
    ["Is there a lock period?", "Your shares are transferable. The resale marketplace for BNB Smart Chain, Ethereum and TRON is coming soon; there is no automatic buyback."],
    ["How do I withdraw?", <>Your funds stay in your own reID wallet. Open {reid} to send USDT or a fee coin (TRX / BNB / ETH) to another address, and keep a little fee coin for the network fee. Transfers are not listed in this app: check them in reID, or with the Explorer link for each network on {go("/invest/wallet", "Wallet")}.</>],
  ];
  return (
    <section className="faq">
      <div className="wrap faq__grid">
        <h2 className="title">Popular answers</h2>
        <div>{answers.map(([question, answer]) => <details key={question}><summary>{question}<Pixel icon="plus" /></summary><p>{answer}</p></details>)}</div>
      </div>
    </section>
  );
}

// A speech bubble stands for a conversation that has not started yet. Its three dots come first in the list, in ink.
const BUBBLE = ["#########", "#########", "##o#o#o##", "#########", "#########", "..##.....", "..#......"];
const bubble = (mark: string) => BUBBLE.flatMap((row, y) => [...row].flatMap((c, x): Cell[] => (c === mark ? [[x, 6 - y, 0], [x, 6 - y, 1]] : [])));
const TALK = [...bubble("o"), ...bubble("#")];

/** On a phone the conversation sits below the ticket list, so it is brought into view when a ticket is chosen. */
function showConversation(talk: HTMLElement | null, behavior: "instant" | "smooth") {
  if (!window.matchMedia?.("(max-width: 767px)").matches) return;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  talk?.scrollIntoView?.({ behavior: reduce ? "auto" : behavior, block: "start" });
}

export function InvestorSupport({ initialTicket }: { initialTicket?: string }) {
  const { user, live } = usePlatform();
  const { mutate } = useSWRConfig();
  const [cursor, setCursor] = useState<string | null>(null);
  const [selected, setSelected] = useState(initialTicket || "");
  const list = pageOf("support", cursor);
  const tickets = useResource<TicketPage>(list);
  const items = tickets.error ? undefined : tickets.data?.items;
  const next = tickets.error ? null : tickets.data?.nextCursor;
  const ticketId = selected || tickets.data?.items[0]?.id;
  const keys = useReplyKeys();
  const conversation = useRef<HTMLDivElement>(null);
  // Written under the name of the page that was read: another page of the list may be open when the answer arrives.
  const refreshList = () => mutate([user.id, list], api<TicketPage>(list), { revalidate: false, throwOnError: true });
  const newTicket = useNewTicket(id => { setSelected(id); return refreshList(); });
  const retry = () => {
    void tickets.mutate();
    if (ticketId) for (const path of [`support/${ticketId}`, `support/${ticketId}/attachments:all`]) void mutate([user.id, path]);
  };
  // A link to one ticket, as in an e-mail, opens at its conversation. The list above it has its height only once it is read.
  const listed = Boolean(tickets.data || tickets.error);
  const arrived = useRef(false);
  useEffect(() => {
    if (!initialTicket || !listed || arrived.current) return;
    arrived.current = true;
    showConversation(conversation.current, "instant");
  }, [initialTicket, listed]);
  function choose(id: string) {
    setSelected(id);
    showConversation(conversation.current, "smooth");
  }
  return (
    <main className="iv-page iv-support">
      <PageHead title="Support" subtitle="Tickets, answers and help from the reSystem team">
        <button type="button" className="btn btn--ink" disabled={!live} onClick={newTicket.start}>New ticket<Go /></button>
      </PageHead>
      <div className="iv-content">
        <div className="iv-desk">
          <Panel title="Your tickets" className="iv-inbox">
            <DataState label="Loading your tickets…" loading={tickets.isLoading} error={tickets.error} onRetry={retry} />
            {items?.length ? (
              <ul>
                {items.map(ticket => (
                  <li key={ticket.id}>
                    <button type="button" aria-pressed={ticket.id === ticketId} onClick={() => choose(ticket.id)}>
                      <strong>{ticket.subject}</strong>{" "}
                      {ticket.messages?.at(-1) ? <><span className="iv-inbox__last">{ticket.messages.at(-1)!.body}</span>{" "}</> : null}
                      <StatusTag status={ticket.status} /> <time dateTime={ticket.updatedAt}>{day(ticket.updatedAt)}</time>
                    </button>
                  </li>
                ))}
              </ul>
            ) : items ? (
              <div className="iv-none">
                <div className="iv-none__art"><Blocks id="talk" cells={TALK} yaw={32} pitch={18} tone={i => (i < 6 ? "ink" : "white")} /></div>
                <div className="iv-nothing"><strong>No tickets yet.</strong><p>Start a conversation when you need a hand.</p></div>
              </div>
            ) : null}
            {cursor || next ? (
              <div className="iv-action-row">
                {cursor ? <button type="button" className="btn btn--line btn--small" onClick={() => setCursor(null)}>First page</button> : null}
                {next ? <button type="button" className="btn btn--line btn--small" onClick={() => setCursor(next)}>Next page</button> : null}
              </div>
            ) : null}
          </Panel>
          {live && ticketId ? (
            <div className="iv-talk" ref={conversation}>
              <Conversation key={ticketId} id={ticketId} known={items?.find(ticket => ticket.id === ticketId)} told={Boolean(tickets.error)} keys={keys} keep={() => setSelected(ticketId)} refreshList={refreshList} />
            </div>
          ) : null}
        </div>
      </div>
      <Answers />
      {newTicket.form}
    </main>
  );
}
