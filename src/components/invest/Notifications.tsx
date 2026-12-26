"use client";
import Link from "next/link";
import { useId, useRef, useState, type ChangeEvent } from "react";
import { useSWRConfig } from "swr";
import type { Cell } from "@/lib/blocks";
import { day, time } from "@/lib/format";
import type { EmailNotificationsResponse, EmailPreferenceDto, NotificationPage, PreferenceDto } from "@/lib/platform/api.generated";
import { api } from "@/lib/platform/client";
import { notificationLink } from "@/lib/platform/notification-links";
import { Blocks } from "../blocks/Blocks";
import { Pixel } from "../blocks/Pixel";
import { DataState, PageHead, Panel, Tag } from "./InvestorUI";
import { usePlatform, useResource } from "./PlatformProvider";

const pageOf = (cursor: string | null) => (cursor ? `notifications?cursor=${encodeURIComponent(cursor)}` : "notifications");

/** One update. The whole row leads to where its title leads, and the words next to the time say where that is. */
function Update({ item, refresh }: { item: NotificationPage["items"][number]; refresh: () => Promise<boolean> }) {
  const { notify } = usePlatform();
  const [busy, setBusy] = useState(false);
  const id = useId();
  const { path, label } = notificationLink(item.href, item.eventKey);
  async function read() {
    setBusy(true);
    try {
      await api(`notifications/${item.id}/read`, { method: "PATCH" });
      if (!(await refresh())) notify("The notification was marked as read. Refresh to see its updated status.");
    } catch (cause) { notify(cause instanceof Error ? cause.message : "This notification could not be marked as read."); }
    finally { setBusy(false); }
  }
  return (
    <li className="iv-update">
      <p className="iv-update__title">
        {item.readAt ? null : <><i aria-hidden="true" /><span className="sr-only">Unread: </span></>}
        <Link id={id} href={path} aria-describedby={`${id}-to`}>{item.title}</Link>
      </p>
      {item.readAt ? <small>Read</small> : <button type="button" className="iv-text-link" aria-describedby={id} disabled={busy} onClick={() => void read()}>Mark read</button>}
      <p className="iv-update__text">{item.body}</p>
      <p className="iv-update__foot"><time dateTime={item.createdAt}>{day(item.createdAt)}, {time(item.createdAt)}</time> <span id={`${id}-to`}>{label}<Pixel icon="arrow" /></span></p>
    </li>
  );
}

/** A box to tick. Its name is the label alone, and the line below explains it. */
function Choice({ label, note, checked, disabled, onChange }: { label: string; note: string; checked: boolean; disabled: boolean; onChange: (checked: boolean) => void }) {
  const id = useId();
  return (
    <label className="iv-tick">
      <span><b id={id}>{label}</b><small id={`${id}-note`}>{note}</small></span>
      <input type="checkbox" aria-labelledby={id} aria-describedby={`${id}-note`} checked={checked} disabled={disabled} onChange={(event: ChangeEvent<HTMLInputElement>) => { if (!disabled) onChange(event.target.checked); }} />
    </label>
  );
}

/** An email follows its kind of update in the app, so it can only be chosen while that is on. */
const EMAILS = [
  { key: "transactionEmails", needs: "transactionUpdates", label: "Transaction emails", note: "Confirmed purchases, claims and new earnings.", off: "Turn on transaction updates first." },
  { key: "supportEmails", needs: "supportUpdates", label: "Support reply emails", note: "When the reSystem team answers your ticket.", off: "Turn on support replies first." },
] as const;

/** Where emails go, and which ones. The address comes from reID: it is added and changed there, never typed in here. */
function EmailPreferences({ status, inApp, chosen, change, unavailable = false }: { status: EmailNotificationsResponse; inApp: PreferenceDto; chosen: EmailPreferenceDto; change: (value: EmailPreferenceDto) => void; unavailable?: boolean }) {
  const { verifiedEmail, pendingEmail } = status;
  return (
    <div className="iv-tell">
      <div className="iv-tell__head">
        <h3>Email</h3>
        {verifiedEmail ? <Tag tone="green">Connected</Tag> : pendingEmail ? <Tag tone="amber">Waiting for confirmation</Tag> : <Tag tone="neutral">Not provided</Tag>}
      </div>
      {verifiedEmail || pendingEmail ? <p className="iv-tell__address">{verifiedEmail || pendingEmail}</p> : null}
      {verifiedEmail ? (
        <>
          {pendingEmail ? <p className="iv-tell__how">A new address is waiting for confirmation: {pendingEmail}</p> : null}
          {EMAILS.map(({ key, needs, label, note, off }) => <Choice key={key} label={label} note={inApp[needs] ? note : off} checked={chosen[key]} disabled={unavailable || !inApp[needs]} onChange={checked => change({ ...chosen, [key]: checked })} />)}
        </>
      ) : <p className="iv-tell__how">{pendingEmail ? "This address is not confirmed yet. " : ""}Add an email address to your reID account, then reconnect with reID to receive email notifications.</p>}
    </div>
  );
}

/** What to be told about. `told`: the list of updates failed as well and offers Retry for everything, so one failure is told once. */
function Preferences({ told }: { told: boolean }) {
  // Referral notices (choose shares or cash, cash paid or rejected) follow the transaction preference.
  const { notify, portal } = usePlatform();
  const updates = useResource<PreferenceDto>("notification-preferences");
  const email = useResource<EmailNotificationsResponse>("email-notifications");
  const [draft, setDraft] = useState<PreferenceDto | null>(null);
  const [emailDraft, setEmailDraft] = useState<EmailPreferenceDto | null>(null);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const chosen = draft || updates.data;
  // Nothing is said about email while the platform does not send any, or cannot tell.
  const status = email.data?.deliveryEnabled ? email.data : null;
  const emailChosen = emailDraft || (status ? { transactionEmails: status.transactionEmails, supportEmails: status.supportEmails } : null);
  const failed = updates.error || email.error;
  const locked = busy || Boolean(failed);
  async function save() {
    if (!chosen || saving.current || failed) return;
    saving.current = true; setBusy(true);
    let savedAny = false;
    try {
      if (draft) {
        // The answer to a read also carries the user's id; the backend refuses every field but these two.
        const saved = await api<PreferenceDto>("notification-preferences", { method: "PATCH", body: { transactionUpdates: chosen.transactionUpdates, supportUpdates: chosen.supportUpdates } });
        savedAny = true; await updates.mutate(saved, { revalidate: false }); setDraft(null);
      }
      if (emailDraft) {
        const saved = await api<EmailNotificationsResponse>("email-notifications", { method: "PATCH", body: emailDraft });
        savedAny = true; await email.mutate(saved, { revalidate: false }); setEmailDraft(null);
      }
      notify("Notification preferences saved.", { kind: "success" });
    } catch (cause) { notify(`${savedAny ? "Some preferences were saved. " : ""}${(cause as Error).message}`); }
    finally { saving.current = false; setBusy(false); }
  }
  return (
    <Panel title="Preferences" className="iv-prefs" id="preferences">
      {told && failed ? <p className="iv-empty">This information is unavailable right now.</p>
        : <DataState label="Loading your preferences…" loading={updates.isLoading} error={failed} onRetry={() => { void updates.mutate(); void email.mutate(); }} />}
      {chosen ? (
        <>
          <div className="iv-tell">
            <div className="iv-tell__head"><h3>In the app</h3></div>
            <Choice label={portal ? "Transaction and referral updates" : "Transaction updates"} note={portal ? "Purchases, claims, new project revenue and referral commissions." : "Purchases, claims and new project revenue."} checked={chosen.transactionUpdates} disabled={locked} onChange={checked => setDraft({ ...chosen, transactionUpdates: checked })} />
            <Choice label="Support replies" note="When the reSystem team answers your ticket." checked={chosen.supportUpdates} disabled={locked} onChange={checked => setDraft({ ...chosen, supportUpdates: checked })} />
          </div>
          {status && emailChosen ? <EmailPreferences status={status} inApp={chosen} chosen={emailChosen} unavailable={locked} change={setEmailDraft} /> : null}
          <button type="button" className="btn btn--ink" disabled={!(draft || emailDraft) || locked} aria-busy={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save preferences"}</button>
        </>
      ) : null}
    </Panel>
  );
}

// A bell that has not rung yet. Its clapper comes first in the list, in ink.
const BELL = ["...##...", ".######.", ".######.", ".######.", ".######.", ".######.", "########", "...oo..."];
const bell = (mark: string) => BELL.flatMap((row, y) => [...row].flatMap((c, x): Cell[] => (c === mark ? [[x, 7 - y, 0], [x, 7 - y, 1]] : [])));
const QUIET = [...bell("o"), ...bell("#")];

export function InvestorNotifications() {
  const { user, notify } = usePlatform();
  const { mutate } = useSWRConfig();
  const [cursor, setCursor] = useState<string | null>(null);
  const [marking, setMarking] = useState(false);
  const pending = useRef(false);
  const page = pageOf(cursor);
  const updates = useResource<NotificationPage>(page);
  const items = updates.data?.items;
  const next = updates.data?.nextCursor;
  /** Reads the list again and says whether that worked. It never repeats what was just saved. */
  async function refresh() {
    const results = await Promise.allSettled([
      // Written under the name of the page that was read: another page may be open when the answer arrives.
      mutate([user.id, page], api<NotificationPage>(page), { revalidate: false, throwOnError: true }),
      // The header and the other pages of this list show the same updates.
      mutate(key => Array.isArray(key) && key[0] === user.id && typeof key[1] === "string" && key[1].startsWith("notifications") && key[1] !== page),
    ]);
    return results.every(result => result.status === "fulfilled");
  }
  async function readAll() {
    if (pending.current) return;
    pending.current = true; setMarking(true);
    try {
      await api("notifications/read-all", { method: "PATCH" });
      const refreshed = await refresh();
      notify(refreshed ? "All notifications marked as read." : "Notifications were marked as read, but the list could not refresh. Refresh to see the updated status.", refreshed ? { kind: "success" } : undefined);
    } catch (cause) { notify(cause instanceof Error ? cause.message : "Could not mark all notifications as read. Please try again."); }
    finally { pending.current = false; setMarking(false); }
  }
  const retry = () => { for (const path of [page, "notification-preferences", "email-notifications"]) void mutate([user.id, path]); };
  return (
    <main className="iv-page iv-notifications">
      <PageHead title="Notifications" subtitle="Your purchases, claims, revenue and support replies">
        <button type="button" className="btn btn--line btn--small" disabled={marking || updates.isLoading || Boolean(updates.error) || !items?.length} aria-busy={marking} onClick={() => void readAll()}>{marking ? "Marking as read…" : "Mark all as read"}</button>
        {/* Every e-mail leads here to change what is sent. On a phone that part comes after the whole list. */}
        {items?.length ? <a className="btn btn--text btn--small iv-notifications__down" href="#preferences">Preferences</a> : null}
      </PageHead>
      <div className="iv-content">
        <Panel title="Updates">
          <DataState label="Loading your notifications…" loading={updates.isLoading} error={updates.error} onRetry={retry} />
          {items?.length ? <ul>{items.map(item => <Update key={item.id} item={item} refresh={refresh} />)}</ul>
            : items && !updates.error ? (
              <div className="iv-none">
                <div className="iv-none__art"><Blocks id="bell" cells={QUIET} yaw={26} pitch={16} tone={i => (i < 4 ? "ink" : "white")} /></div>
                <div className="iv-nothing"><strong>No notifications yet.</strong><p>Updates about your purchases, claims and tickets will appear here.</p></div>
              </div>
            ) : null}
          {cursor || next ? (
            <div className="iv-action-row">
              {cursor ? <button type="button" className="btn btn--line btn--small" onClick={() => setCursor(null)}>First page</button> : null}
              {next ? <button type="button" className="btn btn--line btn--small" onClick={() => setCursor(next)}>Next page</button> : null}
            </div>
          ) : null}
        </Panel>
        <Preferences told={Boolean(updates.error)} />
      </div>
    </main>
  );
}
