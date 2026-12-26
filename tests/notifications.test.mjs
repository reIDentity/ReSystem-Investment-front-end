// Notifications: the investor's updates, where each one leads, marking them as read, and what to be told about in the app and by email.
// Approved items kept from the old screen: Q14, Q21.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';
import React from 'react';
import { clientRenderer } from './client-renderer.mjs';
import { day, time } from '../src/lib/format.ts';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://investor.example.invalid/invest/notifications' });
for (const [key, value] of Object.entries({ window: dom.window, self: dom.window, document: dom.window.document, navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement })) Object.defineProperty(globalThis, key, { value, configurable: true });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { act, cleanup, fireEvent, render, waitFor, within } = await import('@testing-library/react');
const { default: useSWR, SWRConfig } = createRequire(import.meta.url)('swr');
const originalFetch = globalThis.fetch;
afterEach(() => { cleanup(); globalThis.fetch = originalFetch; });

const h = React.createElement;
const user = { id: 'synthetic-investor', name: 'Synthetic QA', wallet: `0x${'1'.repeat(40)}` };
/** Objects made inside the sandbox have another prototype. Only their contents matter. */
const plain = value => JSON.parse(JSON.stringify(value));
const problem = (message, extra = {}) => Object.assign(new Error(message), { status: 503, ...extra });
const update = (id, extra = {}) => ({ id, userId: user.id, eventKey: `support:${id}`, title: `Update ${id}`, body: `Words of ${id}.`, href: '/support/t1', readAt: null, createdAt: '2026-12-07T08:00:00Z', ...extra });
const list = (items, nextCursor = null) => ({ items, nextCursor });
/** The answer to a read also carries the user's id, which the platform refuses to be sent. */
const inApp = (extra = {}) => ({ userId: user.id, transactionUpdates: true, supportUpdates: true, ...extra });
/** The platform only ever sends the masked address. */
const address = 'h•••••@example.org', another = 'n•••••@example.org';
const mail = (extra = {}) => ({ deliveryEnabled: true, verifiedEmail: null, verifiedAt: null, pendingEmail: null, pendingSource: null, verificationExpiresAt: null, transactionEmails: true, supportEmails: true, ...extra });
const connected = (extra = {}) => mail({ verifiedEmail: address, verifiedAt: '2026-10-20T00:00:00Z', ...extra });
const link = ({ href, children, ...rest }) => { delete rest.prefetch; return h('a', { href, ...rest }, children); };

const LIST = 'notifications', IN_APP = 'notification-preferences', EMAIL = 'email-notifications';
const everything = [EMAIL, IN_APP, LIST];

/**
 * The page on real SWR and with the real notice. `answers` says what the platform returns for each path it is asked for.
 * What the page sends is kept in `sent`. It is saved like the platform does, unless `write` answers in another way.
 * `header` adds what the header shows next to the page: how many of the newest updates are new.
 */
function notifications(answers = {}, { write = (path, options, save) => save(path, options), live = true, portal = false, header = false, api } = {}) {
  const platform = { [LIST]: list([update('a'), update('b', { readAt: '2026-12-07T09:00:00Z' })]), [IN_APP]: inApp(), [EMAIL]: mail({ deliveryEnabled: false }), ...answers };
  const asked = [], sent = [], notices = [];
  const save = async (path, { body }) => {
    if (body) { platform[path] = { ...platform[path], ...body }; return plain(platform[path]); }
    const [, id] = path.split('/');
    for (const [name, page] of Object.entries(platform)) if (page.items) platform[name] = { ...page, items: page.items.map(item => (id === 'read-all' || id === item.id ? { ...item, readAt: item.readAt ?? '2026-12-08T08:00:00Z' } : item)) };
    return { updated: 1 };
  };
  const read = api ?? (async (path, options) => {
    if (options?.method) { sent.push(plain({ path, ...options })); return write(path, options, save); }
    asked.push(path);
    let answer = platform[path];
    if (typeof answer === 'function') answer = await answer();
    if (answer instanceof Error) throw answer;
    if (!answer) throw new Error(`Unexpected read: ${path}`);
    return plain(answer);
  });
  const useResource = path => useSWR(live && path ? [user.id, path] : null, () => read(path), { shouldRetryOnError: false });
  const { load } = clientRenderer({
    './PlatformProvider': {
      usePlatform: () => { const { notify } = feedback.useActionFeedback(); return { user, live, portal, notify: (message, options) => { notices.push([message, options?.kind ?? 'error']); notify(message, options); } }; },
      useResource,
    },
    '@/lib/platform/client': { api: read },
    'next/link': link,
  });
  const feedback = load('src/components/ActionFeedback.tsx');
  const { InvestorNotifications } = load('src/components/invest/Notifications.tsx');
  const Bell = () => { const { data } = useResource(LIST); return h('b', { 'data-testid': 'bell' }, data ? `${data.items.filter(item => !item.readAt).length} new` : ''); };
  const config = { provider: () => new Map(), dedupingInterval: 0, focusThrottleInterval: 0 };
  const tree = mode => h(SWRConfig, { value: config }, h(feedback.ActionFeedbackProvider, null, header ? h(Bell) : null, h(React.Activity, { mode }, h(InvestorNotifications))));
  const view = render(tree('visible'));
  // `page` is what stands on the page itself. The notice hangs next to it.
  return { view, page: within(view.container), platform, asked, sent, notices, show: mode => view.rerender(tree(mode)) };
}
const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
/** The page with everything it asked for. */
const opened = async (...options) => { const s = notifications(...options); await settle(); return s; };
/** Coming back to the window asks for everything again, as the page also does on its own every half minute. */
const again = async () => { await act(async () => { window.dispatchEvent(new window.Event('focus')); }); await settle(); };
const press = (s, name) => fireEvent.click(s.page.getByRole('button', { name }));
const button = (s, name) => s.page.getByRole('button', { name });
const box = (s, name) => s.page.getByRole('checkbox', { name });
const note = element => document.getElementById(element.getAttribute('aria-describedby')).textContent;
const rows = s => [...s.view.container.querySelectorAll('.iv-update')];
const titles = s => rows(s).map(row => row.querySelector('a').textContent);
const part = (s, name) => within(s.page.getByRole('heading', { name, level: 2 }).closest('section'));
const alerts = s => s.page.queryAllByRole('alert').map(entry => entry.firstChild.textContent);
const waits = s => s.page.queryAllByRole('status').map(entry => entry.textContent);
const notice = () => document.querySelector('.action-toast p')?.textContent ?? '';
/** Every box with its state, by name: ticked, and whether it can be changed. */
const boxes = s => Object.fromEntries(s.page.queryAllByRole('checkbox').map(input => [document.getElementById(input.getAttribute('aria-labelledby')).textContent, [input.checked, !input.disabled]]));

// ---------- The page ----------
test('the page names itself, its updates and what to be told about, each under its own heading', async () => {
  const headings = s => [...s.view.container.querySelectorAll('h1, h2, h3')].map(entry => [entry.tagName, entry.textContent]);
  const s = await opened();
  assert.deepEqual(headings(s), [['H1', 'Notifications'], ['H2', 'Updates'], ['H2', 'Preferences'], ['H3', 'In the app']]);
  assert.ok(s.page.getByText('Your purchases, claims, revenue and support replies'));
  assert.equal(s.view.container.querySelectorAll('main').length, 1);
  assert.deepEqual([...s.asked].sort(), everything);
  assert.deepEqual([s.sent, s.notices], [[], []]);
  s.view.unmount();
  assert.deepEqual(headings(await opened({ [EMAIL]: connected() })).slice(-2), [['H3', 'In the app'], ['H3', 'Email']]);
});

test('the way to the preferences, where every e-mail leads, is above the list when there is one', async () => {
  const down = s => s.page.queryByRole('link', { name: 'Preferences' });
  const s = await opened();
  assert.equal(s.view.container.querySelector(down(s).getAttribute('href')), s.page.getByRole('heading', { name: 'Preferences' }).closest('section'));
  s.view.unmount();
  assert.equal(down(await opened({ [LIST]: list([]) })), null);
});

test('the page file shows this page and checks the session on every visit', () => {
  const file = clientRenderer({ '@/components/invest/Notifications': { InvestorNotifications: 'notifications-page' } }).load('src/app/invest/(authenticated)/notifications/page.tsx');
  assert.equal(file.default().type, 'notifications-page');
  assert.equal(file.instant, false);
});

test('while it loads the page says what it waits for, and shows nothing that is not known', async () => {
  const updates = Promise.withResolvers(), preferences = Promise.withResolvers();
  const s = await opened({ [LIST]: () => updates.promise, [IN_APP]: () => preferences.promise });
  assert.deepEqual(waits(s), ['Loading your notifications…', 'Loading your preferences…']);
  assert.ok(!s.page.queryByText('No notifications yet.'));
  assert.deepEqual([boxes(s), button(s, 'Mark all as read').disabled], [{}, true]);
  assert.ok(!s.page.queryByRole('button', { name: 'Save preferences' }));
  await act(async () => updates.resolve(list([update('a')])));
  assert.deepEqual([waits(s), titles(s), button(s, 'Mark all as read').disabled], [['Loading your preferences…'], ['Update a'], false]);
  await act(async () => preferences.resolve(inApp({ supportUpdates: false })));
  assert.deepEqual([waits(s), boxes(s)], [[], { 'Transaction updates': [true, true], 'Support replies': [false, true] }]);
});

test('without updates the page says what will appear here, and there is nothing to mark', async () => {
  const s = await opened({ [LIST]: list([]) });
  assert.ok(part(s, 'Updates').getByText('No notifications yet.'));
  assert.ok(part(s, 'Updates').getByText('Updates about your purchases, claims and tickets will appear here.'));
  assert.equal(rows(s).length, 0);
  assert.equal(button(s, 'Mark all as read').disabled, true);
  // The preferences are there from the start.
  assert.deepEqual(boxes(s), { 'Transaction updates': [true, true], 'Support replies': [true, true] });
});

test('without a live connection nothing is asked for, and nothing can be marked or chosen', async () => {
  const s = await opened({}, { live: false });
  assert.deepEqual(s.page.getAllByText('This information is unavailable right now.').map(entry => entry.closest('section').querySelector('h2').textContent), ['Updates', 'Preferences']);
  assert.ok(!s.page.queryByText('No notifications yet.'));
  assert.deepEqual([boxes(s), button(s, 'Mark all as read').disabled, s.page.getAllByRole('button').length], [{}, true, 1]);
  assert.deepEqual([s.asked, waits(s), alerts(s)], [[], [], []]);
});

// ---------- The list ----------
test('an update shows its title, its words, when it came, and whether it is new', async () => {
  const s = await opened(), [fresh, seen] = rows(s);
  assert.deepEqual([fresh, seen].map(row => row.querySelector('.iv-update__title').textContent), ['Unread: Update a', 'Update b']);
  assert.ok(within(fresh).getByRole('button', { name: 'Mark read' }) && !within(fresh).queryByText('Read'));
  assert.ok(within(seen).getByText('Read') && !within(seen).queryByRole('button'));
  for (const [row, words] of [[fresh, 'Words of a.'], [seen, 'Words of b.']]) {
    assert.ok(within(row).getByText(words));
    const at = row.querySelector('time');
    assert.deepEqual([at.getAttribute('datetime'), at.textContent], ['2026-12-07T08:00:00Z', `${day('2026-12-07T08:00:00Z')}, ${time('2026-12-07T08:00:00Z')}`]);
  }
  assert.doesNotMatch(s.view.container.textContent, /2026-12-07T/);
  // Screen readers hear a list, and which update a button belongs to.
  assert.deepEqual([fresh.parentElement.tagName, note(within(fresh).getByRole('button'))], ['UL', 'Update a']);
});

test('each update leads to its own page and says where that is; unknown kinds stay safe (Q21)', async () => {
  const s = await opened({ [LIST]: list([
    update('Bought', { eventKey: 'intent:i1:confirmed', href: '/invest/activity' }),
    update('Answered', { eventKey: 'support:t1', href: '/support/t1' }),
    update('Choose', { eventKey: 'referral:choice:c1', href: '/invest/referrals' }),
    update('Paid', { eventKey: 'referral:cash-paid:c1', href: '/invest/referrals' }),
    update('Listed', { eventKey: 'project:p1', href: '/projects/p1' }),
    update('Strange', { eventKey: 'other:x', href: 'https://elsewhere.example/phish' }),
  ]) });
  assert.deepEqual(rows(s).map(row => { const links = within(row).getAllByRole('link'); return [links.length, links[0].textContent, links[0].getAttribute('href'), note(links[0])]; }), [
    [1, 'Update Bought', '/invest/activity?intent=i1', 'View transaction'],
    [1, 'Update Answered', '/invest/support?ticket=t1', 'Open ticket'],
    [1, 'Update Choose', '/invest/referrals', 'Choose payout'],
    [1, 'Update Paid', '/invest/referrals', 'View referrals'],
    [1, 'Update Listed', '/invest/products/p1', 'View project'],
    [1, 'Update Strange', '/invest/activity', 'View activity'],
  ]);
  assert.doesNotMatch(s.view.container.innerHTML, /elsewhere/);
});

test('longer lists have pages', async () => {
  const s = await opened({ [LIST]: list([update('a')], 'older page'), 'notifications?cursor=older%20page': list([update('older')], 'oldest'), 'notifications?cursor=oldest': list([update('oldest')]) });
  assert.ok(!s.page.queryByRole('button', { name: 'First page' }));
  press(s, 'Next page'); await settle();
  assert.deepEqual(titles(s), ['Update older']);
  press(s, 'Next page'); await settle();
  assert.deepEqual(titles(s), ['Update oldest']);
  assert.ok(!s.page.queryByRole('button', { name: 'Next page' }));
  press(s, 'First page'); await settle();
  assert.deepEqual(titles(s), ['Update a']);
  // Turning pages asks for updates only, never for the preferences again.
  assert.deepEqual([s.asked.filter(path => path === IN_APP || path === EMAIL).length, s.sent], [2, []]);
});

test('a later page that cannot be read offers Retry and the way back to the first one', async () => {
  const s = await opened({ [LIST]: list([update('a')], 'older'), 'notifications?cursor=older': problem('Updates are resting.') });
  press(s, 'Next page'); await settle();
  assert.deepEqual([alerts(s), titles(s), button(s, 'Mark all as read').disabled], [['Updates are resting.'], [], true]);
  s.asked.length = 0; press(s, 'Retry'); await settle();
  assert.ok(s.asked.includes('notifications?cursor=older') && !s.asked.includes(LIST));
  press(s, 'First page'); await settle();
  assert.deepEqual([alerts(s), titles(s)], [[], ['Update a']]);
});

// ---------- Marking as read ----------
test('Mark read sends one request for this update, renews the list and the header, and needs no message', async () => {
  const answer = Promise.withResolvers();
  const s = await opened({ [LIST]: list([update('a'), update('c')]) }, { header: true, write: async (path, options, save) => { await answer.promise; return save(path, options); } });
  assert.equal(s.view.getByTestId('bell').textContent, '2 new');
  const mine = within(rows(s)[0]), other = within(rows(s)[1]);
  s.asked.length = 0;
  fireEvent.click(mine.getByRole('button')); fireEvent.click(mine.getByRole('button'));
  assert.deepEqual(s.sent, [{ path: 'notifications/a/read', method: 'PATCH' }]);
  assert.deepEqual([mine.getByRole('button').disabled, other.getByRole('button').disabled, s.asked], [true, false, []]);
  await act(async () => answer.resolve()); await settle();
  assert.ok(mine.getByText('Read') && !mine.queryByRole('button'));
  assert.ok(other.getByRole('button', { name: 'Mark read' }));
  assert.equal(s.view.getByTestId('bell').textContent, '1 new');
  assert.deepEqual([s.sent.length, s.asked, s.notices], [1, [LIST], []]);
});

test('an update that could not be marked stays new, says why, and can be tried again', async () => {
  for (const [cause, message] of [[problem('This update is resting.'), 'This update is resting.'], ['no reason given', 'This notification could not be marked as read.']]) {
    let down = true;
    const s = await opened({}, { write: async (path, options, save) => { if (down) throw cause; return save(path, options); } });
    s.asked.length = 0;
    press(s, 'Mark read'); await settle();
    assert.deepEqual([s.notices, s.asked, notice()], [[[message, 'error']], [], message]);
    assert.equal(button(s, 'Mark read').disabled, false);
    assert.match(rows(s)[0].textContent, /^Unread: /);
    down = false; press(s, 'Mark read'); await settle();
    assert.ok(!s.page.queryByRole('button', { name: 'Mark read' }));
    assert.deepEqual([s.sent.length, s.notices.length], [2, 1]);
    s.view.unmount();
  }
});

test('an update that was marked is not reported as failed when only the list could not refresh', async () => {
  const s = await opened({}, { write: async () => { s.platform[LIST] = problem('Synthetic refresh failure'); return { updated: 1 }; } });
  press(s, 'Mark read'); await settle();
  assert.deepEqual([s.sent.length, s.notices], [1, [['The notification was marked as read. Refresh to see its updated status.', 'error']]]);
  assert.deepEqual(titles(s), ['Update a', 'Update b']);
  assert.doesNotMatch(document.body.textContent, /Synthetic refresh failure/);
});

test('Mark all as read sends one scoped request, refreshes after success and never reports a failed operation as done', async () => {
  const failures = { 'write-failure': 'Synthetic write failure', 'refresh-failure': 'Notifications were marked as read, but the list could not refresh. Refresh to see the updated status.' };
  for (const outcome of ['success', 'write-failure', 'refresh-failure']) {
    const answer = Promise.withResolvers();
    const s = await opened({ [LIST]: list([update('a'), update('c')], 'older') }, { write: async (path, options, save) => { await answer.promise; if (outcome === 'write-failure') throw problem('Synthetic write failure'); await save(path, options); if (outcome === 'refresh-failure') s.platform[LIST] = problem('Synthetic refresh failure'); return { updated: 70 }; } });
    s.asked.length = 0;
    press(s, 'Mark all as read'); press(s, 'Marking as read…');
    // No list of ids and no body: the platform marks what belongs to this investor, on every page.
    assert.deepEqual(s.sent, [{ path: 'notifications/read-all', method: 'PATCH' }]);
    assert.deepEqual([button(s, 'Marking as read…').disabled, button(s, 'Marking as read…').getAttribute('aria-busy'), s.notices], [true, 'true', []]);
    await act(async () => answer.resolve()); await settle();
    assert.deepEqual(s.notices, [outcome === 'success' ? ['All notifications marked as read.', 'success'] : [failures[outcome], 'error']], outcome);
    assert.deepEqual([s.sent.length, s.asked], [1, outcome === 'write-failure' ? [] : [LIST]], outcome);
    assert.equal(s.page.queryAllByRole('button', { name: 'Mark read' }).length, outcome === 'success' ? 0 : 2, outcome);
    assert.equal(button(s, 'Mark all as read').disabled, false);
    s.view.unmount();
  }
});

test('when marking all fails without a reason the page still says what did not work', async () => {
  const s = await opened({}, { write: async () => { throw 'no reason given'; } });
  press(s, 'Mark all as read'); await settle();
  assert.deepEqual(s.notices, [['Could not mark all notifications as read. Please try again.', 'error']]);
});

test('mounted SWR reports a completed read-all mutation separately from its failed list refresh', async () => {
  let listReads = 0; const writes = [];
  globalThis.fetch = async (url, options) => {
    const path = String(url).replace('/api/platform/', '');
    if (path === 'auth/session') return Response.json({ authenticated: true, kind: 'investor', csrfToken: 'synthetic' });
    if (options?.method === 'PATCH') { writes.push([path, options.body]); return Response.json({ updated: 1 }); }
    if (path === LIST) return ++listReads > 1 ? Response.json({ error: { message: 'Synthetic unavailable' } }, { status: 503 }) : Response.json(list([update('one', { title: 'Actual update' })]));
    if (path === IN_APP) return Response.json(inApp());
    if (path === EMAIL) return Response.json(mail({ deliveryEnabled: false }));
    throw new Error(`Unexpected synthetic path: ${path}`);
  };
  const s = await opened({}, { api: clientRenderer().load('src/lib/platform/client.ts').api });
  assert.ok(await s.page.findByText('Actual update'));
  press(s, 'Mark all as read');
  await waitFor(() => assert.deepEqual(s.notices, [['Notifications were marked as read, but the list could not refresh. Refresh to see the updated status.', 'error']]));
  assert.deepEqual([writes, listReads], [[['notifications/read-all', '{}']], 2]);
});

test('marking on an older page renews that page and the header, and a late answer never lands on another page', async () => {
  const older = 'notifications?cursor=older', answer = Promise.withResolvers();
  const s = await opened({ [LIST]: list([update('a')], 'older'), [older]: list([update('x'), update('y')]) }, { header: true, write: async (path, options, save) => { await save(path, options); if (path === 'notifications/y/read') await answer.promise; return { updated: 1 }; } });
  press(s, 'Next page'); await settle();
  s.asked.length = 0;
  fireEvent.click(within(rows(s)[0]).getByRole('button')); await settle();
  assert.deepEqual([...s.asked].sort(), [LIST, older]);
  assert.deepEqual([titles(s), s.page.getAllByText('Read').length], [['Update x', 'Update y'], 1]);
  // The page is turned while the platform is still marking the second one.
  fireEvent.click(within(rows(s)[1]).getByRole('button'));
  press(s, 'First page'); await settle();
  s.asked.length = 0;
  await act(async () => answer.resolve()); await settle();
  assert.ok(s.asked.includes(older));
  assert.deepEqual(titles(s), ['Update a']);
  press(s, 'Next page'); await settle();
  assert.deepEqual([titles(s), s.page.getAllByText('Read').length, s.notices], [['Update x', 'Update y'], 2, []]);
});

// ---------- What to be told about ----------
test('the choices say what they stand for, and name referrals only where there are referrals (Q21)', async () => {
  const choices = s => s.page.getAllByRole('checkbox').map(input => [document.getElementById(input.getAttribute('aria-labelledby')).textContent, note(input)]);
  const plainly = await opened();
  assert.deepEqual(choices(plainly), [['Transaction updates', 'Purchases, claims and new project revenue.'], ['Support replies', 'When the reSystem team answers your ticket.']]);
  assert.doesNotMatch(plainly.view.container.textContent, /referral/i);
  plainly.view.unmount();
  const portal = await opened({}, { portal: true });
  assert.deepEqual(choices(portal), [['Transaction and referral updates', 'Purchases, claims, new project revenue and referral commissions.'], ['Support replies', 'When the reSystem team answers your ticket.']]);
});

test('saving preferences sends only the editable fields, never the userId the backend rejects', async () => {
  const s = await opened();
  assert.equal(button(s, 'Save preferences').disabled, true);
  fireEvent.click(box(s, 'Support replies'));
  // Nothing leaves the page before it is saved.
  assert.deepEqual([s.sent, box(s, 'Support replies').checked, button(s, 'Save preferences').disabled], [[], false, false]);
  s.asked.length = 0;
  press(s, 'Save preferences'); await settle();
  assert.deepEqual(s.sent, [{ path: IN_APP, method: 'PATCH', body: { transactionUpdates: true, supportUpdates: false } }]);
  assert.deepEqual([s.notices, s.asked], [[['Notification preferences saved.', 'success']], []]);
  assert.deepEqual([boxes(s), button(s, 'Save preferences').disabled], [{ 'Transaction updates': [true, true], 'Support replies': [false, true] }, true]);
});

test('confirmed email toggles save through the same button and follow the in-app category', async () => {
  const s = await opened({ [EMAIL]: connected() });
  assert.deepEqual(boxes(s), { 'Transaction updates': [true, true], 'Support replies': [true, true], 'Transaction emails': [true, true], 'Support reply emails': [true, true] });
  assert.equal(button(s, 'Save preferences').disabled, true);
  fireEvent.click(box(s, 'Transaction emails')); fireEvent.click(box(s, 'Support replies'));
  assert.equal(box(s, 'Support reply emails').disabled, true);
  s.asked.length = 0;
  press(s, 'Save preferences'); await settle();
  assert.deepEqual(s.sent, [{ path: IN_APP, method: 'PATCH', body: { transactionUpdates: true, supportUpdates: false } }, { path: EMAIL, method: 'PATCH', body: { transactionEmails: false, supportEmails: true } }]);
  // The answers to the saves are what is shown. Nothing has to be read again, so nothing can fail after saving.
  assert.deepEqual([s.notices, s.asked], [[['Notification preferences saved.', 'success']], []]);
  assert.deepEqual(boxes(s), { 'Transaction updates': [true, true], 'Support replies': [false, true], 'Transaction emails': [false, true], 'Support reply emails': [true, false] });
  assert.equal(button(s, 'Save preferences').disabled, true);
});

test('only what was changed is sent, and saving again sends only what changed since', async () => {
  const s = await opened({ [EMAIL]: connected({ supportEmails: false }) });
  fireEvent.click(box(s, 'Transaction emails'));
  press(s, 'Save preferences'); await settle();
  assert.deepEqual(s.sent, [{ path: EMAIL, method: 'PATCH', body: { transactionEmails: false, supportEmails: false } }]);
  fireEvent.click(box(s, 'Transaction updates'));
  press(s, 'Save preferences'); await settle();
  fireEvent.click(box(s, 'Support replies'));
  press(s, 'Save preferences'); await settle();
  // Each save starts from what was saved before it.
  assert.deepEqual(s.sent.slice(1), [{ path: IN_APP, method: 'PATCH', body: { transactionUpdates: false, supportUpdates: true } }, { path: IN_APP, method: 'PATCH', body: { transactionUpdates: false, supportUpdates: false } }]);
  assert.deepEqual(s.notices, Array(3).fill(['Notification preferences saved.', 'success']));
});

test('while it saves nothing can be changed or sent twice', async () => {
  const answer = Promise.withResolvers();
  const s = await opened({ [EMAIL]: connected() }, { write: async (path, options, save) => { await answer.promise; return save(path, options); } });
  fireEvent.click(box(s, 'Transaction updates'));
  press(s, 'Save preferences'); press(s, 'Saving…');
  assert.deepEqual([button(s, 'Saving…').disabled, button(s, 'Saving…').getAttribute('aria-busy')], [true, 'true']);
  const chosen = { 'Transaction updates': [false, false], 'Support replies': [true, false], 'Transaction emails': [true, false], 'Support reply emails': [true, false] };
  assert.deepEqual(boxes(s), chosen);
  for (const name of Object.keys(chosen)) fireEvent.click(box(s, name));
  assert.deepEqual(boxes(s), chosen);
  await act(async () => answer.resolve()); await settle();
  assert.deepEqual(s.sent, [{ path: IN_APP, method: 'PATCH', body: { transactionUpdates: false, supportUpdates: true } }]);
  assert.deepEqual(boxes(s), { 'Transaction updates': [false, true], 'Support replies': [true, true], 'Transaction emails': [true, false], 'Support reply emails': [true, true] });
});

test('when nothing could be saved every choice is kept, and saving again sends all of it', async () => {
  let down = true;
  const s = await opened({ [EMAIL]: connected() }, { write: async (path, options, save) => { if (down) throw problem('Preferences could not be saved.'); return save(path, options); } });
  fireEvent.click(box(s, 'Transaction emails')); fireEvent.click(box(s, 'Support replies'));
  press(s, 'Save preferences'); await settle();
  // The second request is not even tried, and nothing is said to be saved.
  assert.deepEqual([s.sent.map(entry => entry.path), s.notices], [[IN_APP], [['Preferences could not be saved.', 'error']]]);
  assert.deepEqual([box(s, 'Transaction emails').checked, box(s, 'Support replies').checked, button(s, 'Save preferences').disabled], [false, false, false]);
  down = false; press(s, 'Save preferences'); await settle();
  assert.deepEqual(s.sent.slice(1), [{ path: IN_APP, method: 'PATCH', body: { transactionUpdates: true, supportUpdates: false } }, { path: EMAIL, method: 'PATCH', body: { transactionEmails: false, supportEmails: true } }]);
  assert.deepEqual(s.notices.at(-1), ['Notification preferences saved.', 'success']);
});

test('partial preference saving preserves the remaining edit and does not repeat the successful update', async () => {
  let down = true;
  const s = await opened({ [EMAIL]: connected() }, { write: async (path, options, save) => { if (down && path === EMAIL) throw problem('Email preferences could not be saved.'); return save(path, options); } });
  fireEvent.click(box(s, 'Transaction emails')); fireEvent.click(box(s, 'Support replies'));
  press(s, 'Save preferences'); await settle();
  assert.deepEqual(s.notices, [['Some preferences were saved. Email preferences could not be saved.', 'error']]);
  assert.deepEqual([box(s, 'Transaction emails').checked, box(s, 'Support replies').checked, button(s, 'Save preferences').disabled], [false, false, false]);
  press(s, 'Save preferences'); await settle();
  assert.deepEqual(s.sent.map(entry => entry.path), [IN_APP, EMAIL, EMAIL]);
  // This time nothing was saved, so nothing is said to be.
  assert.deepEqual(s.notices.at(-1), ['Email preferences could not be saved.', 'error']);
  down = false; press(s, 'Save preferences'); await settle();
  assert.deepEqual([s.sent.slice(3), s.notices.at(-1)], [[{ path: EMAIL, method: 'PATCH', body: { transactionEmails: false, supportEmails: true } }], ['Notification preferences saved.', 'success']]);
  assert.equal(button(s, 'Save preferences').disabled, true);
});

test('a choice that is not saved yet stays when the page reads again and when it is left for a while', async () => {
  const s = await opened({ [EMAIL]: connected() });
  fireEvent.click(box(s, 'Transaction emails')); fireEvent.click(box(s, 'Support replies'));
  await again();
  s.show('hidden'); await settle(); s.show('visible'); await settle();
  assert.deepEqual([box(s, 'Transaction emails').checked, box(s, 'Support replies').checked, button(s, 'Save preferences').disabled, s.sent], [false, false, false, []]);
});

// ---------- Email ----------
test('a connected email shows the masked address and its two choices, with no second confirmation step', async () => {
  const s = await opened({ [EMAIL]: connected({ supportEmails: false }) }), email = part(s, 'Preferences');
  assert.ok(email.getByText('Connected') && email.getByText(address));
  assert.deepEqual([box(s, 'Transaction emails'), box(s, 'Support reply emails')].map(input => [input.checked, note(input)]), [[true, 'Confirmed purchases, claims and new earnings.'], [false, 'When the reSystem team answers your ticket.']]);
  assert.ok(!email.queryByText(/reconnect with reID/));
  // A new address in reID is announced, and the connected one stays in use until it is confirmed there.
  s.platform[EMAIL] = connected({ pendingEmail: another, pendingSource: 'REID_PROFILE' });
  await again();
  assert.ok(email.getByText('Connected') && email.getByText(address) && email.getByText(`A new address is waiting for confirmation: ${another}`));
  assert.equal(box(s, 'Transaction emails').disabled, false);
});

test('missing and legacy pending emails explain how to update reID without exposing another email entry or resend flow', async () => {
  const how = 'Add an email address to your reID account, then reconnect with reID to receive email notifications.';
  for (const [status, tag, said] of [
    [mail(), 'Not provided', how],
    [mail({ pendingEmail: address, pendingSource: 'REID_PROFILE' }), 'Waiting for confirmation', `This address is not confirmed yet. ${how}`],
    [mail({ pendingEmail: address, pendingSource: 'INVESTOR_ENTERED', verificationExpiresAt: '2026-01-01T00:00:00Z' }), 'Waiting for confirmation', `This address is not confirmed yet. ${how}`],
  ]) {
    const s = await opened({ [EMAIL]: status }), email = part(s, 'Preferences');
    assert.ok(email.getByText(tag) && email.getByText(said));
    assert.equal(Boolean(email.queryByText(address)), Boolean(status.pendingEmail));
    assert.ok(!email.queryByText('Connected'));
    // Without a confirmed address there is no email to choose.
    assert.deepEqual(Object.keys(boxes(s)), ['Transaction updates', 'Support replies']);
    s.view.unmount();
  }
});

test('email from reID never presents duplicate confirmation, resend, removal or a typed-address form', async () => {
  for (const status of [mail(), mail({ pendingEmail: address, pendingSource: 'REID_PROFILE' }), mail({ pendingEmail: address, pendingSource: 'INVESTOR_ENTERED', verificationExpiresAt: '2026-01-01T00:00:00Z' }), connected(), connected({ pendingEmail: another, pendingSource: 'REID_PROFILE' })]) {
    const s = await opened({ [EMAIL]: status }), preferences = part(s, 'Preferences');
    assert.deepEqual(preferences.getAllByRole('button').map(entry => entry.textContent), ['Save preferences']);
    assert.ok(!preferences.queryByRole('textbox') && !preferences.queryByRole('link') && !s.view.container.querySelector('form, input:not([type="checkbox"])'));
    assert.deepEqual([s.sent, s.asked.filter(path => path.startsWith(EMAIL))], [[], [EMAIL]]);
    s.view.unmount();
  }
});

test('the email block stays hidden while delivery is off or its status cannot be read', async () => {
  for (const status of [connected({ deliveryEnabled: false }), problem('Route unavailable.')]) {
    const s = await opened({ [EMAIL]: status });
    assert.ok(!s.page.queryByText('Email') && !s.page.queryByText(address));
    assert.deepEqual(Object.keys(boxes(s)), ['Transaction updates', 'Support replies']);
    s.view.unmount();
  }
});

test('in-app category opt-outs keep the corresponding email controls disabled', async () => {
  const s = await opened({ [EMAIL]: connected() });
  const state = () => ['Transaction emails', 'Support reply emails'].map(name => [box(s, name).checked, !box(s, name).disabled, note(box(s, name))]);
  const transactions = 'Confirmed purchases, claims and new earnings.', replies = 'When the reSystem team answers your ticket.';
  fireEvent.click(box(s, 'Transaction updates'));
  assert.deepEqual(state(), [[true, false, 'Turn on transaction updates first.'], [true, true, replies]]);
  fireEvent.click(box(s, 'Transaction emails'));
  assert.equal(box(s, 'Transaction emails').checked, true);
  fireEvent.click(box(s, 'Transaction updates')); fireEvent.click(box(s, 'Support replies'));
  assert.deepEqual(state(), [[true, true, transactions], [true, false, 'Turn on support replies first.']]);
  s.view.unmount();
  // The same when it was switched off before.
  const before = await opened({ [EMAIL]: connected(), [IN_APP]: inApp({ transactionUpdates: false }) });
  assert.deepEqual(boxes(before), { 'Transaction updates': [false, true], 'Support replies': [true, true], 'Transaction emails': [true, false], 'Support reply emails': [true, true] });
});

// ---------- When reading fails ----------
test('when only the list fails it says why with Retry, and the preferences still work', async () => {
  const s = await opened({ [LIST]: problem('Updates are resting.') });
  assert.deepEqual([alerts(s), part(s, 'Updates').getAllByRole('alert').length], [['Updates are resting.'], 1]);
  assert.ok(!s.page.queryByText('No notifications yet.') && !s.page.queryByText('This information is unavailable right now.'));
  assert.equal(button(s, 'Mark all as read').disabled, true);
  fireEvent.click(box(s, 'Support replies')); press(s, 'Save preferences'); await settle();
  assert.deepEqual([s.sent.length, s.notices], [1, [['Notification preferences saved.', 'success']]]);
  s.platform[LIST] = list([update('a')]);
  press(s, 'Retry'); await settle();
  assert.deepEqual([alerts(s), titles(s), button(s, 'Mark all as read').disabled], [[], ['Update a'], false]);
});

test('preferences that cannot be read are said to be in their own place, once, and Retry reads both kinds again', async () => {
  for (const failed of [[IN_APP], [EMAIL], [IN_APP, EMAIL]]) {
    const s = await opened(Object.fromEntries(failed.map(path => [path, problem('Preferences are resting.')])));
    assert.deepEqual([alerts(s), part(s, 'Preferences').getAllByRole('alert').length], [['Preferences are resting.'], 1], String(failed));
    // What is known is shown, but half of the answer is no ground for a change.
    assert.deepEqual(boxes(s), failed.includes(IN_APP) ? {} : { 'Transaction updates': [true, false], 'Support replies': [true, false] });
    assert.deepEqual([titles(s).length, button(s, 'Mark all as read').disabled], [2, false]);
    s.platform[IN_APP] = inApp(); s.platform[EMAIL] = connected(); s.asked.length = 0;
    press(s, 'Retry'); await settle();
    assert.deepEqual([[...s.asked].sort(), alerts(s)], [[EMAIL, IN_APP], []]);
    assert.deepEqual(boxes(s), { 'Transaction updates': [true, true], 'Support replies': [true, true], 'Transaction emails': [true, true], 'Support reply emails': [true, true] });
    s.view.unmount();
  }
});

test('one failure is told once: Retry on the list also reads the preferences again', async () => {
  const down = problem('fetch failed. Support reference: ref-1.', { transient: true });
  const s = await opened({ [LIST]: down, [IN_APP]: down, [EMAIL]: down });
  assert.deepEqual(alerts(s), ['We couldn’t load this right now. Your money stays in your reID wallet. Support reference: ref-1.']);
  assert.ok(part(s, 'Preferences').getByText('This information is unavailable right now.'));
  assert.equal(s.page.getAllByRole('button', { name: 'Retry' }).length, 1);
  // It stands on the page, never also in a notice.
  assert.deepEqual([s.notices, notice()], [[], '']);
  Object.assign(s.platform, { [LIST]: list([update('a')]), [IN_APP]: inApp(), [EMAIL]: connected() }); s.asked.length = 0;
  press(s, 'Retry'); await settle();
  assert.deepEqual([[...s.asked].sort(), alerts(s), titles(s), Object.keys(boxes(s)).length], [everything, [], ['Update a'], 4]);
  assert.ok(!s.page.queryByText('This information is unavailable right now.'));
});

test('an ended session offers to reconnect with reID', async () => {
  const s = await opened({ [LIST]: problem('Your session has ended. Connect with reID to continue.', { status: 401 }) });
  assert.equal(s.page.getByRole('link', { name: 'Reconnect with reID' }).getAttribute('href'), '/api/auth/reid/start');
});

test('updates that are already there stay when they cannot be read again, but are no longer marked', async () => {
  const s = await opened();
  s.platform[LIST] = problem('Updates are resting.');
  await again();
  assert.deepEqual([alerts(s), titles(s), button(s, 'Mark all as read').disabled], [['Updates are resting.'], ['Update a', 'Update b'], true]);
});

test('an empty list that cannot be read again no longer says that there is nothing', async () => {
  const s = await opened({ [LIST]: list([]) });
  s.platform[LIST] = problem('Updates are resting.');
  await again();
  assert.deepEqual(alerts(s), ['Updates are resting.']);
  assert.ok(!s.page.queryByText('No notifications yet.'));
});

test('an unavailable preferences source disables both email controls and cannot change cached settings', async () => {
  for (const failed of [IN_APP, EMAIL]) {
    const s = await opened({ [EMAIL]: connected({ supportEmails: false }) });
    fireEvent.click(box(s, 'Transaction updates')); fireEvent.click(box(s, 'Transaction updates'));
    s.platform[failed] = problem('Preferences are resting.');
    await again();
    const kept = { 'Transaction updates': [true, false], 'Support replies': [true, false], 'Transaction emails': [true, false], 'Support reply emails': [false, false] };
    assert.deepEqual([boxes(s), alerts(s)], [kept, ['Preferences are resting.']], failed);
    for (const name of Object.keys(kept)) fireEvent.click(box(s, name));
    press(s, 'Save preferences'); await settle();
    assert.deepEqual([boxes(s), s.sent, button(s, 'Save preferences').disabled], [kept, [], true]);
    s.view.unmount();
  }
});

// ---------- What the styles promise ----------
test('everything on this page is big enough to read and to tap (L5, L6)', () => {
  const css = readFileSync(new URL('../src/styles/invest/notifications.css', import.meta.url), 'utf8');
  const size = (n, unit) => (unit === 'rem' ? n * 16 : Number(n));
  const sizes = [...css.matchAll(/font(?:-size)?: (?:[0-9]{3} )?(?:(?:min|clamp)\()?([0-9.]+)(px|rem)/g)].map(([, n, unit]) => size(n, unit));
  assert.ok(sizes.length > 3 && sizes.every(px => px >= 12), String(sizes));
  const [, tick] = css.match(/^\.iv-tick \{[^}]*min-height: (\d+)px/m);
  assert.ok(Number(tick) >= 44, tick);
  // All of an update is one link, and the button that marks it as read lies on top of that link.
  assert.match(css, /^\.iv-update \{ position: relative;/m);
  assert.match(css, /^\.iv-update__title a::after \{ content: ""; position: absolute; inset: 0; \}$/m);
  assert.match(css, /^\.iv-update \.iv-text-link \{ position: relative; z-index: 1;/m);
});
