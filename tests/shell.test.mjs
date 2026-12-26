// The frame around every signed-in page: header, dock, account, notifications, and the end of a session.
// Approved items kept from the old screens: Q1, Q3, Q8, Q14, Q15, Q17 (now the dock), Q21, Q24, L5, L6.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';
import React from 'react';
import { clientRenderer } from './client-renderer.mjs';
import { investmentPortalEnabled } from '../src/lib/platform/features.ts';
import { notificationLink, notificationPath } from '../src/lib/platform/notification-links.ts';
import { proxyConfig } from '../src/lib/platform/proxy.ts';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://investor.example.invalid/invest/home' });
for (const [key, value] of Object.entries({ window: dom.window, self: dom.window, document: dom.window.document, navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement })) Object.defineProperty(globalThis, key, { value, configurable: true });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { act, cleanup, fireEvent, render, waitFor, within } = await import('@testing-library/react');
const { useSWRConfig } = createRequire(import.meta.url)('swr');
const originalFetch = globalThis.fetch;
// jsdom cannot open pages. The handlers of a link run all the same.
window.addEventListener('click', event => { if (event.target.closest?.('a')) event.preventDefault(); });
afterEach(() => { cleanup(); globalThis.fetch = originalFetch; delete document.documentElement.dataset.sheet; });

// jsdom has no modal dialogs. These two do what a browser does: focus goes to the first thing in the dialog that can
// take it, and back to where it was when the dialog closes. The close event comes a moment later.
const cameFrom = new WeakMap();
Object.assign(dom.window.HTMLDialogElement.prototype, {
  showModal() {
    if (this.open) throw new Error('The dialog is already open.');
    cameFrom.set(this, document.activeElement);
    this.setAttribute('open', '');
    (this.querySelector('a[href],button:not([disabled]),input,select,textarea,[tabindex]') ?? this).focus();
  },
  close() {
    if (!this.open) return;
    this.removeAttribute('open');
    cameFrom.get(this)?.focus?.();
    setTimeout(() => this.dispatchEvent(new window.Event('close')));
  },
});
const later = (ms = 5) => new Promise(resolve => setTimeout(resolve, ms));
/** What the browser does with Escape: ask first, then close unless that was refused. */
async function escape(dialog) {
  const cancel = new window.Event('cancel', { cancelable: true });
  await act(async () => { dialog.dispatchEvent(cancel); if (!cancel.defaultPrevented) dialog.close(); await later(); });
}
const frames = { requestAnimationFrame: run => setTimeout(run, 0), cancelAnimationFrame: id => clearTimeout(id) };

const wallet = `0x${'1'.repeat(40)}`;
const user = { id: 'synthetic-investor', name: 'Synthetic QA', wallet, kycStatus: 'not_requested' };
const reid = 'https://app.reidentity.example';
const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
// next/link without its prefetch prop. data-soft tells it apart from a plain link, which loads the page anew.
const link = ({ href, children, ...rest }) => { delete rest.prefetch; return React.createElement('a', { href, 'data-soft': '', ...rest }, children); };
/** Objects made inside the sandbox have another prototype. Only their contents matter. */
const plain = value => JSON.parse(JSON.stringify(value));
const page = (items = [], extra = {}) => ({ data: { items, nextCursor: null }, ...extra });
const notice = (id, extra = {}) => ({ id, userId: user.id, eventKey: `event:${id}`, title: `Update ${id}`, body: `Body ${id}`, href: '/invest/activity', readAt: null, createdAt: '2026-12-07T08:00:00Z', ...extra });

function shell({ path = '/invest/home', portal = true, live = true, kycStatus = 'not_requested', session = null, name = user.name, notifications = page(), api = async () => ({}), children = React.createElement('main', null, 'Page body') } = {}) {
  const notices = [], warmed = [], went = [];
  const place = { path };
  const { InvestorShell, useDockOffer } = clientRenderer({
    './PlatformProvider': {
      usePlatform: () => ({ user: { ...user, name, kycStatus }, live, portal, session, approvalOrigin: reid, prefetch: paths => warmed.push(...paths), notify: (message, options) => notices.push({ message, kind: options?.kind ?? 'error' }) }),
      useResource: () => ({ mutate: async () => {}, ...(typeof notifications === 'function' ? notifications() : notifications) }),
    },
    '../ActionFeedback': { useActionFeedback: () => ({ notify: (message, options) => notices.push({ message, kind: options?.kind ?? 'error' }), registerDialog: () => () => {}, available: true }) },
    'next/navigation': { usePathname: () => place.path, useRouter: () => ({ replace: to => went.push(['replace', to]), refresh: () => went.push(['refresh']) }) },
    'next/link': link,
    '@/lib/platform/client': { api },
  }, {}, {}, frames).load('src/components/invest/Shell.tsx');
  const tree = body => React.createElement(InvestorShell, null, body ?? children);
  const view = render(tree());
  return { view, notices, warmed, went, useDockOffer, go: (to, body) => { place.path = to; view.rerender(tree(body)); } };
}
const header = view => view.getByRole('navigation', { name: 'Investor navigation' });
const dock = view => view.getByRole('navigation', { name: 'Main tabs' });
const links = area => [...area.querySelectorAll('a')].map(a => [a.textContent, a.getAttribute('href')]);
const accountButton = view => view.getByRole('button', { name: /^Account menu for Synthetic QA/ });
const openAccount = view => { fireEvent.click(accountButton(view)); return view.getByRole('dialog', { name: 'Account' }); };
const openUpdates = view => { fireEvent.click(view.getByRole('button', { name: /^Notifications/ })); return view.getByRole('dialog', { name: 'Notifications' }); };
const markRead = async view => { const sheet = openUpdates(view); await act(async () => { fireEvent.click(within(sheet).getByRole('button', { name: 'Mark read' })); }); };
// Compared as yes or no: a failed comparison would print the whole page.
const closed = view => waitFor(() => assert.ok(!view.queryByRole('dialog'), 'the sheet is closed'));

// ---------- Header and navigation ----------
test('the header lists the pages in their order, with Referrals after My earnings only when the portal is on', () => {
  const pages = [['Home', '/invest/home'], ['Explore', '/invest/explore'], ['My earnings', '/invest/earnings'], ['Referrals', '/invest/referrals'], ['Wallet', '/invest/wallet'], ['Activity', '/invest/activity'], ['Support', '/invest/support']];
  const { view } = shell();
  assert.deepEqual(links(header(view)), pages);
  assert.equal(view.getByRole('link', { name: 'reSystem Investment dashboard' }).getAttribute('href'), '/invest/home');
  cleanup();
  const off = shell({ portal: false }).view;
  assert.deepEqual(links(header(off)), pages.filter(([label]) => label !== 'Referrals'));
  openAccount(off);
  assert.ok(!off.container.querySelector('a[href="/invest/referrals"]'), 'nothing leads to Referrals while the portal is off');
});

test('the current page is marked once in the header and once in the dock; other pages belong to the one they are reached from (Q17)', () => {
  const cases = [
    ['/invest/home', 'Home', 'Home'], ['/invest/explore', 'Explore', 'Explore'], ['/invest/products/p1', 'Explore', 'Explore'],
    ['/invest/earnings', 'My earnings', 'Earnings'], ['/invest/referrals', 'Referrals', 'More'], ['/invest/wallet', 'Wallet', 'Wallet'],
    ['/invest/deposit', 'Wallet', 'Wallet'], ['/invest/withdraw', 'Wallet', 'Wallet'], ['/invest/marketplace', 'Wallet', 'Wallet'],
    ['/invest/activity', 'Activity', 'More'], ['/invest/support', 'Support', 'More'], ['/invest/notifications', undefined, 'More'],
  ];
  for (const [path, inHeader, inDock] of cases) {
    const { view } = shell({ path });
    assert.deepEqual([...header(view).querySelectorAll('[aria-current="page"]')].map(a => a.textContent), inHeader ? [inHeader] : [], path);
    const tabs = [...dock(view).querySelectorAll('a,button')], current = tabs.filter(tab => tab.hasAttribute('aria-current'));
    assert.deepEqual(current.map(tab => tab.textContent), [inDock], path);
    // The blue marker stands behind the same tab.
    assert.equal(dock(view).style.getPropertyValue('--at'), String(tabs.indexOf(current[0])), path);
    cleanup();
  }
});

test('on phones the dock leads to the four main pages, and More opens the account sheet with every other page', async () => {
  const { view } = shell({ path: '/invest/activity', notifications: page([notice('a'), notice('b'), notice('c', { readAt: '2026-12-01T00:00:00Z' })]) });
  assert.deepEqual(links(dock(view)), [['Home', '/invest/home'], ['Explore', '/invest/explore'], ['Earnings', '/invest/earnings'], ['Wallet', '/invest/wallet']]);
  const more = within(dock(view)).getByRole('button', { name: 'More' });
  assert.equal(more.getAttribute('aria-haspopup'), 'dialog');
  fireEvent.click(more);
  assert.equal(more.getAttribute('aria-expanded'), 'true');
  const sheet = view.getByRole('dialog', { name: 'Account' });
  assert.deepEqual(links(sheet), [
    ['Activity', '/invest/activity'], ['Referrals', '/invest/referrals'], ['Notifications2 new', '/invest/notifications'], ['Support', '/invest/support'],
    ['Resale marketplaceComing soon', '/invest/marketplace'], ['Back to website', '/'],
  ]);
  assert.deepEqual([...sheet.querySelectorAll('[aria-current="page"]')].map(a => a.textContent), ['Activity']);
  // Wide screens have these pages in the header or behind the bell, so the sheet does not repeat them there.
  const repeated = [...sheet.querySelectorAll('.iv-menu__page')].map(li => li.querySelector('a').getAttribute('href'));
  assert.deepEqual(repeated, ['/invest/activity', '/invest/referrals', '/invest/notifications', '/invest/support']);
  assert.match(css('@media (min-width: 1120px)', 'src/styles/invest/shell.css'), /\.iv-menu__page \{ display: none; \}/);
});

test('pages open faster: pointing at or tabbing to a link reads its data ahead, and odd links are left alone', () => {
  const body = React.createElement('main', null, React.createElement('a', { href: 'https://elsewhere.example.invalid/invest/wallet' }, 'Elsewhere'), React.createElement('a', { href: 'http://[' }, 'Broken'));
  const { view, warmed } = shell({ path: '/invest/home', children: body });
  fireEvent.pointerOver(within(header(view)).getByRole('link', { name: 'Explore' }));
  assert.deepEqual(warmed, ['projects', 'multichain/portfolio']);
  fireEvent.focus(within(dock(view)).getByRole('link', { name: 'Wallet' }));
  assert.deepEqual(warmed.slice(2), ['multichain/wallet', 'multichain/portfolio']);
  fireEvent.pointerOver(view.getByRole('link', { name: 'Elsewhere' }));
  fireEvent.pointerOver(view.getByRole('link', { name: 'Broken' }));
  fireEvent.pointerOver(accountButton(view));
  assert.equal(warmed.length, 4);
});

test('a page can put its main action above the dock, and it leaves with the page (Q8)', () => {
  let useDockOffer;
  const offer = { name: 'Synthetic Project', text: '25 USDT per share', label: 'Buy shares', href: '#invest' };
  function Product({ shown = true }) { useDockOffer(shown ? offer : null); return React.createElement('main', null, 'Project'); }
  const kit = shell({ path: '/invest/products/p1' }); useDockOffer = kit.useDockOffer;
  const { view, go } = kit, row = view.container.querySelector('.dock__offer');
  assert.equal(row.hasAttribute('inert'), true);
  assert.ok(!row.querySelector('a'), 'nothing is offered before a page asks for it');
  go('/invest/products/p1', React.createElement(Product));
  assert.equal(row.hasAttribute('inert'), false);
  assert.match(row.textContent, /Synthetic Project25 USDT per share/);
  assert.equal(within(row).getByRole('link', { name: 'Buy shares' }).getAttribute('href'), '#invest');
  // While it folds away the words stay, but nothing in it can be reached.
  go('/invest/products/p1', React.createElement(Product, { shown: false }));
  assert.equal(row.hasAttribute('inert'), true);
  assert.match(row.textContent, /Synthetic Project/);
  go('/invest/products/p1', React.createElement(Product));
  assert.equal(row.hasAttribute('inert'), false);
  go('/invest/wallet', React.createElement('main', null, 'Wallet'));
  assert.equal(row.hasAttribute('inert'), true);
  assert.equal(view.container.querySelector('.dock').dataset.offer, undefined);
});

test('while investing is unavailable one plain banner says so (Q14)', () => {
  const { view } = shell({ live: false });
  assert.deepEqual(view.getAllByRole('status').map(status => status.textContent), ['Investing is temporarily unavailable. Contact Support if this continues.']);
  assert.doesNotMatch(view.container.textContent, /backend|not configured|Read-only/);
  assert.ok(view.getByText('Page body'), 'the page stays below it');
  cleanup();
  assert.ok(!shell().view.queryByRole('status'));
});

// ---------- Account ----------
test('the account sheet names the networks as test networks and never says "INFRA coming soon" (Q1, Q15)', () => {
  const { view } = shell();
  const pill = openAccount(view).querySelector('.iv-network');
  assert.equal(pill.textContent, 'Test network · BNB · Ethereum · TRON');
  assert.equal(pill.getAttribute('title'), 'Test networks: BNB Smart Chain testnet, Ethereum Sepolia and TRON Nile. Send test USDT only.');
  assert.doesNotMatch(view.container.innerHTML, /INFRA|testnets/i);
  // Only the resale marketplace is announced as coming soon.
  assert.deepEqual(view.getAllByText(/coming soon/i).map(tag => tag.closest('a')?.getAttribute('href')), ['/invest/marketplace']);
  for (const file of ['Shell', 'InvestorUI']) assert.doesNotMatch(read(`src/components/invest/${file}.tsx`), /INFRA/, file);
});

test('the account sheet uses plain verification labels (Q3)', () => {
  const cases = [
    [{ kycStatus: 'approved' }, 'Verified'],
    [{ kycStatus: 'pending' }, 'Verification in progress'],
    [{ kycStatus: 'rejected' }, 'Verification declined – contact Support'],
    [{ kycStatus: 'not_requested' }, 'Not verified – verify in reID to buy'],
    [{ kycStatus: 'incomplete' }, 'Not verified – verify in reID to buy'],
    // The live session status wins over the sign-in snapshot.
    [{ kycStatus: 'not_requested', session: { user: { kycStatus: 'approved' } } }, 'Verified'],
    // When the backend says KYC is not required, or the portal is off with today's backend, nothing asks to verify.
    [{ kycStatus: 'not_requested', session: { user: { kycStatus: 'not_requested', kycRequired: false } } }, 'Not verified'],
    [{ kycStatus: 'not_requested', portal: false }, 'Not verified'],
    [{ kycStatus: 'pending', portal: false, session: { user: { kycStatus: 'pending', kycRequired: true } } }, 'Verification in progress'],
  ];
  for (const [options, label] of cases) {
    const { view } = shell(options), sheet = openAccount(view);
    assert.ok(within(sheet).getByText(label, { exact: true }), `${JSON.stringify(options)} → ${label}`);
    assert.doesNotMatch(sheet.textContent, /Verification: |not_requested|incomplete/);
    cleanup();
  }
});

test('the account button shows who is signed in, and the sheet shows the whole wallet address with Copy', () => {
  const { view } = shell({ name: 'alexandrina  konstantinopolous-fernandez smith' });
  const button = view.getByRole('button', { name: /^Account menu for alexandrina/ });
  assert.equal(button.querySelector('b').textContent, 'AK');
  assert.match(button.textContent, /Connected with reID/);
  fireEvent.click(button);
  const sheet = view.getByRole('dialog', { name: 'Account' });
  assert.equal(sheet.querySelector('code').textContent, wallet);
  assert.ok(within(sheet).getByRole('button', { name: 'Copy address' }));
});

test('Sign out ends the session on the server first, and says so when that could not be confirmed', async () => {
  const calls = [];
  const signOut = async view => { const sheet = openAccount(view); await act(async () => { fireEvent.click(within(sheet).getByRole('button', { name: 'Sign out' })); }); };
  const { view, went, notices } = shell({ api: async (path, options) => { calls.push([path, options?.method]); return {}; } });
  await signOut(view);
  assert.deepEqual(calls, [['auth/logout', 'POST']]);
  assert.deepEqual(went, [['replace', '/invest'], ['refresh']]);
  assert.deepEqual(notices, []);
  cleanup();
  const failing = shell({ api: async () => { throw new Error('offline'); } });
  await signOut(failing.view);
  assert.deepEqual(failing.went, [], 'a failed sign-out never looks like a finished one');
  assert.deepEqual(failing.notices, [{ message: 'Sign out could not be confirmed. Please retry.', kind: 'error' }]);
  cleanup();
  // Without the platform the session cookie is cleared by the site itself.
  const sent = [], submit = window.HTMLFormElement.prototype.submit;
  window.HTMLFormElement.prototype.submit = function () { sent.push([this.method, new URL(this.action).pathname]); this.remove(); };
  try {
    const offline = shell({ live: false, api: async () => { throw new Error('must not be called'); } });
    await signOut(offline.view);
    assert.deepEqual(sent, [['post', '/api/auth/reid/logout']]);
  } finally { window.HTMLFormElement.prototype.submit = submit; }
});

// ---------- The two sheets ----------
test('the bell and the account button say what they are and what they open; unread updates are announced (Q24)', () => {
  const { view } = shell({ notifications: page([notice('a'), notice('b'), notice('c', { readAt: '2026-12-01T00:00:00Z' })]) });
  const bell = view.getByRole('button', { name: 'Notifications, 2 unread' });
  assert.equal(bell.querySelector('i').getAttribute('aria-hidden'), 'true');
  for (const button of [bell, accountButton(view)]) {
    assert.equal(button.getAttribute('aria-haspopup'), 'dialog');
    assert.equal(button.getAttribute('aria-expanded'), 'false');
  }
  cleanup();
  const none = shell().view.getByRole('button', { name: 'Notifications' });
  assert.ok(!none.querySelector('i'), 'no dot without anything unread');
});

test('opening a sheet moves focus into it; Escape, the close button and a tap outside close it and return focus (Q24)', async () => {
  const { view } = shell();
  const ways = [
    ['Escape', sheet => escape(sheet)],
    ['Close', async sheet => { fireEvent.click(within(sheet).getByRole('button', { name: 'Close' })); }],
    ['outside', async sheet => { fireEvent.click(sheet); }],
  ];
  for (const name of ['Account', 'Notifications']) for (const [way, close] of ways) {
    const button = name === 'Account' ? accountButton(view) : view.getByRole('button', { name: 'Notifications' });
    button.focus(); fireEvent.click(button);
    const sheet = view.getByRole('dialog', { name });
    assert.equal(button.getAttribute('aria-expanded'), 'true');
    assert.ok(sheet.contains(document.activeElement), `${name}: focus is inside`);
    assert.equal(document.documentElement.dataset.sheet, '', 'the page behind does not scroll');
    fireEvent.click(sheet.querySelector('.sheet__body'));
    assert.equal(button.getAttribute('aria-expanded'), 'true', 'a tap inside keeps it open');
    await close(sheet);
    assert.equal(button.getAttribute('aria-expanded'), 'false', `${name}: ${way}`);
    await closed(view);
    assert.ok(document.activeElement === button, `${name}: ${way} returns focus`);
    assert.equal(document.documentElement.dataset.sheet, undefined);
  }
});

test('a sheet belongs to the page it was opened on: a link or the back button closes it, and it never opens again by itself', async () => {
  const { view, go } = shell({ path: '/invest/wallet', notifications: page([notice('a')]) });
  const link = within(openUpdates(view)).getByRole('link', { name: 'Update a' });
  fireEvent.click(link);
  await closed(view);
  // Back with a sheet open, then forward again.
  openAccount(view);
  go('/invest/home');
  await closed(view);
  go('/invest/wallet');
  assert.equal(accountButton(view).getAttribute('aria-expanded'), 'false', 'coming back does not open it again');
  assert.ok(!view.queryByRole('dialog'));
  // The same page can still open it.
  assert.ok(openAccount(view));
});

test('Back to website leaves the dashboard with a real page load, so its private data goes and the back button works', async () => {
  const { view } = shell(), sheet = openAccount(view);
  const site = within(sheet).getByRole('link', { name: 'Back to website' });
  assert.equal(site.getAttribute('href'), '/');
  assert.equal(site.hasAttribute('data-soft'), false, 'React would keep the dashboard hidden, and its data cannot be brought back');
  assert.ok(within(sheet).getByRole('link', { name: 'Support' }).hasAttribute('data-soft'), 'pages of the dashboard still open in place');
  fireEvent.click(site);
  await closed(view);
});

// ---------- Notifications ----------
test('the notifications sheet shows the five newest updates and links each to its own page (Q21)', async () => {
  const items = [
    notice('n1', { title: 'Purchase confirmed', body: 'Your shares are in your wallet.', eventKey: 'intent:i1:CONFIRMED' }),
    notice('n2', { title: 'Ticket answered', href: '/support/s1' }), notice('n3', { title: 'Old', href: '/projects/p1', readAt: '2026-12-01T00:00:00.000Z' }),
    notice('n4', { title: 'Choose', href: '/invest/referrals', eventKey: 'referral:choice:c1' }), notice('n5', { title: 'Strange', href: 'https://attacker.invalid/phish' }), notice('n6', { title: 'Sixth' }),
  ];
  const { view } = shell({ notifications: page(items) }), sheet = openUpdates(view);
  assert.deepEqual(links(sheet), [
    ['Purchase confirmed', '/invest/activity?intent=i1'], ['Ticket answered', '/invest/support?ticket=s1'], ['Old', '/invest/products/p1'],
    ['Choose', '/invest/referrals'], ['Strange', '/invest/activity'], ['View all notifications', '/invest/notifications'],
  ]);
  assert.ok(within(sheet).getByText('Your shares are in your wallet.'));
  assert.equal(within(sheet).getAllByRole('button', { name: 'Mark read' }).length, 4, 'a read update has nothing to mark');
  fireEvent.click(within(sheet).getByRole('link', { name: 'View all notifications' }));
  await closed(view);
});

test('Mark read shows no message when it works; only a failure is reported (Q24)', async () => {
  const calls = [], refreshed = [];
  const fresh = page([notice('n1', { readAt: '2026-12-07T09:00:00Z' })]).data;
  const working = shell({ notifications: page([notice('n1')], { mutate: async (value, options) => { refreshed.push([await value, options]); } }), api: async (path, options) => { calls.push([path, options?.method]); return path === 'notifications' ? fresh : {}; } });
  await markRead(working.view);
  assert.deepEqual(calls, [['notifications/n1/read', 'PATCH'], ['notifications', undefined]]);
  assert.deepEqual(plain(refreshed), [[fresh, { revalidate: false, throwOnError: true }]], 'the list is replaced with what the platform says now');
  assert.deepEqual(working.notices, []);
  cleanup();
  const cases = [
    [async () => { throw new Error('offline'); }, async () => {}, 'Could not mark the notification as read.'],
    // Marked, but the list could not be read again: never called a failure.
    [async () => ({}), async () => { throw new Error('offline'); }, 'The notification was marked as read. Refresh to see its updated status.'],
  ];
  for (const [api, mutate, message] of cases) {
    const { view, notices } = shell({ notifications: page([notice('n1')], { mutate }), api });
    await markRead(view);
    assert.deepEqual(notices, [{ message, kind: 'error' }]);
    cleanup();
  }
});

test('notifications that cannot be shown say why in plain words, and a failure offers Retry (Q14)', () => {
  let retried = 0;
  const failed = openUpdates(shell({ notifications: { data: undefined, error: new Error('x'), mutate: async () => { retried++; } } }).view);
  assert.equal(within(failed).getByRole('alert').querySelector('p').textContent, 'We couldn’t load your notifications right now.');
  fireEvent.click(within(failed).getByRole('button', { name: 'Retry' }));
  assert.equal(retried, 1);
  assert.ok(within(failed).getByRole('link', { name: 'View all notifications' }));
  cleanup();
  assert.equal(within(openUpdates(shell({ notifications: { data: undefined } }).view)).getByRole('status').textContent, 'Loading notifications…');
  cleanup();
  assert.ok(within(openUpdates(shell().view)).getByText('No updates yet.'));
  cleanup();
  const offline = openUpdates(shell({ live: false, notifications: { data: undefined } }).view);
  assert.ok(within(offline).getByText('Notifications are unavailable right now.'));
  assert.doesNotMatch(offline.textContent, /not configured|Platform service/);
});

test('notifications route by destination with matching link labels, and unknown kinds stay safe (Q21)', () => {
  const cases = [
    // Older INFRA /transactions links never appear in the multichain Activity list, so they ask it to find nothing.
    [['/transactions/abc'], '/invest/activity', 'View activity'],
    [['/invest/activity', 'intent:abc123:CONFIRMED'], '/invest/activity?intent=abc123', 'View transaction'],
    [['/support/t1'], '/invest/support?ticket=t1', 'Open ticket'],
    [['/projects/p1'], '/invest/products/p1', 'View project'],
    // Backend referral notices (feat/referral-notices): exact event keys, href /invest/referrals.
    [['/invest/referrals', 'referral:choice:c1'], '/invest/referrals', 'Choose payout'],
    [['/invest/activity', 'referral:choice:c1'], '/invest/referrals', 'Choose payout'],
    [['/invest/referrals', 'referral:cash-paid:k1'], '/invest/referrals', 'View referrals'],
    [['/invest/referrals', 'referral:cash-rejected:k1'], '/invest/referrals', 'View referrals'],
    [['/invest/activity', 'referral:cash-rejected:k1'], '/invest/referrals', 'View referrals'],
    // Unknown referral-like keys still follow only a known href, never a guess.
    [['/invest/activity', 'referral:other:k1'], '/invest/activity', 'View activity'],
    [['/invest/referrals', 'referral:other:k1'], '/invest/referrals', 'View referrals'],
    [['/invest/activity', 'commission:c1'], '/invest/activity', 'View activity'],
    [['/referrals'], '/invest/referrals', 'View referrals'],
    [['/invest/activity'], '/invest/activity', 'View activity'],
    [['https://attacker.invalid/phish', 'something:new'], '/invest/activity', 'View activity'],
    [['javascript:alert(1)'], '/invest/activity', 'View activity'],
    [['/transactions/../../x'], '/invest/activity', 'View activity'],
    [['/invest/activity', 'intent:bad id:CONFIRMED'], '/invest/activity', 'View activity'],
  ];
  for (const [[href, key], path, label] of cases) {
    assert.deepEqual(notificationLink(href, key), { path, label }, `${href} ${key}`);
    assert.equal(notificationPath(href, key), path);
  }
  assert.deepEqual(notificationLink('/invest/activity', null), { path: '/invest/activity', label: 'View activity' });
});

// ---------- The end of a session ----------
const signedIn = { authenticated: true, kind: 'investor', user: { id: user.id, walletAddress: wallet }, csrfToken: 'synthetic' };
const ended = view => view.findByRole('heading', { name: 'Your session has ended', level: 1 });
const holds = (cache, field) => [...cache.values()].some(entry => entry.data?.[field] !== undefined);
function session(Screen, props = {}) {
  const runtime = clientRenderer();
  const provider = runtime.load('src/components/invest/PlatformProvider.tsx');
  const { api } = runtime.load('src/lib/platform/client.ts');
  const tree = React.createElement(provider.PlatformProvider, { user, live: true, approvalOrigin: reid, ...props }, React.createElement(() => Screen(provider)));
  return { view: render(tree), api };
}

test('an expired session at once replaces every private page, empties its data and says how to continue', async () => {
  let cache, late;
  globalThis.fetch = async url => {
    if (String(url).endsWith('/auth/session')) return Response.json(signedIn);
    if (String(url).endsWith('/slow')) return new Promise(resolve => { late = resolve; });
    if (String(url).endsWith('/wallet')) return Response.json({}, { status: 401 });
    return Response.json({ label: 'Private synthetic holding' });
  };
  const { view, api } = session(({ useResource }) => {
    cache = useSWRConfig().cache;
    const data = useResource('portfolio', 0); useResource('slow', 0);
    return React.createElement('p', null, data.data?.label || 'Loading private');
  });
  await view.findByText('Private synthetic holding');
  assert.ok(holds(cache, 'label'));
  await act(async () => { await assert.rejects(api('wallet')); });
  await ended(view);
  assert.ok(!view.queryByText('Private synthetic holding'));
  assert.ok(view.getByText('Connect with reID again to continue.'));
  assert.equal(view.getByRole('link', { name: 'Connect with reID' }).getAttribute('href'), '/invest');
  assert.ok(!view.queryByRole('navigation'));
  await act(async () => { late(Response.json({ label: 'Late private record' })); });
  await waitFor(() => assert.equal(holds(cache, 'label'), false, 'an answer that arrives late is not kept'));
});

test('data read ahead before the session ended cannot come back afterwards', async () => {
  let complete, cache;
  globalThis.fetch = async url => (String(url).endsWith('/slow') ? new Promise(resolve => { complete = resolve; }) : Response.json({}, { status: 401 }));
  const { view, api } = session(({ usePlatform }) => {
    cache = useSWRConfig().cache;
    const { prefetch } = usePlatform();
    return React.createElement('button', { onClick: () => prefetch(['slow']) }, 'Warm next page');
  }, { initialSession: signedIn });
  fireEvent.click(view.getByRole('button', { name: 'Warm next page' }));
  await waitFor(() => assert.equal(typeof complete, 'function'));
  await act(async () => { await assert.rejects(api('wallet')); });
  await ended(view);
  await act(async () => { complete(Response.json({ private: 'late' })); });
  assert.equal(holds(cache, 'private'), false);
});

test('a session that belongs to another user, or to nobody, ends this one and clears what it had read', async () => {
  for (const next of [{ ...signedIn, user: { ...signedIn.user, id: 'another-user' } }, { ...signedIn, user: { ...signedIn.user, walletAddress: `0x${'2'.repeat(40)}` } }, { authenticated: false, kind: null, user: null, csrfToken: 'synthetic' }]) {
    let update, cache;
    globalThis.fetch = async () => Response.json({ private: 'previous-user' });
    const { view } = session(({ useResource }) => {
      ({ mutate: update, cache } = useSWRConfig());
      return React.createElement('p', null, useResource('portfolio', 0).data?.private || 'Loading');
    }, { initialSession: signedIn });
    await view.findByText('previous-user');
    await act(async () => { await update('platform-session', next, { revalidate: false }); });
    await ended(view);
    assert.ok(!view.queryByText('previous-user'));
    await waitFor(() => assert.equal(holds(cache, 'private'), false));
    cleanup();
  }
});

test('a service outage keeps the page and does not end the session', async () => {
  globalThis.fetch = async url => (String(url).endsWith('/auth/session') ? Response.json(signedIn) : Response.json({}, { status: 503 }));
  const { view, api } = session(() => React.createElement('p', null, 'Private screen'));
  await act(async () => { await assert.rejects(api('wallet')); });
  assert.ok(view.getByText('Private screen'));
  assert.ok(!view.queryByRole('heading', { name: 'Your session has ended' }));
});

// ---------- INVESTMENT_PORTAL_ENABLED off (production until the portal backend ships) ----------
test('the Investment Portal flag is server-side, off by default and on only for exactly "true"', () => {
  assert.equal(investmentPortalEnabled({}), false);
  for (const value of ['', 'false', '1', 'TRUE', 'yes', ' true']) assert.equal(investmentPortalEnabled({ INVESTMENT_PORTAL_ENABLED: value }), false, value);
  assert.equal(investmentPortalEnabled({ INVESTMENT_PORTAL_ENABLED: 'true' }), true);
  const env = { PLATFORM_API_BASE: 'http://127.0.0.1:3005/v1', PLATFORM_APP_ORIGIN: 'https://localhost:3002' };
  assert.equal(proxyConfig(env).portal, false);
  assert.equal(proxyConfig({ ...env, INVESTMENT_PORTAL_ENABLED: 'true' }).portal, true);
  const example = read('.env.example');
  assert.match(example, /^INVESTMENT_PORTAL_ENABLED=$/m);
  assert.doesNotMatch(example, /NEXT_PUBLIC_INVESTMENT_PORTAL/);
  for (const file of ['Shell', 'InvestorUI', 'PlatformProvider', 'Product', 'Checkout']) assert.doesNotMatch(read(`src/components/invest/${file}.tsx`), /process\.env|lib\/platform\/features/, file);
  assert.match(read('src/app/invest/(authenticated)/layout.tsx'), /portal=\{investmentPortalEnabled\(\)\}/);
});

test('pages get the flag from the provider, and it is off unless the server says otherwise', () => {
  const { PlatformProvider, usePlatform } = clientRenderer().load('src/components/invest/PlatformProvider.tsx');
  const seen = [];
  function Probe() { seen.push(usePlatform().portal); return null; }
  for (const props of [{}, { portal: true }]) { render(React.createElement(PlatformProvider, { user, live: false, approvalOrigin: reid, ...props }, React.createElement(Probe))); cleanup(); }
  assert.deepEqual([seen[0], seen.at(-1)], [false, true]);
});

// ---------- What the styles promise ----------
/** The rules inside one @media block. */
function css(query, file) {
  const text = read(file), from = text.indexOf(`${query} {`);
  assert.ok(from >= 0, `${query} in ${file}`);
  let depth = 0;
  for (let i = text.indexOf('{', from); i < text.length; i++) {
    if (text[i] === '{') depth++;
    if (text[i] === '}' && !--depth) return text.slice(from, i);
  }
  throw new Error('Unbalanced stylesheet');
}
const rule = (text, selector) => text.split('\n').find(line => line.trim().startsWith(`${selector} {`)) ?? '';
const px = (text, selector, property) => { const [, n, unit] = rule(text, selector).match(new RegExp(`[{;] ?${property}: ([0-9.]+)(px|rem)`)) ?? []; return unit === 'rem' ? n * 16 : Number(n); };

test('everything in the frame is big enough to tap and to read (L5, L6)', () => {
  const shellCss = read('src/styles/invest/shell.css'), chrome = read('src/styles/chrome.css'), base = read('src/styles/base.css');
  for (const [text, selector, property] of [
    [shellCss, '.iv-notification', 'width'], [shellCss, '.iv-notification', 'height'], [shellCss, 'button.iv-text-link', 'min-height'], [shellCss, '.iv-menu a', 'min-height'],
    [shellCss, '.action-toast button', 'width'], [shellCss, '.action-toast button', 'height'], [chrome, '.dock nav a, .dock nav button', 'height'], [chrome, '.logo', 'min-height'],
    [base, '.cell', 'width'], [base, '.cell', 'height'], [base, '.chip', 'min-height'], [base, '.chip', 'min-width'], [base, '.btn', 'min-height'],
  ]) assert.ok(px(text, selector, property) >= 44, `${selector} ${property} is ${px(text, selector, property)}`);
  for (const file of ['base.css', 'chrome.css', 'invest/shell.css', 'invest/home.css', 'invest/activity.css', 'invest/referrals.css']) {
    for (const [, n, unit] of read(`src/styles/${file}`).matchAll(/font(?:-size)?: (?:[0-9]{3} )?([0-9.]+)(px|rem)/g)) assert.ok((unit === 'rem' ? n * 16 : n) >= 12, `${file}: ${n}${unit}`);
  }
});

test('people who ask for less motion get none', () => {
  const calm = css('@media (prefers-reduced-motion: reduce)', 'src/styles/base.css');
  assert.match(calm, /\*, \*::before, \*::after \{[^}]*transition-duration: 0\.01ms !important;[^}]*animation-duration: 0\.01ms !important;/);
  assert.match(calm, /html \{ scroll-behavior: auto; \}/);
});
