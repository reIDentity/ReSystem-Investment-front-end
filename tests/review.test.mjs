// The review sheet: the last look at a purchase or claim, its approval in reID, and what became of it.
// Approved items kept from the old screens: Q4 (a summary before reID), Q11 (a waiting purchase cannot be lost by closing),
// Q12 (plain end states), and the USDT spending approval that adds itself as a first step.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';
import React from 'react';
import { clientRenderer } from './client-renderer.mjs';
import { publicApiError } from '../src/lib/public-api-errors.ts';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://investor.example.invalid/invest/products/p1' });
for (const [key, value] of Object.entries({ window: dom.window, self: dom.window, document: dom.window.document, navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement })) Object.defineProperty(globalThis, key, { value, configurable: true });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { act, cleanup, fireEvent, render, waitFor } = await import('@testing-library/react');
const { SWRConfig } = createRequire(import.meta.url)('swr');
const originalFetch = globalThis.fetch;
afterEach(() => { cleanup(); globalThis.fetch = originalFetch; document.cookie = 'resystem_ref=; Max-Age=0; Path=/'; });

// jsdom has no modal dialogs. These two do what a browser does with the open flag and the close event.
Object.assign(dom.window.HTMLDialogElement.prototype, {
  showModal() { if (this.open) throw new Error('The dialog is already open.'); this.setAttribute('open', ''); },
  close() { if (!this.open) return; this.removeAttribute('open'); this.dispatchEvent(new window.Event('close')); },
});
/** What the browser does with Escape: ask first, then close unless that was refused. `forced` is a browser that closes anyway. */
async function escape(dialog, forced = false) {
  const cancel = new window.Event('cancel', { cancelable: !forced });
  await act(async () => { dialog.dispatchEvent(cancel); if (!cancel.defaultPrevented) dialog.close(); });
}

/** Page elements are never handed to `assert` itself: printing one after a failure takes minutes. */
const absent = (node, message = 'expected nothing here') => assert.ok(!node, message);
const plain = value => JSON.parse(JSON.stringify(value));
const wallet = `0x${'1'.repeat(40)}`;
const approvalOrigin = 'https://app.reidentity.example';
const APPROVE = /Approve in your reID app or your browser/;
/** What the API client says when an answer to a transaction never arrived. */
const LOST = 'The response was interrupted. Your request may have reached the platform. Check this transaction in Activity before starting another; do not repeat an uncertain approval.';
class PlatformError extends Error { constructor(message, status, code) { super(message); this.status = status; this.code = code; } }
const link = ({ href, children, ...rest }) => { delete rest.prefetch; return React.createElement('a', { href, ...rest }, children); };
// Keeps the real close paths: the × button and the guarded flag. "Browser closes dialog" stands for a close the browser
// forces (Chromium's repeated Escape), which reaches `onDismissed`.
const Modal = ({ title, children, onClose, guarded, onDismissed }) => React.createElement('section', { role: 'dialog', 'aria-label': title, 'data-guarded': String(Boolean(guarded)) },
  React.createElement('button', { type: 'button', 'aria-label': 'Close dialog', onClick: onClose }, '×'), React.createElement('button', { type: 'button', onClick: onDismissed ?? onClose }, 'Browser closes dialog'), children);

const BNB = { chainId: 97, network: 'bsc-testnet', name: 'BNB Smart Chain Testnet', kind: 'evm', nativeSymbol: 'BNB', nativeDecimals: 18 };
const TRON = { chainId: 3448148188, network: 'tron-nile', name: 'TRON Nile', kind: 'tron', nativeSymbol: 'TRX', nativeDecimals: 6 };
const chains = { chains: [BNB, TRON], comingSoon: [] };
const ok = data => ({ data, error: undefined, isLoading: false });
const holds = (usdt, coin, status = 'ok') => ({ wallet, tronWallet: null, readAt: '2026-12-25T10:00:00Z', usdtTotalAtomic: usdt ?? '0', usdtTotalDecimals: 6, complete: true, networks: [{ chainId: 97, network: 'bsc-testnet', name: BNB.name, status, usdt: { balanceAtomic: usdt, decimals: 6 }, native: { symbol: 'BNB', balanceAtomic: coin, decimals: 18 } }] });
const holdings = (extra = {}) => ({ wallet, tronWallet: null, items: [{ projectId: 'p1', title: 'Portal Project', totalShares: '4', chains: [{ chainId: 97, network: 'bsc-testnet', contract: '0xc', shares: '4', claimableAtomic: '1500000', claimedAtomic: '0', usdtDecimals: 6, ...extra }] }] });
const BUY = { type: 'BUY', projectId: 'p1', chainId: 97, asset: 'USDT', quantity: '4', amountAtomic: '100000000' };
const CLAIM = { type: 'CLAIM', projectId: 'p1', chainId: 97 };
/** The amount the platform put into a prepared order. */
const costs = amountAtomic => ({ review: { amountAtomic } });
const intent = (id, status, extra = {}) => ({ id, status, approvalUrl: status === 'AWAITING_APPROVAL' ? `${approvalOrigin}/approve/${id}` : null, explorerUrl: null, ...extra });

/** Browser timers that only run when a test runs them. The review starts its timer just after it draws, so `tick` waits for that, but not for the answers. */
function timers() {
  const intervals = new Map(), timeouts = new Map(); let next = 1;
  const window = {
    location: { hash: '' },
    setInterval: (fn, ms) => { intervals.set(next, { fn, ms }); return next++; }, clearInterval: id => intervals.delete(id),
    setTimeout: (fn, ms) => { timeouts.set(next, { fn, ms }); return next++; }, clearTimeout: id => timeouts.delete(id),
  };
  const polls = () => [...intervals.values()].filter(timer => timer.ms === 4000);
  return {
    window, polls,
    tick: async () => { await waitFor(() => assert.ok(polls().length, 'the review asks for news')); await act(async () => { for (const timer of polls()) void timer.fn(); }); },
    elapse: ms => act(async () => { for (const [id, timer] of [...timeouts]) if (timer.ms <= ms) { timeouts.delete(id); timer.fn(); } }),
  };
}

/** The platform as the review talks to it: `answer(path, options, n)` where n counts the calls to the same path. */
function platform(answer) {
  const calls = [], seen = new Map();
  return { calls, sent: () => calls.filter(call => call.method === 'POST'), api: async (path, options = {}) => {
    const n = seen.get(path) ?? 0; seen.set(path, n + 1);
    calls.push({ path, method: options.method ?? 'GET', body: options.body, key: options.idempotencyKey });
    return answer(path, options, n);
  } };
}

/** One review on its own. */
function review({ command = BUY, resources = {}, answer = async () => intent('t1', 'AWAITING_APPROVAL'), clock, props = {}, mocks = {} } = {}) {
  const { api, calls, sent } = platform(answer), notices = [], closed = [];
  const known = { chains: ok(chains), 'multichain/wallet': ok(holds('1000000000', '1000')), 'multichain/portfolio': ok(holdings()), ...resources };
  const { Review } = clientRenderer({
    './PlatformProvider': { usePlatform: () => ({ approvalOrigin, user: { id: 'u1', name: 'Synthetic QA', wallet } }), useResource: path => (path ? known[path] : ok(undefined)) },
    '../ActionFeedback': { useActionFeedback: () => ({ notify: (message, options) => notices.push([message, options?.kind, ...(options?.spoken ? ['spoken'] : [])]), registerDialog: () => () => {} }) },
    './platform/ReidMobile': { ReidApprovalQr: ({ url }) => React.createElement('img', { alt: 'Approval QR', 'data-url': url }) },
    './Modal': { Modal }, 'next/link': link, '@/lib/platform/client': { PlatformError, api }, ...mocks,
  }, {}, clock ?? {}).load('src/components/invest/Review.tsx');
  // A page that is left stays in the background, hidden, and is shown again as it was.
  const element = (mode = 'visible') => React.createElement(React.Activity, { mode }, React.createElement(Review, { command, network: 'BNB Smart Chain', unit: { symbol: 'USDT', decimals: 6 }, payWith: 'USDT on BNB Smart Chain', onClose: progress => closed.push(progress), ...props }));
  const view = render(element());
  return { view, calls, sent, notices, closed, again: mode => view.rerender(element(mode)) };
}

/** A project page, so a closed review can be picked up again from the note in its checkout. */
function project({ listingStatus = 'LIVE', portfolio = { wallet, tronWallet: null, items: [] }, answer = async () => intent('t1', 'AWAITING_APPROVAL'), clock, quote = {}, mocks = {} } = {}) {
  const { api, calls, sent } = platform(answer), reloaded = [], notices = [];
  const supply = { projectId: 'p1', maxFractions: '1000', reservedBlocks: '0', saleable: '1000', sold: '4', pendingReservations: '0', available: '996', issuedOnChains: '4',
    chains: [BNB].map(c => ({ chainId: c.chainId, network: c.network, name: c.name, status: 'DEPLOYED', contract: `0x${'c'.repeat(40)}`, explorerUrl: null, issued: '4', chainCap: null, saleOpen: true })),
    phases: [{ number: 1, name: 'Seed', status: 'ACTIVE', whitelist: false, blocks: '1000', sold: '4', reserved: '0', available: '996', priceUsdtMicros: '25000000', startsAt: null, endsAt: null, tier: 'SEED', requiresHni: false }] };
  const resources = { 'projects/p1': { id: 'p1', title: 'Portal Project', description: 'A synthetic project.', deploymentMode: 'MULTICHAIN', maxFractions: '1000', minBlocks: 4, listingStatus, media: [] }, 'projects/p1/supply': supply, chains, 'multichain/wallet': holds('1000000000', '1000000000000000000'), 'multichain/portfolio': portfolio };
  const priced = path => {
    const ask = new URL(path, 'https://x').searchParams, quantity = ask.get('quantity'), asset = ask.get('asset');
    return { chainId: 97, quantity, asset, usdMicros: String(25000000n * BigInt(quantity)), validForSeconds: 45, phase: { number: 1, name: 'Seed', whitelist: false }, whitelisted: true,
      ...(asset === 'USDT' ? { symbol: 'USDT', decimals: 6, costAtomic: String(25000000n * BigInt(quantity)) } : { symbol: 'BNB', decimals: 18, costAtomic: String(40000000000000000n * BigInt(quantity)) }), ...quote };
  };
  const { InvestorProduct } = clientRenderer({
    './PlatformProvider': {
      usePlatform: () => ({ user: { id: 'u1', name: 'Synthetic QA', wallet, kycStatus: 'approved' }, live: true, portal: true, approvalOrigin, session: null }),
      useResource: path => ({ ...ok(!path ? undefined : path.includes('/multichain-quote?') ? priced(path) : resources[path]), mutate: async () => { reloaded.push(path); } }),
    },
    '../ActionFeedback': { useActionFeedback: () => ({ notify: (message, options) => notices.push([message, options?.kind, ...(options?.spoken ? ['spoken'] : [])]), registerDialog: () => () => {} }) },
    './platform/ReidMobile': { ReidApprovalQr: () => null },
    './Modal': { Modal }, './Shell': { useDockOffer() {} }, 'next/link': link, '@/lib/platform/client': { PlatformError, api }, ...mocks,
  }, {}, clock ?? {}).load('src/components/invest/Product.tsx');
  const page = () => React.createElement(InvestorProduct, { id: 'p1' });
  const view = render(page());
  return { view, calls, sent, reloaded, notices, again: () => view.rerender(page()) };
}

const press = (view, name) => fireEvent.click(view.getByRole('button', { name }));
const send = view => press(view, /^Send to reID/);
const buy = view => fireEvent.click(view.container.querySelector('.iv-pay__go button.btn'));
const facts = view => [...view.container.querySelectorAll('.iv-review dl.facts > div')].map(row => `${row.querySelector('dt').textContent}: ${row.querySelector('dd').textContent}`);
/** Every step with its state and the words under it. */
const steps = view => [...view.container.querySelectorAll('ol.iv-steps li')].map(li => [li.className.replace('is-', ''), li.querySelector('span').childNodes[0].textContent, li.querySelector('small')?.textContent ?? null]);
const waitingNote = view => view.queryByText(/waiting for approval –/)?.textContent ?? null;
/** What the review says went wrong, or asks. */
const told = view => view.queryByRole('alert')?.querySelector('p').textContent.trim() ?? null;
const paths = calls => calls.map(call => call.path.replace('multichain/transactions', 'orders'));
/** Closes a review that is still waiting, past its question. */
const leave = view => { press(view, 'Close dialog'); press(view, 'Close'); absent(view.queryByRole('dialog')); };
const ready = view => waitFor(() => assert.ok(view.getByText(APPROVE)));

// ---------- Before anything is sent (Q4) ----------
test('Buy opens a summary, and nothing is sent to reID until "Send to reID"', async () => {
  document.cookie = 'resystem_ref=friend77; Path=/';
  const { view, calls } = project();
  buy(view);
  assert.ok(view.getByRole('dialog', { name: 'Buy 4 shares' }));
  assert.deepEqual(facts(view), ['Shares: 4', 'Pay with: USDT on BNB Smart Chain', 'Referral code: FRIEND77', 'Total: 100 USDT']);
  assert.ok(view.getByText('Network fee paid separately in BNB.'));
  assert.deepEqual(steps(view), [['active', 'Buy 4 shares', 'Ready for your review']]);
  assert.equal(calls.length, 0);
  send(view);
  await ready(view);
  const browser = view.getByRole('link', { name: 'Continue in your browser' });
  assert.deepEqual([browser.getAttribute('href'), browser.getAttribute('target'), browser.getAttribute('rel')], [`${approvalOrigin}/approve/t1`, '_blank', 'noopener noreferrer']);
  assert.deepEqual(steps(view), [['active', 'Buy 4 shares', 'Waiting for your approval in reID']]);
  assert.equal(calls[0].path, 'multichain/transactions');
});

test('the order goes out once with a key of its own, then its request is submitted', async () => {
  const { view, calls } = review({ answer: async path => (path.endsWith('/submit') ? intent('t1', 'AWAITING_APPROVAL') : intent('t1', 'CREATED')) });
  send(view);
  await ready(view);
  assert.deepEqual(calls.map(({ path, method }) => [method, path]), [['POST', 'multichain/transactions'], ['POST', 'multichain/transactions/t1/submit']]);
  assert.deepEqual(plain(calls[0].body), BUY);
  assert.match(calls[0].key, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test('pressing "Send to reID" twice sends one request', async () => {
  const { view, sent } = review();
  const button = view.getByRole('button', { name: /^Send to reID/ });
  fireEvent.click(button);
  fireEvent.click(button);
  await ready(view);
  assert.equal(sent().length, 1);
  absent(view.queryByRole('button', { name: /^Send to reID/ }));
});

test('a double tap on "Try again" or on a new price goes on once', async () => {
  const twice = button => act(async () => { button.click(); button.click(); });
  const { view, sent } = review({ answer: async (path, options, n) => {
    if (path.endsWith('/submit')) return intent('t1', 'AWAITING_APPROVAL', costs('101000000'));
    if (!n) throw new PlatformError(LOST, 503);
    return intent('t1', 'CREATED', costs('101000000'));
  } });
  send(view);
  await twice(await view.findByRole('button', { name: 'Try again' }));
  assert.deepEqual(paths(sent()), ['orders', 'orders']);
  await twice(view.getByRole('button', { name: /^Send to reID/ }));
  await ready(view);
  assert.deepEqual(paths(sent()), ['orders', 'orders', 'orders/t1/submit']);
});

test('an order without its own words for payment still says what is paid, and an unknown total is a dash', () => {
  const words = (command, extra = {}) => { const { view } = review({ command, props: { unit: undefined, payWith: undefined, ...extra } }); const rows = facts(view); cleanup(); return rows; };
  assert.deepEqual(words({ ...BUY, quantity: '1234567' }), ['Shares: 1,234,567', 'Pay with: USDT on BNB Smart Chain', 'Total: —']);
  assert.deepEqual(words({ ...BUY, quantity: '1', asset: 'NATIVE' }), ['Shares: 1', 'Pay with: BNB on BNB Smart Chain', 'Total: —']);
  const { view } = review({ command: { ...BUY, asset: 'NATIVE', quantity: '1' }, resources: { chains: ok(undefined) }, props: { payWith: undefined, network: '' } });
  assert.deepEqual(facts(view), ['Shares: 1', 'Pay with: Fee coin', 'Total: 100 USDT']);
  assert.ok(view.getByText('Network fee paid separately in the network’s fee coin.'));
  assert.ok(view.getByRole('dialog', { name: 'Buy 1 share' }));
});

test('the review keeps the total shown at Buy when a coin quote refreshes', () => {
  const quote = {};
  const { view, again } = project({ quote });
  fireEvent.click(view.getByRole('radio', { name: 'BNB' }));
  buy(view);
  assert.equal(view.container.querySelector('.iv-review__total dd').textContent, '0.16 BNB');
  Object.assign(quote, { costAtomic: '170000000000000000' });
  again();
  assert.equal(view.container.querySelector('.iv-order__total .num').textContent, '0.17');
  assert.equal(view.container.querySelector('.iv-review__total dd').textContent, '0.16 BNB', 'not "—" after the 15-second refresh');
});

// ---------- What is on screen is what is sent ----------
test('nothing that changes on the page behind an open review changes the order', async () => {
  const { view, sent } = project();
  buy(view);
  fireEvent.change(view.getByLabelText('Share quantity'), { target: { value: '10' } });
  fireEvent.click(view.getByRole('radio', { name: 'BNB' }));
  assert.match(view.container.querySelector('.iv-pay__go button.btn').textContent, /^Buy 10 shares · 0\.4 BNB/);
  buy(view);
  assert.ok(view.getByRole('dialog', { name: 'Buy 4 shares' }), 'pressing Buy again opens nothing over it');
  assert.deepEqual(facts(view), ['Shares: 4', 'Pay with: USDT on BNB Smart Chain', 'Total: 100 USDT']);
  send(view);
  await ready(view);
  assert.deepEqual(sent().map(call => plain(call.body)), [BUY]);
});

test('a second request never opens over a review, so the one on screen is the one that is sent', async () => {
  const two = holdings();
  two.items[0].chains.push({ chainId: TRON.chainId, network: TRON.network, contract: '0xd', shares: '1', claimableAtomic: '250000', claimedAtomic: '0', usdtDecimals: 6 });
  const { view, sent } = project({ portfolio: two });
  press(view, 'Claim 1.50 USDT on BNB Smart Chain');
  press(view, 'Claim 0.25 USDT on TRON');
  assert.deepEqual(facts(view), ['Network: BNB Smart Chain', 'Earnings to claim: 1.50 USDT']);
  send(view);
  await ready(view);
  assert.deepEqual(sent().map(call => plain(call.body)), [CLAIM]);
});

test('a higher price is asked about before anything goes to reID, and a lower one only shows the new total', async () => {
  const { view, sent } = review({ answer: async path => intent('t1', path.endsWith('/submit') ? 'AWAITING_APPROVAL' : 'CREATED', costs('101000000')) });
  send(view);
  await waitFor(() => assert.equal(told(view), 'The price has gone up since you chose Buy. This order now costs 101 USDT. Nothing has been sent to reID yet.'));
  assert.equal(facts(view).at(-1), 'Total: 101 USDT');
  assert.deepEqual(steps(view), [['active', 'Buy 4 shares', 'Ready for your review']]);
  assert.equal(view.getByRole('dialog').dataset.guarded, 'false', 'nothing is waiting in reID, so it closes at once');
  assert.deepEqual(paths(sent()), ['orders']);
  send(view);
  await ready(view);
  assert.deepEqual(paths(sent()), ['orders', 'orders/t1/submit'], 'the prepared order itself is sent, not a new one');
  assert.equal(facts(view).at(-1), 'Total: 101 USDT');
  cleanup();
  for (const [cost, shown] of [['99000000', 'Total: 99 USDT'], ['100000000', 'Total: 100 USDT'], [null, 'Total: 100 USDT']]) {
    const same = review({ answer: async path => intent('t1', path.endsWith('/submit') ? 'AWAITING_APPROVAL' : 'CREATED', costs(cost)) });
    send(same.view);
    await ready(same.view);
    assert.equal(facts(same.view).at(-1), shown);
    cleanup();
  }
});

test('an order whose new price was not agreed to is never sent, and still asks when it is picked up again', async () => {
  const { view, sent } = project({ answer: async path => intent('t1', path.endsWith('/submit') ? 'AWAITING_APPROVAL' : 'CREATED', costs('101000000')) });
  buy(view);
  send(view);
  await waitFor(() => assert.match(told(view), /now costs 101 USDT/));
  press(view, 'Close dialog');
  absent(view.queryByRole('dialog'), 'without a question');
  assert.equal(waitingNote(view), 'Purchase waiting for approval – Continue');
  press(view, 'Continue');
  assert.match(told(view), /now costs 101 USDT/);
  assert.deepEqual(paths(sent()), ['orders']);
  send(view);
  await ready(view);
  assert.deepEqual(paths(sent()), ['orders', 'orders/t1/submit'], 'the shares it holds are used, no second order is made');
  cleanup();
  // Closed while the platform was still preparing it, there is nobody left to agree.
  let release;
  const gone = project({ answer: path => (path.endsWith('/submit') ? intent('t1', 'AWAITING_APPROVAL') : new Promise(resolve => { release = () => resolve(intent('t1', 'CREATED', costs('101000000'))); })) });
  buy(gone.view);
  send(gone.view);
  await waitFor(() => assert.equal(gone.calls.length, 1));
  leave(gone.view);
  await act(async () => { release(); });
  assert.deepEqual(paths(gone.sent()), ['orders']);
});

test('an order prepared for another account is not sent to reID', async () => {
  const other = `0x${'2'.repeat(40)}`;
  const { view, sent } = review({ answer: async () => intent('t1', 'CREATED', { walletAddress: other }) });
  send(view);
  await waitFor(() => assert.equal(told(view), 'Another account is signed in now, so nothing was sent to reID. Reload this page to go on.'));
  press(view, 'Try again');
  await waitFor(() => assert.match(told(view) ?? '', /^Another account/));
  assert.deepEqual(paths(sent()), ['orders']);
  cleanup();
  const mixed = `0x${'aB'.repeat(20)}`;
  const own = review({ answer: async path => intent('t1', path.endsWith('/submit') ? 'AWAITING_APPROVAL' : 'CREATED', { walletAddress: mixed.toLowerCase() }), mocks: { './PlatformProvider': { usePlatform: () => ({ approvalOrigin, user: { wallet: mixed } }), useResource: () => ok(undefined) } } });
  send(own.view);
  await ready(own.view);
});

// ---------- Trying again never buys twice ----------
test('after a lost answer, trying again asks for the same order', async () => {
  // The platform prepared the order, but the page never heard of it.
  const { view, sent } = review({ answer: async (path, options, n) => { if (path === 'multichain/transactions' && !n) throw new PlatformError(LOST, 503); return intent('t1', path.endsWith('/submit') ? 'AWAITING_APPROVAL' : 'CREATED'); } });
  send(view);
  await waitFor(() => assert.equal(told(view), LOST));
  press(view, 'Try again');
  await ready(view);
  assert.deepEqual(paths(sent()), ['orders', 'orders', 'orders/t1/submit']);
  assert.equal(sent()[1].key, sent()[0].key, 'the platform answers a known key with the order it already has');
  assert.deepEqual(plain(sent()[1].body), BUY);
});

test('an order that may have reached reID is never made again: trying again shows what became of it', async () => {
  for (const [status, words] of [['AWAITING_APPROVAL', APPROVE], ['BROADCAST', 'Processing. This usually takes under a minute.'], ['INDEXED', /^All done\./], ['REJECTED', /^Rejected: nothing was charged\./]]) {
    // The answer is lost on its way back. Meanwhile the investor may have approved or rejected the order in the reID app.
    const { view, sent, notices } = review({ answer: async (path, options, n) => { if (!path.endsWith('/submit')) return intent('t1', 'CREATED'); if (!n) throw new PlatformError(LOST, 503); return intent('t1', status); } });
    send(view);
    await waitFor(() => assert.equal(told(view), LOST));
    press(view, 'Try again');
    await waitFor(() => assert.ok(view.getByText(words)));
    assert.deepEqual(paths(sent()), ['orders', 'orders/t1/submit', 'orders/t1/submit'], status);
    assert.equal(notices.length, status === 'INDEXED' ? 1 : 0);
    cleanup();
  }
  // The same for the spending approval: once it is known to be done, the purchase follows.
  let purchases = 0;
  const { view, sent } = review({ answer: async (path, options, n) => {
    if (options.body?.type === 'BUY') { if (!purchases++) throw new PlatformError('Allow USDT first', 400, 'MC_APPROVE_USDT'); return intent('buy-1', 'AWAITING_APPROVAL'); }
    if (options.body) return intent('allow-1', 'CREATED');
    if (!n) throw new PlatformError(LOST, 503);
    return intent('allow-1', 'CONFIRMED');
  } });
  send(view);
  await waitFor(() => assert.equal(told(view), LOST));
  press(view, 'Try again');
  await ready(view);
  assert.deepEqual(steps(view).map(([state]) => state), ['done', 'active']);
  assert.deepEqual(sent().map(call => call.body?.type ?? 'submit'), ['BUY', 'APPROVE_USDT', 'submit', 'submit', 'BUY']);
});

test('an order that could not be handed to reID keeps its place, also when the review was closed in between', async () => {
  let down = true;
  const { view, sent } = project({ answer: async path => { if (!path.endsWith('/submit')) return intent('t1', 'CREATED'); if (down) throw new PlatformError('reID could not be reached.', 503, 'REID_UNAVAILABLE'); return intent('t1', 'AWAITING_APPROVAL'); } });
  buy(view);
  send(view);
  await waitFor(() => assert.equal(told(view), 'reID could not be reached.'));
  press(view, 'Close dialog');
  absent(view.queryByRole('dialog'));
  assert.equal(waitingNote(view), 'Purchase waiting for approval – Continue', 'its shares are held, and a new order would be refused');
  press(view, 'Continue');
  assert.equal(told(view), 'reID could not be reached.');
  down = false;
  press(view, 'Try again');
  await ready(view);
  assert.deepEqual(paths(sent()), ['orders', 'orders/t1/submit', 'orders/t1/submit']);
});

test('an order the platform took back from reID can be sent again', async () => {
  const clock = timers();
  const { view, sent } = review({ clock, answer: async (path, options) => intent('t1', !options.method ? 'CREATED' : path.endsWith('/submit') ? sent().length > 2 ? 'AWAITING_APPROVAL' : 'SUBMITTING' : 'CREATED') });
  send(view);
  await waitFor(() => assert.ok(view.getByText('Processing. This usually takes under a minute.')));
  await clock.tick();
  assert.equal(told(view), 'Nothing has been sent to reID yet.');
  assert.equal(clock.polls().length, 0);
  send(view);
  await ready(view);
  assert.deepEqual(paths(sent()), ['orders', 'orders/t1/submit', 'orders/t1/submit']);
});

test('an order that ran out before it was sent is replaced by a new one, whose price is asked about again', async () => {
  const over = 'This request expired. Start again to get a fresh price.';
  const { view, sent } = review({ answer: async (path, options, n) => {
    if (path === 'multichain/transactions') return intent(`t${n + 1}`, 'CREATED', costs(n ? '102000000' : '101000000'));
    if (path.includes('/t1/')) throw new PlatformError(over, 400, 'MC_EXPIRED');
    return intent('t2', 'AWAITING_APPROVAL', costs('102000000'));
  } });
  send(view);
  await waitFor(() => assert.match(told(view) ?? '', /now costs 101 USDT/));
  send(view);
  await waitFor(() => assert.equal(told(view), over));
  press(view, 'Try again');
  await waitFor(() => assert.match(told(view) ?? '', /now costs 102 USDT/), 'agreeing to 101 is not agreeing to 102');
  send(view);
  await ready(view);
  assert.deepEqual(paths(sent()), ['orders', 'orders/t1/submit', 'orders', 'orders/t2/submit']);
  assert.notEqual(sent()[2].key, sent()[0].key);
});

test('while an order is still on its way after its review was closed, Buy waits', async () => {
  let release;
  const slow = answer => path => (path.endsWith('/submit') ? intent('t1', 'AWAITING_APPROVAL') : new Promise((resolve, reject) => { release = () => answer(resolve, reject); }));
  const buying = view => { const button = view.container.querySelector('.iv-pay__go button.btn'); return [button.disabled, document.getElementById(button.getAttribute('aria-describedby')).textContent.split('.')[0]]; };
  const free = [false, "You'll approve in reID"], held = [true, 'Your last order is still on its way to reID'];
  const { view, sent } = project({ portfolio: holdings(), answer: slow(resolve => resolve(intent('t1', 'CREATED'))) });
  assert.deepEqual(buying(view), free);
  buy(view);
  send(view);
  await waitFor(() => assert.equal(sent().length, 1));
  leave(view);
  assert.deepEqual(buying(view), held);
  buy(view);
  absent(view.queryByRole('dialog'));
  await act(async () => { release(); });
  assert.deepEqual(buying(view), free, 'it has arrived, and the platform refuses a second one while it waits');
  // A claim buys nothing, so it does not hold up a purchase.
  press(view, 'Claim 1.50 USDT on BNB Smart Chain');
  send(view);
  await waitFor(() => assert.equal(sent().length, 3));
  leave(view);
  assert.deepEqual(buying(view), free);
  cleanup();
  // The same after a refusal. And no spending approval is asked for behind a closed review.
  const refused = project({ answer: slow((resolve, reject) => reject(new PlatformError('Allow USDT first', 400, 'MC_APPROVE_USDT'))) });
  buy(refused.view);
  send(refused.view);
  await waitFor(() => assert.equal(refused.sent().length, 1));
  leave(refused.view);
  assert.deepEqual(buying(refused.view), held);
  await act(async () => { release(); });
  assert.deepEqual(buying(refused.view), free);
  assert.deepEqual(refused.sent().map(call => call.body?.type), ['BUY']);
});

// ---------- The USDT spending approval ----------
test('buying with USDT adds the one-time spending approval by itself, then buys', async () => {
  const clock = timers(); let approval = 'AWAITING_APPROVAL', purchase = 'AWAITING_APPROVAL';
  const command = { type: 'BUY', projectId: 'p1', chainId: TRON.chainId, asset: 'USDT', quantity: '1', amountAtomic: '25000000', referralCode: 'FRIEND77' };
  const { view, calls, sent, notices } = review({ command, clock, props: { network: 'TRON', payWith: 'USDT on TRON' }, answer: async (path, options, n) => {
    if (path === 'multichain/transactions' && options.body.type === 'APPROVE_USDT') return intent('allow-1', 'CREATED');
    if (path === 'multichain/transactions' && n === 0) throw new PlatformError('Allow USDT first', 400, 'MC_APPROVE_USDT');
    if (path === 'multichain/transactions') return intent('buy-1', 'CREATED');
    if (path.includes('allow-1')) return intent('allow-1', path.endsWith('/submit') ? 'AWAITING_APPROVAL' : approval);
    return intent('buy-1', path.endsWith('/submit') ? 'AWAITING_APPROVAL' : purchase);
  } });
  assert.deepEqual(facts(view), ['Shares: 1', 'Pay with: USDT on TRON', 'Referral code: FRIEND77', 'Total: 25 USDT']);
  send(view);
  await ready(view);
  assert.ok(view.getByRole('dialog', { name: 'Buy 1 share' }), 'the title stays with what is being bought');
  assert.deepEqual(steps(view), [['active', 'USDT spending approval (step 1)', 'Waiting for your approval in reID'], ['waiting', 'Buy 1 share', null]]);
  assert.deepEqual(calls.map(({ path, body }) => [path, body?.type ?? null]), [['multichain/transactions', 'BUY'], ['multichain/transactions', 'APPROVE_USDT'], ['multichain/transactions/allow-1/submit', null]]);
  assert.deepEqual(plain(calls[1].body), { type: 'APPROVE_USDT', projectId: 'p1', chainId: TRON.chainId, amountAtomic: '25000000' }, 'only the exact amount of this purchase');
  approval = 'CONFIRMED';
  await clock.tick();
  await waitFor(() => assert.deepEqual(steps(view), [['done', 'USDT spending approval (step 1)', 'Done'], ['active', 'Buy 1 share', 'Waiting for your approval in reID']]));
  assert.equal(view.getByRole('link', { name: 'Continue in your browser' }).getAttribute('href'), `${approvalOrigin}/approve/buy-1`);
  assert.deepEqual(plain(sent().filter(call => call.path === 'multichain/transactions').map(call => call.body)), [command, plain(calls[1].body), command]);
  assert.deepEqual(notices, [], 'nothing is done until the purchase is');
  purchase = 'CONFIRMED';
  await clock.tick();
  await waitFor(() => assert.ok(view.getByText('All done. Your shares are in your reID wallet on TRON.')));
  assert.deepEqual(steps(view), [['done', 'USDT spending approval (step 1)', 'Done'], ['done', 'Buy 1 share', 'Done']]);
  assert.deepEqual(notices, [['Done. Your shares are in your wallet.', 'success', 'spoken']]);
  const keys = sent().filter(call => call.path === 'multichain/transactions').map(call => call.key);
  assert.equal(new Set(keys).size, 3, 'every request has a key of its own');
});

test('the spending approval is asked for once: a second refusal is shown, with its reason', async () => {
  const clock = timers(), refused = 'Approve USDT spending first (step 1), then buy.';
  const { view, sent } = review({ clock, answer: async (path, options) => { if (options.body?.type === 'BUY') throw new PlatformError(refused, 400, 'MC_APPROVE_USDT'); return intent('allow-1', options.method ? 'AWAITING_APPROVAL' : 'CONFIRMED'); } });
  send(view);
  await ready(view);
  await clock.tick();
  await waitFor(() => assert.ok(view.getByRole('alert').textContent.startsWith(refused)));
  assert.deepEqual(sent().map(call => call.body.type), ['BUY', 'APPROVE_USDT', 'BUY']);
  assert.deepEqual(steps(view).map(([state, label]) => [state, label]), [['done', 'USDT spending approval (step 1)'], ['failed', 'Buy 4 shares']]);
  cleanup();
  const claim = review({ command: CLAIM, answer: async () => { throw new PlatformError(refused, 400, 'MC_APPROVE_USDT'); } });
  send(claim.view);
  await waitFor(() => assert.ok(claim.view.getByRole('alert')));
  assert.equal(claim.sent().length, 1, 'only a purchase adds that step');
});

test('a spending approval that was rejected can be tried again, and the purchase follows it', async () => {
  const clock = timers(); let allowance = 'REJECTED', approvals = 0;
  const { view, sent } = review({ clock, answer: async (path, options) => {
    if (options.body?.type === 'APPROVE_USDT') return intent(`allow-${++approvals}`, 'AWAITING_APPROVAL');
    if (options.body?.type === 'BUY') { if (allowance !== 'CONFIRMED') throw new PlatformError('Allow USDT first', 400, 'MC_APPROVE_USDT'); return intent('buy-1', 'AWAITING_APPROVAL'); }
    return intent(path.split('/').at(-1), path.includes('allow-') ? allowance : 'AWAITING_APPROVAL');
  } });
  send(view);
  await ready(view);
  await clock.tick();
  assert.equal(view.getByRole('alert').querySelector('p').textContent.trim(), 'Rejected: nothing was charged.');
  assert.deepEqual(steps(view), [['failed', 'USDT spending approval (step 1)', null], ['waiting', 'Buy 4 shares', null]]);
  press(view, 'Try again');
  await ready(view);
  assert.equal(view.getByRole('link', { name: 'Continue in your browser' }).getAttribute('href'), `${approvalOrigin}/approve/allow-2`);
  allowance = 'CONFIRMED';
  await clock.tick();
  await waitFor(() => assert.equal(view.getByRole('link', { name: 'Continue in your browser' }).getAttribute('href'), `${approvalOrigin}/approve/buy-1`));
  assert.deepEqual(sent().map(call => call.body.type), ['BUY', 'APPROVE_USDT', 'APPROVE_USDT', 'BUY']);
  assert.equal(new Set(sent().map(call => call.key)).size, 4);
});

// ---------- Waiting for reID and the network ----------
test('a waiting request is asked about every four seconds until its end, and a failed question is asked again', async () => {
  const clock = timers(); const states = ['AWAITING_APPROVAL', null, 'SUBMITTING', 'BROADCAST', 'CONFIRMED'];
  const { view, calls, notices } = review({ clock, answer: async (path, options, n) => {
    if (options.method) return intent('t1', 'AWAITING_APPROVAL');
    if (!states[n]) throw new Error('offline');
    return intent('t1', states[n]);
  } });
  assert.equal(clock.polls().length, 0, 'nothing is asked before sending');
  send(view);
  await ready(view);
  await clock.tick();
  assert.equal(calls.at(-1).path, 'multichain/transactions/t1');
  await clock.tick();
  assert.ok(view.getByText(APPROVE), 'an unanswered question changes nothing');
  await clock.tick();
  assert.deepEqual(steps(view), [['active', 'Buy 4 shares', 'Sending to reID']]);
  await clock.tick();
  assert.deepEqual(steps(view), [['active', 'Buy 4 shares', 'Sent to the network']]);
  assert.ok(view.getByText('Processing. This usually takes under a minute.'));
  absent(view.queryByRole('link', { name: 'Continue in your browser' }));
  await clock.tick();
  assert.ok(view.getByText(/All done\./));
  assert.deepEqual(notices, [['Done. Your shares are in your wallet.', 'success', 'spoken']]);
  assert.equal(clock.polls().length, 0, 'nothing is asked after the end');
});

test('however often the page behind it is drawn, a waiting review keeps asking in the same rhythm', async () => {
  const clock = timers();
  const { view, again } = review({ clock });
  send(view);
  await ready(view);
  await waitFor(() => assert.equal(clock.polls().length, 1));
  const [timer] = clock.polls();
  for (let i = 0; i < 5; i++) again();
  assert.equal(clock.polls().length, 1);
  assert.ok(clock.polls()[0] === timer, 'a timer that starts anew with every drawing might never get to ask');
});

test('a page that was left just as the spending approval went through goes on with the purchase once it is back', async () => {
  const clock = timers(); let purchases = 0, approve;
  const { view, sent, again } = review({ clock, answer: async (path, options) => {
    if (options.body?.type === 'BUY') { if (!purchases++) throw new PlatformError('Allow USDT first', 400, 'MC_APPROVE_USDT'); return intent('buy-1', 'AWAITING_APPROVAL'); }
    if (path.endsWith('/submit')) return new Promise(resolve => { approve = () => resolve(intent('allow-1', 'CONFIRMED')); });
    return intent('allow-1', options.body ? 'CREATED' : 'CONFIRMED');
  } });
  send(view);
  await waitFor(() => assert.ok(approve));
  again('hidden');
  await act(async () => approve());
  assert.equal(purchases, 1, 'nothing is bought behind a page that was left');
  again('visible');
  await clock.tick();
  await ready(view);
  assert.deepEqual(steps(view).map(([state]) => state), ['done', 'active']);
  assert.deepEqual(sent().map(call => call.body?.type ?? 'submit'), ['BUY', 'APPROVE_USDT', 'submit', 'BUY']);
});

test('a slow answer is not asked for twice, so the next step starts once and the end is announced once', async () => {
  const clock = timers(), answers = []; let purchases = 0;
  const { view, calls, sent, notices } = review({ clock, answer: async (path, options) => {
    if (options.body?.type === 'APPROVE_USDT') return intent('allow-1', 'AWAITING_APPROVAL');
    if (options.body?.type === 'BUY') { if (!purchases++) throw new PlatformError('Allow USDT first', 400, 'MC_APPROVE_USDT'); return intent('buy-1', 'AWAITING_APPROVAL'); }
    return new Promise(resolve => answers.push(resolve));
  } });
  send(view);
  await ready(view);
  await clock.tick();
  await clock.tick();
  await clock.tick();
  assert.equal(calls.filter(call => call.method === 'GET').length, 1, 'one question at a time');
  await act(async () => { for (const answer of answers.splice(0)) answer(intent('allow-1', 'CONFIRMED')); });
  assert.equal(sent().filter(call => call.body?.type === 'BUY').length, 2, 'the refused one and the one after the approval');
  await clock.tick();
  await clock.tick();
  await act(async () => { for (const answer of answers.splice(0)) answer(intent('buy-1', 'CONFIRMED')); });
  assert.ok(view.getByText(/All done\./));
  assert.deepEqual(notices, [['Done. Your shares are in your wallet.', 'success', 'spoken']]);
});

test('an answer that arrives after the review was closed starts nothing', async () => {
  const clock = timers(); let answer; let purchases = 0;
  const { view, sent } = project({ clock, answer: async (path, options) => {
    if (options.body?.type === 'APPROVE_USDT') return intent('allow-1', 'AWAITING_APPROVAL');
    if (options.body?.type === 'BUY') { if (!purchases++) throw new PlatformError('Allow USDT first', 400, 'MC_APPROVE_USDT'); return intent('buy-1', 'AWAITING_APPROVAL'); }
    return new Promise(resolve => { answer = resolve; });
  } });
  buy(view);
  send(view);
  await ready(view);
  await clock.tick();
  press(view, 'Close dialog');
  press(view, 'Close');
  const before = sent().length;
  await act(async () => { answer(intent('allow-1', 'CONFIRMED')); });
  assert.equal(sent().length, before, 'the purchase is not started behind a closed review');
  assert.equal(waitingNote(view), 'Purchase waiting for approval – Continue');
  press(view, 'Continue');
  await clock.tick();
  await act(async () => { answer(intent('allow-1', 'CONFIRMED')); });
  assert.equal(sent().length, before + 1, 'it starts once the review is open again');
  assert.equal(sent().at(-1).body.type, 'BUY');
});

test('processing that takes long says so once two minutes have passed, for a purchase and for a claim', async () => {
  for (const [command, what] of [[BUY, 'purchase'], [CLAIM, 'claim']]) {
    const clock = timers();
    const { view } = review({ command, clock, answer: async () => intent('t2', 'BROADCAST') });
    send(view);
    await waitFor(() => assert.ok(view.getByText('Processing. This usually takes under a minute.')));
    await clock.elapse(119999);
    assert.ok(view.getByText('Processing. This usually takes under a minute.'));
    await clock.elapse(120000);
    assert.equal(view.getByRole('status').textContent, `Still processing. You can close this; the ${what} stays in Activity.`);
    assert.equal(view.getByRole('link', { name: 'Activity' }).getAttribute('href'), '/invest/activity');
    cleanup();
  }
});

test('a transaction that is being checked says where to find it, and an unknown state is not guessed', async () => {
  const checking = review({ answer: async () => intent('t1', 'RECONCILIATION_REQUIRED') });
  send(checking.view);
  await waitFor(() => assert.equal(checking.view.getByRole('status').textContent, 'Being checked: we are confirming this transaction with the network. It stays in Activity.'));
  assert.deepEqual(steps(checking.view), [['active', 'Buy 4 shares', 'Being checked']]);
  cleanup();
  const unknown = review({ answer: async () => intent('t1', 'AWAITING_SECOND_APPROVAL') });
  send(unknown.view);
  await waitFor(() => assert.deepEqual(steps(unknown.view), [['active', 'Buy 4 shares', 'Being checked']]));
  assert.equal(unknown.view.getByRole('status').textContent, 'Preparing the request for reID…');
});

test('only a reID address is offered for the approval', async () => {
  const named = part => { const url = new URL(`${approvalOrigin}/approve/t1`); url[part] = 'x'; return url.href; };
  for (const approvalUrl of ['https://attacker.example/approve/t1', 'http://app.reidentity.example/approve/t1', 'javascript:alert(1)', named('username'), named('password'), null]) {
    const { view } = review({ answer: async () => intent('t1', 'AWAITING_APPROVAL', { approvalUrl }) });
    send(view);
    await waitFor(() => assert.ok(view.getByText('Preparing the request for reID…')));
    absent(view.queryByRole('link'), String(approvalUrl));
    absent(view.queryByRole('img'), String(approvalUrl));
    cleanup();
  }
});

test('the approval code is drawn on this device from the exact approval address', async () => {
  const requests = []; globalThis.fetch = async url => { requests.push(url); throw new Error('no network'); };
  const { ReidApprovalQr } = clientRenderer().load('src/components/invest/platform/ReidMobile.tsx');
  const { view } = review({ mocks: { './platform/ReidMobile': { ReidApprovalQr } } });
  send(view);
  await ready(view);
  assert.ok(view.getByText('On a computer, scan this code using the scanner inside the reID mobile app, then review and approve the transaction.'));
  const code = await view.findByRole('img', { name: 'Scan to review this exact transaction in the reID mobile app' });
  assert.equal(code.getAttribute('src'), await createRequire(import.meta.url)('qrcode').toDataURL(`${approvalOrigin}/approve/t1`, { width: 240, margin: 2, errorCorrectionLevel: 'M' }));
  absent(view.queryByText('Preparing mobile approval code…'));
  assert.deepEqual(requests, [], 'the address is never sent to an image service');
});

test('a transaction on the network links to its block explorer', async () => {
  const { view } = review({ answer: async () => intent('t1', 'BROADCAST', { explorerUrl: 'https://testnet.bscscan.com/tx/0xabc' }) });
  absent(view.queryByRole('link', { name: /block explorer/ }));
  send(view);
  const explorer = await view.findByRole('link', { name: 'View on block explorer ↗' });
  assert.deepEqual([explorer.getAttribute('href'), explorer.getAttribute('target')], ['https://testnet.bscscan.com/tx/0xabc', '_blank']);
});

// ---------- What became of it (Q12) ----------
test('an end that is not a success says what happened in one sentence and can be tried again with a new key', async () => {
  const words = {
    REJECTED: ['Rejected: nothing was charged.', 'Rejected in reID'],
    EXPIRED: ['Expired: approvals time out after a few minutes. Start again for a fresh price.', 'Expired'],
    FAILED: ['Failed: the network did not complete this transaction. The network fee may have been used. Contact Support if you need help.', 'Failed'],
  };
  for (const [status, [sentence]] of Object.entries(words)) {
    const clock = timers();
    const { view, sent, notices } = review({ clock, answer: async (path, options) => intent('t1', options.method ? 'AWAITING_APPROVAL' : status) });
    send(view);
    await ready(view);
    await clock.tick();
    assert.equal(view.getByRole('alert').querySelector('p').textContent.trim(), sentence);
    assert.deepEqual(steps(view), [['failed', 'Buy 4 shares', null]]);
    assert.equal(clock.polls().length, 0);
    assert.deepEqual(notices, []);
    press(view, 'Try again');
    await ready(view);
    const [first, second] = sent();
    assert.deepEqual(plain(second.body), plain(first.body));
    assert.notEqual(second.key, first.key);
    cleanup();
  }
});

test('success for a purchase offers View my shares, Activity and Close', async () => {
  const { view, closed } = review({ answer: async () => intent('t3', 'INDEXED') });
  send(view);
  await waitFor(() => assert.equal(view.getByRole('status').textContent, 'All done. Your shares are in your reID wallet on BNB Smart Chain.'));
  assert.ok(view.getByRole('status').compareDocumentPosition(view.container.querySelector('.connect__art')) & window.Node.DOCUMENT_POSITION_FOLLOWING, 'the words come before the picture');
  assert.equal(view.getByRole('link', { name: 'View my shares' }).getAttribute('href'), '/invest/wallet');
  assert.equal(view.getByRole('link', { name: 'Activity' }).getAttribute('href'), '/invest/activity');
  assert.equal(view.getByRole('dialog').dataset.guarded, 'false');
  press(view, 'Close');
  assert.deepEqual(closed, [undefined]);
});

test('a claim shows its amount and network, needs the fee coin, and ends on the earnings page', async () => {
  const empty = review({ command: CLAIM, resources: { 'multichain/wallet': ok(holds('0', '0')) } });
  assert.ok(empty.view.getByRole('dialog', { name: 'Claim earnings' }));
  assert.deepEqual(facts(empty.view), ['Network: BNB Smart Chain', 'Earnings to claim: 1.50 USDT']);
  assert.deepEqual(steps(empty.view), [['active', 'Claim your earnings', 'Ready for your review']]);
  assert.ok(empty.view.getByText('Network fee paid separately in BNB.'));
  assert.ok(empty.view.getByText(/You need a little BNB for the network fee\./));
  assert.equal(empty.view.getByRole('button', { name: /^Send to reID/ }).disabled, true);
  assert.equal(empty.view.getByRole('link', { name: 'Add BNB' }).getAttribute('href'), '/invest/deposit?network=bsc-testnet&asset=fee');
  send(empty.view);
  assert.equal(empty.calls.length, 0);
  cleanup();
  const clock = timers();
  const funded = review({ command: CLAIM, clock, resources: { 'multichain/wallet': ok(holds('0', '1000')) }, answer: async (path, options) => intent('c1', options.method ? 'AWAITING_APPROVAL' : 'CONFIRMED') });
  absent(funded.view.queryByRole('link', { name: 'Add BNB' }));
  send(funded.view);
  await ready(funded.view);
  assert.deepEqual(plain(funded.calls[0].body), CLAIM);
  await clock.tick();
  assert.equal(funded.view.getByRole('status').textContent, 'Your earnings are on their way to your wallet.');
  assert.equal(funded.view.getByRole('link', { name: 'View my earnings' }).getAttribute('href'), '/invest/earnings');
  assert.deepEqual(funded.notices, [['Earnings claimed.', 'success', 'spoken']]);
});

test('a claim keeps showing its own amount once the balance is empty', async () => {
  const clock = timers(), portfolio = ok(holdings());
  const { view, again } = review({ command: CLAIM, clock, resources: { 'multichain/portfolio': portfolio }, answer: async (path, options) => intent('c1', options.method ? 'AWAITING_APPROVAL' : 'CONFIRMED', costs('1500000')) });
  send(view);
  await ready(view);
  portfolio.data = holdings({ claimableAtomic: '0', claimedAtomic: '1500000' }); again();
  assert.deepEqual(facts(view), ['Network: BNB Smart Chain', 'Earnings to claim: 1.50 USDT']);
  await clock.tick();
  assert.deepEqual(facts(view), ['Network: BNB Smart Chain', 'Earnings claimed: 1.50 USDT']);
});

test('the amount of a purchase, with every digit, and of a claim stay on one line on any screen', () => {
  const coin = { unit: { symbol: 'BNB', decimals: 18 }, payWith: 'BNB on BNB Smart Chain' };
  const line = view => { const row = view.container.querySelector('.iv-review__total'); return [row.querySelector('dt').textContent, row.querySelector('dd').textContent, row.style.getPropertyValue('--n')]; };
  assert.deepEqual(line(review({ command: { ...BUY, asset: 'NATIVE', amountAtomic: '41234567890123456' }, props: coin }).view), ['Total', '0.041234567890123456 BNB', '24']);
  cleanup();
  assert.deepEqual(line(review({ command: { ...BUY, asset: 'NATIVE', amountAtomic: '500000000000000000' }, props: coin }).view), ['Total', '0.5 BNB', '7']);
  cleanup();
  assert.deepEqual(line(review({ command: { ...BUY, amountAtomic: '50500000' } }).view), ['Total', '50.50 USDT', '10'], 'as it was at checkout');
  cleanup();
  const earnings = ok(holdings({ claimableAtomic: '1234567890123456789', usdtDecimals: 18 }));
  assert.deepEqual(line(review({ command: CLAIM, resources: { 'multichain/portfolio': earnings } }).view), ['Earnings to claim', '1.234567 USDT', '13']);
  const css = readFileSync(new URL('../src/styles/invest/review.css', import.meta.url), 'utf8');
  assert.match(css, /\.iv-review \{[^}]*container-type: inline-size/);
  assert.match(css, /\.iv-review__total \{[^}]*flex-wrap: wrap/);
  assert.match(css, /\.iv-review__total dd \{[^}]*max-width: none[^}]*var\(--n\)[^}]*white-space: nowrap/);
});

test('a claim whose amount or fee coin could not be read shows a dash and can still be sent', () => {
  const unread = [{ 'multichain/portfolio': ok(holdings({ claimableAtomic: null })) }, { 'multichain/portfolio': { ...ok(holdings()), error: new Error('unavailable') } }, { 'multichain/portfolio': ok(undefined) }];
  for (const resources of unread) {
    const { view } = review({ command: CLAIM, resources });
    assert.deepEqual(facts(view), ['Network: BNB Smart Chain', 'Earnings to claim: —']);
    cleanup();
  }
  for (const wallets of [ok(holds('0', null)), ok(holds('0', '0', 'unavailable')), { ...ok(holds('0', '0')), error: new Error('unavailable') }]) {
    const { view } = review({ command: CLAIM, resources: { 'multichain/wallet': wallets } });
    assert.equal(view.getByRole('button', { name: /^Send to reID/ }).disabled, false);
    absent(view.queryByText(/You need a little/), 'an unread balance is not an empty one');
    cleanup();
  }
});

test('a refused request keeps the reason from the platform and offers the matching next step', async () => {
  const cases = [
    ['KYC_REQUIRED', 'Verify in reID', approvalOrigin], ['KYC_RECONNECT_REID', 'Verify in reID', approvalOrigin],
    ['MC_HNI_ONLY', 'Contact support', '/invest/support'], ['MC_WHITELIST_ONLY', 'Contact support', '/invest/support'],
    ['MC_PENDING', 'Open Activity', '/invest/activity'], ['MC_PHASE_LEFT', null, null],
  ];
  for (const [code, name, href] of cases) {
    const { message } = publicApiError({ error: { reason: code } });
    const { view } = review({ answer: async () => { throw new PlatformError(message, 409, code); } });
    send(view);
    await waitFor(() => assert.ok(view.getByRole('alert').textContent.startsWith(message)));
    const links = view.queryAllByRole('link').map(a => [a.textContent, a.getAttribute('href')]);
    assert.deepEqual(links, name ? [[name, href]] : [], code);
    assert.ok(view.getByRole('button', { name: 'Try again' }));
    assert.equal(view.getByRole('dialog').dataset.guarded, 'false', 'nothing is waiting, so it closes at once');
    cleanup();
  }
  const odd = review({ answer: async () => { throw 'not an error'; } });
  send(odd.view);
  await waitFor(() => assert.match(odd.view.getByRole('alert').textContent, /^This couldn't be started\. Try again\./));
});

test('a refusal that still gets through shows the backend reason, not a generic permission error', () => {
  for (const [reason, words] of [['KYC_REQUIRED', /^Verify your identity in reID before buying\. Open reID, finish verification, then try again\.$/], ['KYC_RECONNECT_REID', /connect it again/], ['KYC_CONNECT_REID', /Connect reID/], ['KYC_REID_UNAVAILABLE', /could not be reached/], ['MC_HNI_ONLY', /approved HNI investors only\. Contact Support to join the waitlist\.$/], ['MC_WHITELIST_ONLY', /approved early-access investors/]]) {
    const error = publicApiError({ error: { reason } });
    assert.equal(error.code, reason);
    assert.match(error.message, words);
    assert.doesNotMatch(error.message, /\bKYC\b|Contact support/, 'plain words: no jargon, and Support is named as the page');
  }
  assert.equal(publicApiError({ error: { reason: 'MC_APPROVE_USDT' } }).message, 'Approve USDT spending first (step 1), then buy.');
});

// ---------- Closing it (Q11) ----------
test('closing while reID approval is pending asks first, and the checkout can reopen it', async () => {
  const { view, sent, reloaded } = project();
  buy(view);
  assert.equal(view.getByRole('dialog').dataset.guarded, 'false', 'before sending it closes without a question');
  send(view);
  await ready(view);
  assert.equal(view.getByRole('dialog').dataset.guarded, 'true', 'outside clicks and Escape are ignored while waiting');
  press(view, 'Close dialog');
  assert.equal(view.getByRole('alert').querySelector('p').textContent, 'Your purchase is still waiting for approval in reID. You can come back to it from Activity.');
  press(view, 'Keep waiting');
  assert.ok(view.getByText(APPROVE));
  press(view, 'Close dialog');
  press(view, 'Close');
  absent(view.queryByRole('dialog'));
  assert.ok(reloaded.includes('projects/p1/supply'));
  assert.equal(waitingNote(view), 'Purchase waiting for approval – Continue');
  press(view, 'Continue');
  assert.ok(view.getByText(APPROVE), 'the same request reopens');
  assert.equal(view.container.querySelector('.iv-review__total dd').textContent, '100 USDT');
  assert.equal(waitingNote(view), null);
  assert.equal(sent().length, 1, 'without a new one');
});

test('a review closed while it is still being sent to reID is not offered as "Continue"', async () => {
  let release;
  const { view, calls } = project({ answer: path => (path === 'multichain/transactions' ? new Promise(resolve => { release = () => resolve(intent('t1', 'CREATED')); }) : intent('t1', 'AWAITING_APPROVAL')) });
  buy(view);
  send(view);
  await waitFor(() => assert.equal(calls.length, 1));
  assert.equal(view.getByRole('status').textContent, 'Sending to reID…');
  assert.equal(view.getByRole('dialog').dataset.guarded, 'true', 'still guarded while the request is in flight');
  press(view, 'Close dialog');
  press(view, 'Close');
  absent(view.queryByRole('dialog'));
  assert.equal(waitingNote(view), null, 'a request with no intent yet could never move on if reopened');
  await act(async () => { release(); });
  assert.deepEqual(calls.map(call => call.path), ['multichain/transactions', 'multichain/transactions/t1/submit'], 'the one request is finished, and shows in Activity');
  absent(view.queryByRole('dialog'));
  cleanup();
  // The same a moment later: the platform has the order, and is handing it to reID.
  const handing = project({ answer: path => (path.endsWith('/submit') ? new Promise(resolve => { release = () => resolve(intent('t1', 'AWAITING_APPROVAL')); }) : intent('t1', 'CREATED')) });
  buy(handing.view);
  send(handing.view);
  await waitFor(() => assert.equal(handing.calls.length, 2));
  press(handing.view, 'Close dialog');
  press(handing.view, 'Close');
  absent(handing.view.queryByRole('dialog'));
  assert.equal(waitingNote(handing.view), null, 'a second copy of the review would hand the same order over twice');
  await act(async () => { release(); });
  assert.equal(handing.calls.length, 2);
});

test('when the browser closes a waiting review itself, the checkout can still reopen it', async () => {
  const { view, sent } = project();
  buy(view);
  send(view);
  await ready(view);
  press(view, 'Browser closes dialog');
  absent(view.queryByRole('dialog'), 'React state follows the closed dialog, so Buy works again');
  press(view, 'Continue');
  assert.ok(view.getByText(APPROVE));
  assert.equal(sent().length, 1);
});

test('looking at another review does not forget the one that is still waiting', async () => {
  const { view, sent } = project({ portfolio: holdings() });
  buy(view);
  send(view);
  await ready(view);
  press(view, 'Browser closes dialog');
  press(view, 'Claim 1.50 USDT on BNB Smart Chain');
  assert.ok(view.getByRole('dialog', { name: 'Claim earnings' }));
  press(view, 'Close dialog');
  assert.equal(waitingNote(view), 'Purchase waiting for approval – Continue');
  press(view, 'Continue');
  assert.ok(view.getByRole('dialog', { name: 'Buy 4 shares' }));
  assert.equal(sent().length, 1);
});

test('a request that was picked up again and ended is no longer offered', async () => {
  const clock = timers(); let state = 'AWAITING_APPROVAL';
  const { view, notices } = project({ clock, answer: async (path, options) => intent('t1', options.method ? 'AWAITING_APPROVAL' : state) });
  buy(view);
  send(view);
  await ready(view);
  press(view, 'Browser closes dialog');
  assert.equal(clock.polls().length, 0, 'a closed review asks nothing');
  press(view, 'Continue');
  state = 'CONFIRMED';
  await clock.tick();
  assert.ok(view.getByText(/All done\./));
  assert.deepEqual(notices, [['Done. Your shares are in your wallet.', 'success', 'spoken']]);
  press(view, 'Close');
  assert.equal(waitingNote(view), null);
});

test('a claim left waiting on a Coming soon project can be picked up again', async () => {
  const { view, sent } = project({ listingStatus: 'COMING_SOON', portfolio: holdings() });
  press(view, 'Claim 1.50 USDT on BNB Smart Chain');
  send(view);
  await ready(view);
  press(view, 'Browser closes dialog');
  assert.equal(waitingNote(view), 'Claim waiting for approval – Continue');
  press(view, 'Continue');
  assert.ok(view.getByRole('dialog', { name: 'Claim earnings' }));
  assert.equal(sent().length, 1);
});

// ---------- The real sheet ----------
test('in the real sheet, Escape, the backdrop and × close a summary at once, and only ask while reID is waiting', async () => {
  const { Modal: Sheet } = clientRenderer({ '../ActionFeedback': { useActionFeedback: () => ({ registerDialog: () => () => {} }) } }).load('src/components/invest/Modal.tsx');
  const open = () => project({ mocks: { './Modal': { Modal: Sheet } } });
  for (const close of [view => escape(view.getByRole('dialog')), view => fireEvent.click(view.getByRole('dialog')), view => press(view, 'Close dialog')]) {
    const { view, calls } = open();
    buy(view);
    assert.equal(view.getByRole('dialog', { name: 'Buy 4 shares' }).open, true);
    await close(view);
    absent(view.queryByRole('dialog'));
    assert.equal(calls.length, 0);
    cleanup();
  }
  const { view } = open();
  buy(view);
  send(view);
  await ready(view);
  fireEvent.click(view.getByRole('dialog'));
  absent(view.queryByRole('button', { name: 'Keep waiting' }), 'a click beside the sheet is ignored');
  await escape(view.getByRole('dialog'));
  assert.equal(view.getByRole('dialog').open, true);
  assert.ok(view.getByText(/still waiting for approval in reID/));
  press(view, 'Keep waiting');
  await escape(view.getByRole('dialog'), true);
  absent(view.queryByRole('dialog'), 'a browser may close it anyway');
  assert.equal(waitingNote(view), 'Purchase waiting for approval – Continue');
  assert.equal('sheet' in document.documentElement.dataset, false, 'the page behind scrolls again');
});

// ---------- An ended session ----------
/** The project page with the real client and the real session check. `end` ends the session on the platform. */
async function signedIn() {
  const clock = timers(), requests = []; let expired = false;
  const session = { authenticated: true, kind: 'investor', csrfToken: 'synthetic-csrf', user: { id: 'u1', walletAddress: wallet, kycStatus: 'approved' } };
  const page = { 'projects/p1': { id: 'p1', title: 'Portal Project', description: 'A synthetic project.', deploymentMode: 'MULTICHAIN', maxFractions: '1000', minBlocks: 4, listingStatus: 'LIVE', media: [] },
    'projects/p1/supply': { projectId: 'p1', maxFractions: '1000', reservedBlocks: '0', saleable: '1000', sold: '0', pendingReservations: '0', available: '1000', issuedOnChains: '0', chains: [{ chainId: 97, network: 'bsc-testnet', name: BNB.name, status: 'DEPLOYED', contract: '0xc', explorerUrl: null, issued: '0', chainCap: null, saleOpen: true }], phases: [{ number: 1, name: 'Seed', status: 'ACTIVE', whitelist: false, blocks: '1000', sold: '0', reserved: '0', available: '100', priceUsdtMicros: '25000000', startsAt: null, endsAt: null, tier: 'SEED', requiresHni: false }] },
    chains, 'multichain/wallet': holds('1000000000', '1000'), 'multichain/portfolio': { wallet, tronWallet: null, items: [] }, 'auth/session': session,
    'projects/p1/multichain-quote': { chainId: 97, quantity: '4', asset: 'USDT', symbol: 'USDT', decimals: 6, costAtomic: '100000000', usdMicros: '100000000', validForSeconds: 45, phase: { number: 1, name: 'Seed', whitelist: false }, whitelisted: true } };
  globalThis.fetch = async (url, options = {}) => {
    const path = String(url).replace('/api/platform/', '').split('?')[0];
    requests.push([options.method ?? 'GET', path, options.headers]);
    if (expired) return Response.json({ error: { code: 'UNAUTHENTICATED' } }, { status: 401 });
    if (options.method) return Response.json(intent('t1', 'AWAITING_APPROVAL'));
    return path.startsWith('multichain/transactions/') ? Response.json(intent('t1', 'AWAITING_APPROVAL')) : page[path] ? Response.json(page[path]) : Response.json({}, { status: 404 });
  };
  const ticking = Object.create(null);
  for (const name of ['addEventListener', 'removeEventListener', 'dispatchEvent']) ticking[name] = window[name].bind(window);
  Object.assign(ticking, clock.window, { navigator: window.navigator });
  const client = clientRenderer({ './Shell': { useDockOffer() {} }, './platform/ReidMobile': { ReidApprovalQr: () => null }, './Modal': { Modal }, 'next/link': link }, {}, { window: ticking });
  const { InvestorProduct } = client.load('src/components/invest/Product.tsx'), { PlatformProvider } = client.load('src/components/invest/PlatformProvider.tsx');
  const user = { id: 'u1', name: 'Synthetic QA', wallet, kycStatus: 'approved' };
  const view = render(React.createElement(SWRConfig, { value: { provider: () => new Map(), dedupingInterval: 0 } }, React.createElement(PlatformProvider, { user, live: true, portal: true, approvalOrigin, initialSession: session }, React.createElement(InvestorProduct, { id: 'p1' }))));
  await waitFor(() => assert.equal(view.container.querySelector('.iv-pay__go button.btn')?.textContent, 'Buy 4 shares · 100 USDT'));
  return { view, clock, orders: () => requests.filter(([method]) => method === 'POST'), end: () => { expired = true; } };
}
const ended = async view => {
  await waitFor(() => assert.ok(view.getByRole('heading', { name: 'Your session has ended' })));
  absent(view.queryByRole('dialog'));
  absent(view.queryByText('Portal Project'), 'nothing private stays on screen');
  assert.equal(view.getByRole('link', { name: 'Connect with reID' }).getAttribute('href'), '/invest');
};

test('a session that ends in the middle closes everything and asks nothing more', async () => {
  const { view, clock, orders, end } = await signedIn();
  buy(view);
  send(view);
  await ready(view);
  const [order] = orders();
  assert.equal(order[1], 'multichain/transactions');
  assert.equal(order[2]['X-CSRF-Token'], 'synthetic-csrf');
  assert.match(order[2]['Idempotency-Key'], /^[0-9a-f-]{36}$/);
  end();
  await clock.tick();
  await ended(view);
  assert.equal(clock.polls().length, 0);
});

test('a session that ended while the summary was open sends no order', async () => {
  const { view, orders, end } = await signedIn();
  buy(view);
  end();
  send(view);
  await ended(view);
  assert.deepEqual(orders(), []);
});
