"use client";
import { useActionError, useFeedbackMessage } from "../ActionFeedback";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import useSWR, { useSWRConfig } from "swr";
import { useSupportHistory, useSupportRequestKey } from "@/lib/use-support-history";
import { Paperclip } from "lucide-react";
import type { TicketPage, TicketResponse, NotificationPage, PreferenceDto, EmailNotificationsResponse, EmailPreferenceDto } from "@/lib/platform/api.generated";
import { api } from "@/lib/platform/client";
import { messageId, privateAttachmentPath, readPrivateAttachments, validatePrivateImage, type PendingAttachment } from "@/lib/platform/support-attachments";
import { usePlatform, useResource } from "./PlatformProvider";
import { DataState, Initials, InvestorShell, Modal, Panel, Tag } from "./InvestorUI";
import { notificationLink } from "@/lib/platform/notification-links";
import Link from "next/link";
import "./ActivitySupport.css";
function cursorPath(path: string, cursor: string | null) { return `${path}${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`; }
const TICKET_STATUS: Record<string, string> = { OPEN: "Open", IN_PROGRESS: "In progress", RESOLVED: "Resolved", CLOSED: "Closed" };
function ticketStatus(status: string) { const words = status.replaceAll("_", " ").toLowerCase(); return TICKET_STATUS[status] ?? words.charAt(0).toUpperCase() + words.slice(1); }
// The backend needs a message body; an image sent on its own carries this line.
const IMAGE_ONLY_REPLY = "Image attached";
function PageButtons({ cursor, next, change }: { cursor: string | null; next?: string | null; change: (cursor: string | null) => void }) { return <div className="iv-action-row">{cursor ? <button className="iv-button" onClick={() => change(null)}>First page</button> : null}{next ? <button className="iv-button iv-primary" onClick={() => change(next)}>Next page</button> : null}</div>; }
export function InvestorSupport({ initialTicket }: { initialTicket?: string }) {
  const { user, live, notify, approvalOrigin } = usePlatform(); const [cursor, setCursor] = useState<string | null>(null); const tickets = useResource<TicketPage>(cursorPath("support", cursor)); const [selected, setSelected] = useState(initialTicket || ""); const ticketId = selected || tickets.data?.items[0]?.id;
  const activeTicket = useRef<string | undefined>(ticketId); const requestPending = useRef(false); const layout = useRef<HTMLDivElement>(null);
  // On a phone the conversation sits below the ticket list; bring it into view when a ticket is chosen.
  function showConversation() {
    if (!window.matchMedia?.("(max-width: 767px)").matches) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    layout.current?.querySelector<HTMLElement>(".iv-conversation")?.scrollIntoView?.({ behavior: reduce ? "auto" : "smooth", block: "start" });
  }
  useEffect(() => { activeTicket.current = ticketId; return () => { activeTicket.current = undefined; }; }, [ticketId]);
  const attachments = useSWR(live && ticketId ? [user.id, `support/${ticketId}/attachments:all`] : null, () => readPrivateAttachments(ticketId!, api), { refreshInterval: 15000, shouldRetryOnError: false });
  const [attachment, setAttachment] = useState<PendingAttachment | null>(null); const fileInput = useRef<HTMLInputElement>(null);
  const ticket = useResource<TicketResponse>(ticketId ? `support/${ticketId}` : null, 15000); const [create, setCreate] = useState(false); const [subject, setSubject] = useState(""); const [body, setBody] = useState(""); const [reply, setReply] = useState(""); const [busy, setBusy] = useState(false); const [error, setError] = useActionError();
  const createKey = useSupportRequestKey(); const replyKey = useSupportRequestKey();
  const conversation = useSupportHistory(`${user.id}:${ticketId}`, ticket.error ? undefined : ticket.data, before => api<TicketResponse>(`support/${ticketId}?before=${encodeURIComponent(before)}`));
  async function newTicket(e: FormEvent) { e.preventDefault(); if (requestPending.current || subject.trim().length < 3 || body.trim().length < 5) return; requestPending.current = true; setBusy(true); setError(""); try { const result = await api<TicketResponse>("support", { method: "POST", body: { subject: subject.trim(), body: body.trim() }, idempotencyKey: createKey.key([subject.trim(), body.trim()]) }); createKey.clear(); setSelected(result.id); setReply(""); setAttachment(null); setCreate(false); setSubject(""); setBody(""); notify("Support request saved.", { kind: "success" }); await tickets.mutate(api<TicketPage>(cursorPath("support", cursor)), { revalidate: false, throwOnError: true }).catch(() => { notify("Your support request was saved, but the ticket list could not refresh. Refresh the page to see it; do not create it again."); }); } catch (e) { setError((e as Error).message); } finally { requestPending.current = false; setBusy(false); } }
  async function respond(e: FormEvent) {
    e.preventDefault();
    if (!ticketId || (!reply.trim() && !attachment) || requestPending.current) return;
    const submittedTicket = ticketId, selectedImage = attachment, text = reply.trim() || IMAGE_ONLY_REPLY;
    let savedMessage = selectedImage?.messageId;
    requestPending.current = true; setBusy(true); setError("");
    try {
      if (!savedMessage) {
        const saved = await api(`support/${submittedTicket}/messages`, { method: "POST", body: { body: text }, idempotencyKey: replyKey.key([submittedTicket, text]) });
        if (selectedImage) { savedMessage = messageId(saved); if (activeTicket.current === submittedTicket) setAttachment({ ...selectedImage, messageId: savedMessage }); }
      }
      if (selectedImage && savedMessage) {
        const form = new FormData(); form.append("file", selectedImage.file);
        await api(`${privateAttachmentPath(submittedTicket)}/messages/${savedMessage}/attachments`, { method: "POST", body: form, idempotencyKey: selectedImage.key });
      }
      replyKey.clear();
      if (activeTicket.current === submittedTicket) { setReply(""); setAttachment(null); notify("Your reply was saved.", { kind: "success" }); }
      // Explicit reads propagate failures; ordinary SWR revalidation may resolve
      // stale data even when its GET failed. Never turn a refresh into a retry of the write.
      const refreshed = await Promise.allSettled([
        ticket.mutate(api<TicketResponse>(`support/${submittedTicket}`), { revalidate: false, throwOnError: true }),
        tickets.mutate(api<TicketPage>(cursorPath("support", cursor)), { revalidate: false, throwOnError: true }),
        attachments.mutate(readPrivateAttachments(submittedTicket, api), { revalidate: false, throwOnError: true }),
      ]);
      if (activeTicket.current === submittedTicket && refreshed.some(result => result.status === "rejected")) {
        notify("Your reply was saved, but the conversation could not fully refresh. Refresh to see the latest messages and images; do not send the reply again.");
      }
    } catch (e) {
      if (activeTicket.current === submittedTicket) setError(savedMessage && selectedImage ? "Your reply is saved. The private image upload could not be confirmed. Retry Send with the same image to check or finish its upload without sending another reply." : (e as Error).message);
    } finally { requestPending.current = false; setBusy(false); }
  }
  useFeedbackMessage(conversation.error || (attachments.error ? "Private images could not be loaded. Refresh this conversation." : ""));
  const initials = user.name.split(/\s+/).filter(Boolean).slice(0, 2).map(name => name[0]).join("").toUpperCase();
  const reid = (label: string) => approvalOrigin ? <a className="iv-text-link" href={approvalOrigin} target="_blank" rel="noopener noreferrer">{label}</a> : label;
  const go = (href: string, label: string) => <Link className="iv-text-link" href={href}>{label}</Link>;
  const answers: [string, ReactNode][] = [
    ["How do I start investing?", <>{go("/invest/deposit", "Deposit")} USDT and a little fee coin (TRX / BNB / ETH) to your reID wallet on BNB Smart Chain, Ethereum or TRON. Choose a published project in {go("/invest/explore", "Explore")}, pick the network, select whole shares and review the exact cost. Approve the request in reID, then follow confirmation in {go("/invest/activity", "Activity")}. A deposit alone does not buy shares.</>],
    ["Why do I need a fee coin when paying with USDT?", <>Network fees are paid in each network’s own fee coin: BNB on BNB Smart Chain, ETH on Ethereum and TRX on TRON. A USDT purchase may need a USDT spending approval first, followed by a separate purchase approval. Review each request in reID. {go("/invest/deposit?asset=fee", "Deposit a fee coin")}</>],
    ["How are my earnings calculated?", <>Each project revenue deposit is shared across investor-held shares at that time. Earnings already allocated to you stay yours after a transfer or sale. See them in {go("/invest/earnings", "My earnings")}.</>],
    ["Is there a lock period?", "Your shares are transferable. The resale marketplace for BNB Smart Chain, Ethereum and TRON is coming soon; there is no automatic buyback."],
    ["How do I withdraw?", <>Your funds stay in your own reID wallet. Open {reid("reID")} to send USDT or a fee coin (TRX / BNB / ETH) to another address, and keep a little fee coin for the network fee. Transfers are not listed in this app: check them in reID, or with the Explorer link for each network on {go("/invest/wallet", "Wallet")}.</>],
  ];
  return <InvestorShell page="support" title="Support" subtitle="Tickets, answers and help from the reSystem team">
    <div className="iv-support-layout iv-support-restored" ref={layout}><aside>
      <Panel className="iv-ticket-list"><div className="iv-panel-toolbar"><h2>Your tickets</h2><button className="iv-button iv-dark iv-small" disabled={!live} onClick={() => { setCreate(true); setError(""); }}>New ticket</button></div><DataState label="Loading your tickets…" loading={tickets.isLoading} error={tickets.error} empty={Boolean(tickets.data && tickets.data.items.length === 0)} onRetry={() => void tickets.mutate()}>No tickets yet. Start a conversation when you need a hand.</DataState>{!tickets.error ? tickets.data?.items.map(t => <button className={`iv-ticket ${t.id === ticketId ? "iv-ticket-active" : ""}`} key={t.id} aria-pressed={t.id === ticketId} onClick={() => { activeTicket.current = t.id; setSelected(t.id); setReply(""); setAttachment(null); setError(""); showConversation(); }}><span><time dateTime={t.updatedAt}>{new Date(t.updatedAt).toLocaleDateString()}</time><Tag tone={t.status === "CLOSED" || t.status === "RESOLVED" ? "neutral" : "blue"}>{ticketStatus(t.status)}</Tag></span><strong>{t.subject}</strong>{t.messages?.at(-1) ? <p>{t.messages.at(-1)!.body}</p> : null}</button>) : null}<PageButtons cursor={cursor} next={tickets.data?.nextCursor} change={setCursor} /></Panel>
      <Panel className="iv-popular-answers"><h2>Popular answers</h2>{answers.map(([question, answer]) => <details key={question}><summary>{question}<span aria-hidden="true">+</span></summary><p>{answer}</p></details>)}</Panel>
    </aside>
    <Panel className="iv-conversation"><div className="iv-conversation-heading"><div><p>{ticket.data ? "Your support ticket" : "We’re here to help"}</p><h2>{ticket.data?.subject || "Your conversation"}</h2></div>{ticket.data ? <Tag tone={["RESOLVED", "CLOSED"].includes(ticket.data.status) ? "neutral" : "blue"}>{ticketStatus(ticket.data.status)}</Tag> : null}</div><DataState label="Loading this conversation…" loading={ticket.isLoading} error={ticket.error} onRetry={() => void ticket.mutate()} />
      <div className="iv-messages">{conversation.hasOlder ? <button className="iv-button iv-small" disabled={conversation.busy} onClick={() => void conversation.loadOlder()}>{conversation.busy ? "Loading…" : "Load older messages"}</button> : null}{conversation.error ? <p>{conversation.error}</p> : null}{!ticket.error && conversation.messages.length ? conversation.messages.map(message => <article className={`iv-message ${message.authorId === user.id ? "iv-message-you" : ""}`} key={message.id}><Initials name={message.authorId === user.id ? initials : "RS"} /><div><p>{message.body}</p>{!attachments.error ? attachments.data?.filter(file => file.messageId === message.id).map(file => <div key={file.id}>{file.deletedAt ? <span>Image removed</span> : <a className="iv-text-link" style={{ color: "inherit", textDecoration: "underline", overflowWrap: "anywhere" }} href={`/api/platform/${privateAttachmentPath(ticketId!)}/attachments/${file.id}/content`} download rel="nofollow">{file.filename || "Private image.webp"}</a>}</div>) : null}<small>{message.authorId === user.id ? "You" : "reSystem Support"} · <time dateTime={message.createdAt}>{new Date(message.createdAt).toLocaleString()}</time></small></div></article>) : !ticket.isLoading && !ticket.error ? <div className="iv-support-empty"><strong>{ticketId ? "Start the conversation" : "How can we help?"}</strong><p>{ticketId ? "Send a message below to continue this ticket." : "Choose a ticket or create a new one to talk to the team."}</p>{!ticketId ? <button className="iv-button iv-primary" disabled={!live} onClick={() => { setCreate(true); setError(""); }}>New ticket</button> : null}</div> : null}</div>
      {error || attachments.error ? <p className="iv-form-error">{error || "Private images could not be loaded. Refresh this conversation."}</p> : null}
      {ticket.data && !ticket.error ? <form className="iv-message-composer" onSubmit={respond}><label className="sr-only" htmlFor="support-reply">{["RESOLVED", "CLOSED"].includes(ticket.data.status) ? "Reply to reopen this ticket" : "Your reply"}</label><textarea id="support-reply" disabled={busy || Boolean(attachment?.messageId)} rows={2} placeholder="Write your reply…" maxLength={5000} minLength={1} value={reply} onChange={e => setReply(e.target.value)} required={!attachment} /><input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" hidden aria-label="Choose private support image" onChange={event => { const selectedFile = event.target.files?.[0]; event.target.value = ""; if (!selectedFile) return; try { validatePrivateImage(selectedFile); setAttachment({ file: selectedFile, key: crypto.randomUUID(), messageId: attachment?.messageId }); setError(""); } catch (cause) { setError((cause as Error).message); } }} /><button className="iv-button iv-small" type="button" aria-label={attachment ? `Private image selected: ${attachment.file.name}` : "Attach private image"} title={attachment ? `${attachment.file.name} · private to this ticket` : "Attach a private PNG, JPEG or WebP image, up to 3 MiB"} aria-pressed={Boolean(attachment)} disabled={busy} onClick={() => fileInput.current?.click()}><Paperclip size={16} aria-hidden="true" /></button><button className="iv-button iv-primary" disabled={busy || (!reply.trim() && !attachment)}>{busy ? "Saving…" : "Send"}</button></form> : null}
      {ticket.data && !ticket.error && attachment ? <p className="iv-muted">Image: {attachment.file.name} <button type="button" className="iv-text-link" disabled={busy} onClick={() => setAttachment(null)}>Remove</button></p> : null}
      <p className="iv-support-privacy">Keep passwords, recovery phrases and private keys out of messages. Images stay private to this ticket.</p>
    </Panel></div>
    {create ? <Modal title="New ticket" onClose={() => setCreate(false)}><form className="iv-live-form" onSubmit={newTicket}><label htmlFor="ticket-subject">Subject</label><input className="iv-input" id="ticket-subject" maxLength={200} minLength={3} value={subject} onChange={e => setSubject(e.target.value)} required /><label htmlFor="ticket-body">How can we help?</label><textarea className="iv-input" id="ticket-body" rows={6} maxLength={5000} minLength={5} value={body} onChange={e => setBody(e.target.value)} required />{error ? <p className="iv-form-error">{error}</p> : null}<button className="iv-button iv-primary" disabled={busy || subject.trim().length < 3 || body.trim().length < 5}>{busy ? "Saving…" : "Create ticket"}</button></form></Modal> : null}
  </InvestorShell>;
}
// reID owns email verification; the app only exposes delivery preferences.
function EmailPreferences({ status, inApp, chosen, change, unavailable = false }: { status: EmailNotificationsResponse; inApp: PreferenceDto; chosen: EmailPreferenceDto; change: (value: EmailPreferenceDto) => void; unavailable?: boolean }) {
  if (!status.verifiedEmail) return <div className="iv-email"><div className="iv-email-head"><h3>Email</h3><Tag tone="neutral">Not provided</Tag></div><p className="iv-muted">Add an email address to your reID account, then reconnect with reID to receive email notifications.</p></div>;
  return <div className="iv-email"><div className="iv-email-head"><h3>Email</h3><Tag tone="green">Connected</Tag></div><p>{status.verifiedEmail}</p><label className={`iv-checkbox${inApp.transactionUpdates ? "" : " iv-email-off"}`}><input type="checkbox" checked={chosen.transactionEmails} disabled={unavailable || !inApp.transactionUpdates} onChange={e => { if (!unavailable && inApp.transactionUpdates) change({ ...chosen, transactionEmails: e.target.checked }); }} /> Transaction emails</label><label className={`iv-checkbox${inApp.supportUpdates ? "" : " iv-email-off"}`}><input type="checkbox" checked={chosen.supportEmails} disabled={unavailable || !inApp.supportUpdates} onChange={e => { if (!unavailable && inApp.supportUpdates) change({ ...chosen, supportEmails: e.target.checked }); }} /> Support reply emails</label></div>;
}
export function InvestorNotifications() {
  // Referral notices (choose shares or cash, cash paid or rejected) follow the existing transaction-updates preference (Q21).
  const { notify, user, portal } = usePlatform(); const { mutate } = useSWRConfig(); const [markingAll, setMarkingAll] = useState(false); const readPending = useRef(false); const [cursor, setCursor] = useState<string | null>(null); const updates = useResource<NotificationPage>(cursorPath("notifications", cursor)); const preferences = useResource<PreferenceDto>("notification-preferences"); const [draft, setDraft] = useState<PreferenceDto | null>(null); const [busy, setBusy] = useState(false); const chosen = draft || preferences.data;
  const email = useResource<EmailNotificationsResponse>("email-notifications"); const [emailDraft, setEmailDraft] = useState<EmailPreferenceDto | null>(null); const emailStatus = email.data?.deliveryEnabled ? email.data : null; const emailChosen = emailDraft || (emailStatus ? { transactionEmails: emailStatus.transactionEmails, supportEmails: emailStatus.supportEmails } : null); const preferencesUnavailable = Boolean(preferences.error || email.error);
  async function refreshNotifications() {
    const results = await Promise.allSettled([
      updates.mutate(api<NotificationPage>(cursorPath("notifications", cursor)), { revalidate: false, throwOnError: true }),
      mutate(key => Array.isArray(key) && key[0] === user.id && typeof key[1] === "string" && key[1].startsWith("notifications") && key[1] !== cursorPath("notifications", cursor)),
    ]);
    return results.every(result => result.status === "fulfilled");
  }
  async function readAll() {
    if (readPending.current) return;
    readPending.current = true; setMarkingAll(true);
    try { await api("notifications/read-all", { method: "PATCH" }); const refreshed = await refreshNotifications(); notify(refreshed ? "All notifications marked as read." : "Notifications were marked as read, but the list could not refresh. Refresh to see the updated status.", refreshed ? { kind: "success" } : undefined); }
    catch (e) { notify(e instanceof Error ? e.message : "Could not mark all notifications as read. Please try again."); }
    finally { readPending.current = false; setMarkingAll(false); }
  }
  // The GET response also carries userId; the backend rejects any field outside PreferenceDto.
  const saving = useRef(false);
  async function save() {
    if (!chosen || saving.current || preferencesUnavailable) return;
    saving.current = true; setBusy(true); let savedAny = false;
    try {
      if (draft) {
        const saved = await api<PreferenceDto>("notification-preferences", { method: "PATCH", body: { transactionUpdates: chosen.transactionUpdates, supportUpdates: chosen.supportUpdates } });
        savedAny = true; await preferences.mutate(saved, { revalidate: false }); setDraft(null);
      }
      if (emailDraft) {
        const saved = await api<EmailNotificationsResponse>("email-notifications", { method: "PATCH", body: emailDraft });
        savedAny = true; await email.mutate(saved, { revalidate: false }); setEmailDraft(null);
      }
      notify("Notification preferences saved.", { kind: "success" });
    } catch (e) { notify(`${savedAny ? "Some preferences were saved. " : ""}${(e as Error).message}`); }
    finally { saving.current = false; setBusy(false); }
  }
  return <InvestorShell page="notifications" title="Notifications" subtitle="Actual transaction and support updates"><Panel><div className="iv-panel-toolbar"><h2>Updates</h2><button className="iv-button iv-small" disabled={markingAll || updates.isLoading || Boolean(updates.error) || !updates.data?.items.length} onClick={() => void readAll()}>{markingAll ? "Marking as read…" : "Mark all as read"}</button></div><DataState label="Loading your notifications…" loading={updates.isLoading} error={updates.error} empty={Boolean(updates.data && updates.data.items.length === 0)} onRetry={() => void updates.mutate()}>No notifications yet.</DataState>{updates.data?.items.map(n => <div className="iv-record iv-record-with-action" key={n.id}><div><strong>{n.title}</strong><p>{n.body}</p><time dateTime={n.createdAt}>{new Date(n.createdAt).toLocaleString()}</time><Link className="iv-text-link" href={notificationLink(n.href, n.eventKey).path}>{notificationLink(n.href, n.eventKey).label} →</Link></div>{!n.readAt ? <button className="iv-button iv-small" onClick={async () => { try { await api(`notifications/${n.id}/read`, { method: "PATCH" }); const refreshed = await refreshNotifications(); if (!refreshed) notify("The notification was marked as read. Refresh to see its updated status."); } catch (e) { notify(e instanceof Error ? e.message : "This notification could not be marked as read."); } }}>Mark read</button> : <Tag tone="neutral">Read</Tag>}</div>)}<PageButtons cursor={cursor} next={updates.data?.nextCursor} change={setCursor} /></Panel><Panel title="Preferences"><DataState error={email.error} onRetry={() => void email.mutate()} /><DataState label="Loading your preferences…" loading={preferences.isLoading} error={preferences.error} onRetry={() => void preferences.mutate()} />{chosen ? <><label className="iv-checkbox"><input type="checkbox" checked={chosen.transactionUpdates} disabled={busy || preferencesUnavailable} onChange={e => setDraft({ ...chosen, transactionUpdates: e.target.checked })} /> {portal ? "Transaction and referral updates" : "Transaction updates"}</label><label className="iv-checkbox"><input type="checkbox" checked={chosen.supportUpdates} disabled={busy || preferencesUnavailable} onChange={e => setDraft({ ...chosen, supportUpdates: e.target.checked })} /> Support replies</label>{emailStatus && emailChosen ? <EmailPreferences status={emailStatus} inApp={chosen} chosen={emailChosen} unavailable={preferencesUnavailable || busy} change={setEmailDraft} /> : null}<button className="iv-button iv-primary" disabled={!(draft || emailDraft) || busy || preferencesUnavailable} onClick={() => void save()}>{busy ? "Saving…" : "Save preferences"}</button></> : null}</Panel></InvestorShell>;
}
