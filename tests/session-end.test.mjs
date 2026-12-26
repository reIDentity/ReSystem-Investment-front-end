// The end of a session while a page is open: every signed-in page makes way for one screen with one way on,
// nothing private stays on it or in memory, and nothing that comes late covers it.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';
import React from 'react';
import { clientRenderer } from './client-renderer.mjs';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://investor.example.invalid/invest/home' });
for (const [key, value] of Object.entries({ window: dom.window, self: dom.window, document: dom.window.document, navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement })) Object.defineProperty(globalThis, key, { value, configurable: true });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { act, cleanup, fireEvent, render, within } = await import('@testing-library/react');
const require = createRequire(import.meta.url);
const { SWRConfig, useSWRConfig } = require('swr');
const originalFetch = globalThis.fetch;
afterEach(() => { cleanup(); globalThis.fetch = originalFetch; });

// jsdom has no modal dialogs. These two do what the pages rely on; the close event comes a moment later, as in a browser.
Object.assign(dom.window.HTMLDialogElement.prototype, {
  showModal() { this.setAttribute('open', ''); },
  close() { if (!this.open) return; this.removeAttribute('open'); setTimeout(() => this.dispatchEvent(new window.Event('close'))); },
});
const frames = { requestAnimationFrame: run => setTimeout(run, 0), cancelAnimationFrame: id => clearTimeout(id) };
/** `data-soft` marks a link that changes the page without loading it anew. */
const link = ({ href, children, ...rest }) => { delete rest.prefetch; return React.createElement('a', { href, 'data-soft': '', ...rest }, children); };

// ---------- The pages ----------
const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const ROUTES = 'src/app/invest/(authenticated)';
/** Every signed-in page, found by its route, so that a new one is tested here from its first day. */
const pages = readdirSync(new URL(`../${ROUTES}`, import.meta.url), { recursive: true }).filter(file => file.endsWith('page.tsx')).sort().map(file => {
  const [, name, from] = read(`${ROUTES}/${file}`).match(/import \{ (Investor\w+) \} from "@\/(components\/invest\/\w+)"/);
  return { path: `/invest/${file.replace('/page.tsx', '').replace('[slug]', 'p1')}`, name, file: `src/${from}.tsx` };
});

// ---------- What the platform knows about this investor ----------
const wallet = `0x${'1'.repeat(40)}`, contract = `0x${'ab'.repeat(20)}`, at = '2026-12-07T08:00:00Z';
const user = { id: 'synthetic-investor', name: 'Synthetic QA', wallet, kycStatus: 'approved' };
const signedIn = { authenticated: true, kind: 'investor', user: { id: user.id, walletAddress: wallet, kycStatus: 'approved', kycRequired: false }, csrfToken: 'synthetic' };
const bnb = { chainId: 97, network: 'bsc-testnet' }, named = { ...bnb, name: 'BNB Smart Chain Testnet' };
const list = (...items) => ({ items, nextCursor: null });
const project = { id: 'p1', title: 'Synthetic Project', description: 'A synthetic project.', deploymentMode: 'MULTICHAIN', maxFractions: '1000', minBlocks: 1, listingStatus: 'LIVE', media: [] };
const ticket = { id: 't1', subject: 'Synthetic question', status: 'OPEN', createdAt: at, updatedAt: at, messages: [{ id: 'm1', authorId: user.id, body: 'Synthetic words', createdAt: at }], nextMessageCursor: null };
const platform = {
  'auth/session': signedIn,
  projects: list(project),
  'projects/p1': project,
  'projects/p1/supply': { projectId: 'p1', maxFractions: '1000', reservedBlocks: '300', saleable: '700', sold: '50', pendingReservations: '0', available: '650', issuedOnChains: '50',
    chains: [{ ...named, status: 'DEPLOYED', contract, explorerUrl: null, issued: '50', chainCap: null, saleOpen: true }],
    phases: [{ number: 1, name: 'Seed', status: 'ACTIVE', whitelist: false, blocks: '700', sold: '50', reserved: '0', available: '650', priceUsdtMicros: '25000000', startsAt: null, endsAt: null, tier: 'SEED', requiresHni: false }] },
  'projects/p1/multichain/revenue': { projectId: 'p1', fresh: false, complete: false, readAt: at, chains: [], payments: [], paymentsTruncated: false, totals: null, days: [] },
  'projects/p1/multichain-quote': { projectId: 'p1', ...bnb, contract, phase: { number: 1, name: 'Seed', whitelist: false }, whitelisted: null, asset: 'USDT', quantity: '1', available: '650', priceUsdtMicros: '25000000', usdMicros: '25000000', costAtomic: '25000000000000000000', costDisplay: '25', symbol: 'USDT', decimals: 18, nativeUsdMicros: null, rateSource: null, validForSeconds: 300 },
  chains: { chains: [{ ...named, kind: 'evm', nativeSymbol: 'BNB', nativeDecimals: 18 }], comingSoon: [] },
  'multichain/portfolio': { wallet, tronWallet: null, items: [{ projectId: 'p1', title: project.title, totalShares: '3', chains: [{ ...bnb, contract, shares: '3', claimableAtomic: '1500000000000000000', claimedAtomic: '0', usdtDecimals: 18 }] }] },
  'multichain/wallet': { wallet, tronWallet: null, readAt: at, usdtTotalAtomic: '1000000000', usdtTotalDecimals: 6, complete: true, comingSoon: [],
    networks: [{ ...named, address: wallet, explorerUrl: `https://explorer.example/${wallet}`, status: 'ok', native: { symbol: 'BNB', decimals: 18, balanceAtomic: '1000000000000000000' }, usdt: { address: contract, decimals: 18, balanceAtomic: '1000000000000000000000' } }] },
  'multichain/activity': { wallet, ...list({ id: 'app:a1', type: 'BUY', status: 'confirmed', source: 'app', ...bnb, projectId: 'p1', projectTitle: project.title, quantity: '3', asset: null, amountAtomic: null, decimals: null, symbol: null, txHash: null, explorerUrl: null, at }), comingSoon: [] },
  referral: { referralCode: 'ABCD2345', referralLink: 'https://investor.example.invalid/?ref=ABCD2345', eligible: true, direct: [], tier2: [] },
  'referral/commissions': list({ id: 'c1', orderId: 'o1', projectId: 'p1', projectTitle: project.title, level: 1, baseUsdtMicros: '100000000', unitPriceUsdtMicros: '25000000', sharesRateBps: 3000, cashRateBps: 1500, sharesValueUsdtMicros: '30000000', cashUsdtMicros: '15000000', choice: null, amountUsdtMicros: null, shareUnits: null, payoutChainId: null, status: 'PENDING_CHOICE', payableAfter: at, chosenAt: null, paidAt: null, cancelledAt: null, cashClaimStatus: null, cashClaimRejectionReason: null, createdAt: at }),
  notifications: list({ id: 'n1', userId: user.id, eventKey: 'event:n1', title: 'Synthetic update', body: 'Synthetic words', href: '/invest/activity', readAt: null, createdAt: at }),
  'notification-preferences': { userId: user.id, transactionUpdates: true, supportUpdates: true },
  'email-notifications': { deliveryEnabled: true, verifiedEmail: 'q•••••@example.org', verifiedAt: at, pendingEmail: null, pendingSource: null, verificationExpiresAt: null, transactionEmails: true, supportEmails: true },
  support: list(ticket), 'support/t1': ticket, 'support/t1/attachments': list(),
};

// ---------- One page in its real frame and session ----------
/** Two ways to hear that a session is over: a request is refused, or the platform is asked who is signed in and it is nobody. */
const refused = () => Response.json({ error: { message: 'Synthetic refusal.' } }, { status: 401 });
const nobody = () => Response.json({ authenticated: false, kind: null, user: null, csrfToken: 'synthetic' });

/** The address the browser shows. */
let address = '';
const app = clientRenderer({
  'next/navigation': { usePathname: () => address, useRouter: () => ({ replace() {}, refresh() {} }), useSearchParams: () => new URLSearchParams() },
  'next/link': link, 'swr/infinite': require('swr/infinite'),
}, {}, {}, frames);
const { PlatformProvider } = app.load('src/components/invest/PlatformProvider.tsx'), { InvestorShell } = app.load('src/components/invest/Shell.tsx');
/** The platform answers from the list above, unless `s.answer` says something else. It can change while the page is open. */
function open({ path, name, file }, answer = () => undefined) {
  const s = { asked: [], unknown: [], answer }, Page = app.load(file)[name];
  globalThis.fetch = async (url, { method = 'GET' } = {}) => {
    const wanted = String(url).replace('/api/platform/', '').split('?')[0];
    s.asked.push(wanted);
    const special = await s.answer(wanted, method);
    if (special) return special;
    if (!platform[wanted]) s.unknown.push(`${method} ${wanted}`);
    return platform[wanted] ? Response.json(platform[wanted]) : Response.json({}, { status: 404 });
  };
  address = path;
  const Memory = () => { s.cache = useSWRConfig().cache; return null; };
  s.view = render(React.createElement(SWRConfig, { value: { dedupingInterval: 0, focusThrottleInterval: 0 } },
    React.createElement(PlatformProvider, { user, live: true, portal: true, approvalOrigin: 'https://app.reidentity.example', initialSession: signedIn },
      React.createElement(InvestorShell, null, React.createElement(Page, path.includes('/products/') ? { id: 'p1' } : {}), React.createElement(Memory)))));
  return s;
}
/** Until the page has asked for everything it needs and has drawn it. */
const settle = async s => { for (let before = -1; before !== s.asked.length;) { before = s.asked.length; await act(() => new Promise(resolve => setTimeout(resolve, 4))); } };
const opened = async (page, answer) => { const s = open(page, answer); await settle(s); return s; };
const on = path => opened(pages.find(page => page.path === path));
/** Coming back to the window asks who is signed in and reads everything again, as a page also does on its own. */
const back = async s => { await act(async () => { window.dispatchEvent(new window.Event('focus')); }); await settle(s); };
/** What is still in memory. The session's own entry does not count: it stays on purpose, because it is what says that the session is over. */
const kept = s => [...s.cache.entries()].filter(([key, entry]) => key !== 'platform-session' && entry.data !== undefined).map(([key]) => key);
const personal = () => /Synthetic|ABCD2345|0x1{40}/.test(document.body.innerHTML);

/** One title, one sentence, one link that loads the site anew, and nothing else on the page or in memory. */
function onlyTheEnd(s, when) {
  assert.equal(document.body.textContent, 'Your session has endedConnect with reID again to continue.Connect with reID', when);
  assert.deepEqual([...document.body.querySelectorAll('a, button, input, select, textarea, dialog, img')].map(e => [e.tagName, e.getAttribute('href'), 'soft' in e.dataset]), [['A', '/invest', false]], when);
  assert.ok(!personal(), when);
  assert.deepEqual(kept(s), [], when);
  assert.equal(document.documentElement.dataset.sheet, undefined, `${when}: a dialog that was open no longer holds the page still`);
}

// ---------- Reading ----------
test('on every page a refused read leaves one screen with one way on, and nothing private on it or in memory', async () => {
  assert.ok(pages.length >= 12, `${pages.length} pages`);
  for (const page of pages) {
    const s = await opened(page);
    assert.deepEqual(s.unknown, [], `${page.path} asks for something this file has no answer for`);
    assert.ok(personal() && kept(s).length, `${page.path} has something to lose`);
    s.answer = path => path !== 'auth/session' && refused();
    await back(s);
    onlyTheEnd(s, page.path);
    cleanup();
  }
});

test('an answer that is still on its way when the session ends is neither shown nor kept', async () => {
  for (const page of pages) {
    const s = await opened(page), late = [];
    s.answer = path => (path === 'auth/session' ? nobody() : new Promise(resolve => { late.push(resolve); }));
    await back(s);
    assert.ok(late.length, `${page.path} reads again`);
    onlyTheEnd(s, page.path);
    for (const arrive of late) arrive();
    await settle(s);
    onlyTheEnd(s, `${page.path}, after the late answers`);
    cleanup();
  }
});

test('one refused read is enough, whichever it is and whatever the others answer', async () => {
  const tried = new Set(['auth/session']);
  for (const page of pages) {
    const { asked } = await opened(page);
    cleanup();
    for (const path of new Set(asked)) {
      if (tried.has(path)) continue;
      tried.add(path);
      const s = await opened(page, wanted => wanted === path && refused());
      onlyTheEnd(s, `${page.path}: ${path}`);
      cleanup();
    }
  }
  assert.deepEqual(Object.keys(platform).filter(path => !tried.has(path)), [], 'every answer in the list above belongs to a page');
});

// ---------- Changing something ----------
const press = (scope, name) => fireEvent.click(scope.getByRole('button', { name }));
const inside = (s, name) => within(s.view.getByRole('dialog', { name }));
const type = (scope, name, value) => fireEvent.change(scope.getByLabelText(name), { target: { value } });
/** What an investor can send, each up to its last press. */
const changes = [
  ['/invest/home', 'Mark read in the sheet', s => { press(s.view, /^Notifications/); return () => press(inside(s, 'Notifications'), 'Mark read'); }],
  ['/invest/home', 'Sign out', s => { press(s.view, /^Account menu/); return () => press(inside(s, 'Account'), 'Sign out'); }],
  ['/invest/products/p1', 'Buy', s => { press(s.view, /^Buy 1 share/); return () => press(s.view, 'Send to reID'); }],
  ['/invest/earnings', 'Claim', s => { press(s.view, /^Claim 1\.50 USDT/); return () => press(s.view, 'Send to reID'); }],
  ['/invest/referrals', 'Take cash', s => { press(s.view, /^Take 15 USDT cash/); return () => press(inside(s, 'Take cash'), 'Take cash'); }],
  ['/invest/notifications', 'Mark read', s => () => press(within(s.view.container.querySelector('main')), 'Mark read')],
  ['/invest/notifications', 'Mark all as read', s => () => press(s.view, 'Mark all as read')],
  ['/invest/notifications', 'Save preferences', s => { for (const name of ['Transaction emails', 'Support replies']) fireEvent.click(s.view.getByRole('checkbox', { name })); return () => press(s.view, 'Save preferences'); }],
  ['/invest/support', 'New ticket', s => { press(s.view, 'New ticket'); const form = inside(s, 'New ticket'); type(form, 'Subject', 'Synthetic subject'); type(form, 'How can we help?', 'Synthetic words'); return () => press(form, 'Create ticket'); }],
  ['/invest/support', 'Reply', s => { type(s.view, 'Your reply', 'Synthetic reply'); return () => press(s.view, 'Send'); }],
];

test('a change that finds the session over ends it too, and why it failed never covers the end', async () => {
  for (const [path, what, prepare] of changes) for (const [how, answer] of [
    ['nobody is signed in', wanted => wanted === 'auth/session' && nobody()],
    ['the question who is signed in is refused', wanted => wanted === 'auth/session' && refused()],
    ['the change is refused', (wanted, method) => method !== 'GET' && refused()],
  ]) {
    const s = await on(path), send = prepare(s), late = [];
    await settle(s);
    assert.ok(personal(), `${what} is not sent yet`);
    // The status of a refusal comes first and its words a moment later. By then the page has made way.
    s.answer = (wanted, method) => { const response = answer(wanted, method); if (response?.status === 401) response.json = () => new Promise(resolve => { late.push(() => resolve({ error: { message: 'Synthetic refusal.' } })); }); return response; };
    send(); await settle(s);
    onlyTheEnd(s, `${what}: ${how}`);
    for (const arrive of late) arrive();
    await settle(s);
    onlyTheEnd(s, `${what}: ${how}, after the late words`);
    cleanup();
  }
});

test('a change that was saved just before the end is not announced over it, and the list it asked for is not kept', async () => {
  const s = await on('/invest/notifications'); let arrive;
  s.answer = (path, method) => (method !== 'GET' ? Response.json({ updated: 1 }) : path === 'notifications' ? new Promise(resolve => { arrive = resolve; }) : undefined);
  press(s.view, 'Mark all as read'); await settle(s);
  assert.equal(typeof arrive, 'function', 'it was saved, and the list is being read again');
  s.answer = path => path === 'auth/session' && nobody();
  await back(s);
  onlyTheEnd(s, 'before the list');
  arrive(); await settle(s);
  onlyTheEnd(s, 'after the list');
});

test('a message that is on the page when the session ends goes with it', async () => {
  const s = await on('/invest/home');
  s.answer = (path, method) => method !== 'GET' && Response.json({}, { status: 503 });
  press(s.view, /^Account menu/); press(inside(s, 'Account'), 'Sign out');
  await settle(s);
  assert.ok(s.view.getByText('Sign out could not be confirmed. Please retry.'));
  s.answer = path => path === 'auth/session' && nobody();
  await back(s);
  onlyTheEnd(s, 'the message');
});
