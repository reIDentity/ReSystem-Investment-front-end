// Approved investor UX items (7 Dec 2026 audit): checkout blocks and reasons (Q3), the review summary
// before reID (Q4), Explore card wording (Q5), checkout costs (Q7), the header Buy button (Q8),
// early-access eligibility (Q9), project revenue (Q10), the guarded purchase dialog (Q11),
// dialog end states (Q12) and server-wide Explore categories (Q24).
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { clientRenderer } from './client-renderer.mjs';
import { buyBlock, BUY_BLOCK_LABELS, earlyAccessAnswer, phasedView, priceHold } from '../src/lib/platform/multichain-view.ts';
import { publicApiError } from '../src/lib/public-api-errors.ts';
import { proxyConfig, proxyPlatform } from '../src/lib/platform/proxy.ts';
import { KYC_NOTICE } from '../src/lib/platform/portal.ts';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://investor.example.invalid' });
for (const [key, value] of Object.entries({ window: dom.window, self: dom.window, document: dom.window.document, navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement })) Object.defineProperty(globalThis, key, { value, configurable: true });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { act, cleanup, fireEvent, render, waitFor } = await import('@testing-library/react');
afterEach(() => cleanup());

class PlatformError extends Error { constructor(message, status, code) { super(message); this.status = status; this.code = code; } }
const children = ({ children }) => React.createElement(React.Fragment, null, children);
const link = ({ href, children, ...rest }) => React.createElement('a', { href, ...rest }, children);
// The dialog mock keeps the real close paths: the × button and the guarded flag.
// "Browser closes dialog" stands in for a close the browser forces (Chromium's repeated Escape), which reaches `onDismissed`.
const Modal = ({ title, children, onClose, guarded, onDismissed }) => React.createElement('section', { role: 'dialog', 'aria-label': title, 'data-guarded': String(Boolean(guarded)) }, React.createElement('button', { type: 'button', 'aria-label': 'Close dialog', onClick: onClose }, '×'), React.createElement('button', { type: 'button', onClick: onDismissed ?? onClose }, 'Browser closes dialog'), children);
const ui = {
  InvestorShell: children, Panel: ({ title, subtitle, children: inner }) => React.createElement('section', { 'aria-label': title }, subtitle ? React.createElement('p', null, subtitle) : null, inner),
  Tag: ({ children: inner }) => React.createElement('span', { 'data-tag': '' }, inner), Asset: () => null, Modal,
  DataState: ({ error, onRetry }) => (error ? React.createElement('div', null, React.createElement('p', { role: 'alert' }, error.message), onRetry ? React.createElement('button', { type: 'button', onClick: onRetry }, 'Retry') : null) : null),
};
const resource = data => ({ data, error: undefined, isLoading: false, mutate: async () => {} });
const wallet = `0x${'1'.repeat(40)}`;
const chains = { chains: [{ chainId: 97, network: 'bsc-testnet', name: 'BNB Smart Chain Testnet', kind: 'evm', nativeSymbol: 'BNB', nativeDecimals: 18 }] };
const walletWith = (usdt, native) => ({ wallet, tronWallet: null, readAt: '2026-12-07T00:00:00Z', usdtTotalAtomic: usdt, usdtTotalDecimals: 6, complete: true, networks: [{ chainId: 97, network: 'bsc-testnet', status: 'ok', usdt: { balanceAtomic: usdt, decimals: 6 }, native: { balanceAtomic: native, decimals: 18 } }] });
const approvalOrigin = 'https://app.reidentity.example';

/** Fake browser timers, so polling and the two-minute notice run on demand. */
function timers() {
  const intervals = new Map(), timeouts = new Map(); let next = 1;
  const fake = {
    setInterval: fn => { const id = next++; intervals.set(id, fn); return id; }, clearInterval: id => intervals.delete(id),
    setTimeout: (fn, ms) => { const id = next++; timeouts.set(id, { fn, ms }); return id; }, clearTimeout: id => timeouts.delete(id),
  };
  return { window: fake, tick: async () => { for (const fn of [...intervals.values()]) await fn(); }, elapse: ms => { for (const [id, t] of [...timeouts]) if (t.ms <= ms) { timeouts.delete(id); t.fn(); } } };
}

function checkout({ project = {}, phase = {}, kycStatus = 'approved', quote = {}, walletData = walletWith('1000000000', '1000000000000000000'), api, session = null, clock } = {}) {
  const resources = {
    'projects/p1': { id: 'p1', title: 'Portal Project', deploymentMode: 'MULTICHAIN', maxFractions: '1000', minBlocks: 4, listingStatus: 'LIVE', media: [], ...project },
    'projects/p1/supply': { projectId: 'p1', maxFractions: '1000', reservedBlocks: '0', saleable: '1000', sold: '0', pendingReservations: '0', available: '1000', issuedOnChains: '0',
      chains: [{ chainId: 97, network: 'bsc-testnet', name: 'BNB Smart Chain Testnet', status: 'DEPLOYED', contract: '0xc', explorerUrl: null, issued: '0', chainCap: null, saleOpen: true }],
      phases: [{ number: 1, name: 'Seed', status: 'ACTIVE', whitelist: false, blocks: '1000', sold: '0', reserved: '0', available: '100', priceUsdtMicros: '25000000', startsAt: null, endsAt: null, tier: 'SEED', requiresHni: false, ...phase }] },
    chains, 'multichain/wallet': walletData, 'multichain/portfolio': { wallet, tronWallet: null, items: [] },
  };
  const calls = [], requested = [], overview = [];
  const { MultichainProduct } = clientRenderer({
    './PlatformProvider': {
      usePlatform: () => ({ user: { id: 'u1', name: 'QA', wallet, kycStatus }, live: true, portal: true, approvalOrigin, session }),
      useResource: path => {
        requested.push(path);
        if (path?.startsWith('projects/p1/multichain-quote')) {
          const params = new URL(path, 'https://x').searchParams, q = params.get('quantity'), asset = params.get('asset');
          const base = asset === 'NATIVE'
            ? { symbol: 'BNB', decimals: 18, costDisplay: String(0.04 * Number(q)), costAtomic: String(40000000000000000n * BigInt(q)) }
            : { symbol: 'USDT', decimals: 6, costDisplay: String(25 * Number(q)), costAtomic: String(25000000 * Number(q)) };
          return resource({ quantity: q, asset, chainId: 97, usdMicros: String(25000000 * Number(q)), validForSeconds: 45, phase: { number: 1, name: 'Seed', whitelist: !!phase.whitelist }, whitelisted: phase.whitelist ? null : true, ...base, ...quote });
        }
        return resource(path ? resources[path] : undefined);
      },
    },
    '../ActionFeedback': { useActionFeedback: () => ({ notify() {} }) },
    './platform/ReidMobile': { ReidApprovalQr: () => null },
    './InvestorUI': ui,
    './ProjectOverview': { ProjectOverview: props => { overview.push(props); return null; }, SupplyTiles: () => null },
    './ShareAllocation': { ShareAllocation: () => null },
    'next/link': link,
    '@/lib/platform/client': { PlatformError, api: async (path, options = {}) => { calls.push([path, options.body]); if (api) return api(path, options); return { id: 't1', status: 'AWAITING_APPROVAL', approvalUrl: `${approvalOrigin}/approve/t1` }; } },
  }, {}, clock ?? {}).load('src/components/invest/MultichainProduct.tsx');
  const view = render(React.createElement(MultichainProduct, { id: 'p1' }));
  return { view, calls, requested, overview, rerender: () => view.rerender(React.createElement(MultichainProduct, { id: 'p1' })) };
}
const buyButton = view => view.container.querySelector('.iv-full');

// ---------- Q3 / Q9: the Buy button is disabled while a block applies, and says why ----------
test('KYC: Buy is disabled, says "Verify your identity to buy" and links to reID', () => {
  const { view } = checkout({ kycStatus: 'pending' });
  assert.equal(buyButton(view).textContent, 'Verify your identity to buy');
  assert.equal(buyButton(view).disabled, true);
  assert.ok(view.getByText(KYC_NOTICE));
  assert.equal(view.getByRole('link', { name: 'Verify in reID' }).getAttribute('href'), approvalOrigin);
});

test('HNI tiers: Buy is disabled and says "Approved HNI investors only"', () => {
  const { view } = checkout({ phase: { requiresHni: true, tier: 'PRIVATE' } });
  assert.equal(buyButton(view).textContent, 'Approved HNI investors only');
  assert.equal(buyButton(view).disabled, true);
  assert.equal(view.getByRole('link', { name: 'Contact support' }).getAttribute('href'), '/invest/support');
});

test('early access: the quote eligibility answer disables Buy for investors who are not approved', () => {
  const denied = checkout({ phase: { whitelist: true }, quote: { whitelisted: false } });
  assert.equal(buyButton(denied.view).textContent, 'Early-access investors only');
  assert.equal(buyButton(denied.view).disabled, true);
  assert.ok(denied.view.getByText(/This phase is for approved early-access investors\./));
  assert.equal(denied.view.getByRole('link', { name: 'Ask support about early access' }).getAttribute('href'), '/invest/support');
  assert.equal(denied.overview.at(-1).view.walletApproved, false, 'the allocation panels read the same answer');
  assert.doesNotMatch(denied.view.container.textContent, /whitelist/i);
  cleanup();
  const approved = checkout({ phase: { whitelist: true }, quote: { whitelisted: true } });
  assert.match(buyButton(approved.view).textContent, /^Buy 4 shares/);
  assert.equal(buyButton(approved.view).disabled, false);
  assert.equal(approved.overview.at(-1).view.walletApproved, true);
});

test('early-access answers apply only to the same active early-access phase', () => {
  const current = { number: 2, whitelist: true };
  assert.equal(earlyAccessAnswer(current, { phase: { number: 2, whitelist: true }, whitelisted: false }), false);
  assert.equal(earlyAccessAnswer(current, { phase: { number: 2, whitelist: true }, whitelisted: true }), true);
  assert.equal(earlyAccessAnswer(current, { phase: { number: 2, whitelist: true }, whitelisted: null }), undefined);
  assert.equal(earlyAccessAnswer(current, { phase: { number: 1, whitelist: true }, whitelisted: false }), undefined);
  assert.equal(earlyAccessAnswer({ number: 2, whitelist: false }, { phase: { number: 2, whitelist: false }, whitelisted: true }), undefined);
  assert.equal(earlyAccessAnswer(current, undefined), undefined);
  assert.equal(buyBlock(null, false), 'early_access');
  assert.equal(buyBlock('kyc', false), 'kyc');
  assert.equal(buyBlock(null, undefined), null);
  assert.equal(BUY_BLOCK_LABELS.kyc, 'Verify your identity to buy');
  const supply = { projectId: 'p', maxFractions: '10', reservedBlocks: '0', sold: '0', available: '10', chains: [], phases: [] };
  assert.equal('walletApproved' in phasedView(supply, 0), false);
  assert.equal(phasedView(supply, 0, false).walletApproved, false);
});

test('a refusal that still gets through shows the backend reason, not a generic permission error', () => {
  for (const [reason, text] of [['KYC_REQUIRED', /^Verify your identity in reID before buying\. Open reID, finish verification, then try again\.$/], ['KYC_RECONNECT_REID', /connect it again/], ['KYC_CONNECT_REID', /Connect reID/], ['KYC_REID_UNAVAILABLE', /could not be reached/], ['MC_HNI_ONLY', /approved HNI investors only\. Contact Support to join the waitlist\.$/], ['MC_WHITELIST_ONLY', /approved early-access investors/]]) {
    const error = publicApiError({ error: { reason } });
    assert.equal(error.code, reason);
    assert.match(error.message, text);
    assert.doesNotMatch(error.message, /\bKYC\b|Contact support/, 'plain words: no jargon, and Support is named as the page');
  }
  assert.equal(publicApiError({ error: { reason: 'MC_APPROVE_USDT' } }).message, 'Approve USDT spending first (step 1), then buy.');
});

// ---------- Q7: costs up front ----------
test('checkout shows the minimum, the fee wording and how long the price is held', () => {
  const { view } = checkout();
  assert.ok(view.getByText('SHARES · MINIMUM 4'));
  assert.ok(view.getByText('Network fee is paid in addition, from your BNB balance · Price held for 45 s'));
  assert.doesNotMatch(view.container.textContent, /small network fee/);
  assert.equal(priceHold(300), '5 min');
  assert.equal(priceHold(90), '90 s');
  for (const bad of [0, -1, 1.5, '45', undefined, null]) assert.equal(priceHold(bad), null);
});

test('paying with the network coin checks the balance against the quote and offers Deposit when short', () => {
  // 0.1 BNB covers nothing like 4 × 0.04 BNB = 0.16 BNB.
  const { view } = checkout({ walletData: walletWith('0', '100000000000000000') });
  fireEvent.click(view.getByRole('radio', { name: /BNB on BNB Smart Chain/ }));
  assert.equal(buyButton(view).disabled, true);
  const selected = view.container.querySelector('.iv-pay-options label.is-selected');
  assert.equal(selected.querySelector('.iv-pay-add').textContent, 'Deposit');
  assert.equal(selected.querySelector('.iv-pay-add').getAttribute('href'), '/invest/deposit?network=bsc-testnet&asset=fee');
  assert.ok(view.getByText(/Your BNB balance does not cover this total\./));
  cleanup();
  const enough = checkout({ walletData: walletWith('0', '1000000000000000000') });
  fireEvent.click(enough.view.getByRole('radio', { name: /BNB on BNB Smart Chain/ }));
  assert.equal(buyButton(enough.view).disabled, false);
});

// ---------- Q4: a summary before anything is sent to reID ----------
test('Buy opens a summary and nothing is sent to reID until "Send to reID"', async () => {
  document.cookie = 'resystem_ref=friend77; Path=/';
  const { view, calls } = checkout();
  fireEvent.click(buyButton(view));
  const dialog = view.getByRole('dialog', { name: 'Buy 4 shares' });
  const rows = [...dialog.querySelectorAll('.iv-withdraw-summary dl > div')].map(row => `${row.querySelector('dt').textContent}: ${row.querySelector('dd').textContent}`);
  assert.deepEqual(rows, ['Shares: 4', 'Pay with: USDT on BNB Smart Chain', 'Referral code: FRIEND77', 'Total: 100 USDT']);
  assert.ok(view.getByText('Network fee paid separately in BNB.'));
  assert.equal(calls.length, 0);
  fireEvent.click(view.getByRole('button', { name: 'Send to reID' }));
  await waitFor(() => assert.ok(view.getByText(/Approve in your reID app or your browser/)));
  const browser = view.getByRole('link', { name: 'Continue in your browser' });
  assert.equal(browser.getAttribute('href'), `${approvalOrigin}/approve/t1`);
  assert.equal(browser.getAttribute('target'), '_blank');
  assert.equal(calls[0][0], 'multichain/transactions');
  document.cookie = 'resystem_ref=; Max-Age=0; Path=/';
});

function review({ command, resources = {}, api, onClose = () => {}, clock, props = {} }) {
  const calls = [];
  const { MultichainReview } = clientRenderer({
    './PlatformProvider': { usePlatform: () => ({ approvalOrigin }), useResource: path => resource(path ? resources[path] : undefined) },
    '../ActionFeedback': { useActionFeedback: () => ({ notify() {} }) },
    './platform/ReidMobile': { ReidApprovalQr: () => null },
    './InvestorUI': ui, './ProjectOverview': { ProjectOverview: () => null, SupplyTiles: () => null }, './ShareAllocation': { ShareAllocation: () => null },
    'next/link': link,
    '@/lib/platform/client': { PlatformError, api: async (path, options = {}) => { calls.push([path, options.method ?? 'GET']); return api(path, options); } },
  }, {}, clock ?? {}).load('src/components/invest/MultichainProduct.tsx');
  return { view: render(React.createElement(MultichainReview, { command, network: 'BNB Smart Chain', onClose, ...props })), calls };
}
const claim = { type: 'CLAIM', projectId: 'p1', chainId: 97 };
const holdings = { wallet, tronWallet: null, items: [{ projectId: 'p1', title: 'Portal Project', totalShares: '4', chains: [{ chainId: 97, network: 'bsc-testnet', contract: '0xc', shares: '4', claimableAtomic: '1500000', claimedAtomic: '0', usdtDecimals: 6 }] }] };

test('Claim shows the amount and network, and needs the fee coin before it can be sent', () => {
  const empty = review({ command: claim, resources: { chains, 'multichain/wallet': walletWith('0', '0'), 'multichain/portfolio': holdings }, api: async () => ({}) });
  const rows = [...empty.view.container.querySelectorAll('.iv-withdraw-summary dl > div')].map(row => `${row.querySelector('dt').textContent}: ${row.querySelector('dd').textContent}`);
  assert.deepEqual(rows, ['Network: BNB Smart Chain', 'Earnings to claim: 1.5 USDT']);
  assert.ok(empty.view.getByText('Network fee paid separately in BNB.'));
  assert.equal(empty.view.getByRole('button', { name: 'Send to reID' }).disabled, true);
  assert.equal(empty.view.getByRole('link', { name: 'Add BNB' }).getAttribute('href'), '/invest/deposit?network=bsc-testnet&asset=fee');
  cleanup();
  const funded = review({ command: claim, resources: { chains, 'multichain/wallet': walletWith('0', '1000'), 'multichain/portfolio': holdings }, api: async () => ({}) });
  assert.equal(funded.view.getByRole('button', { name: 'Send to reID' }).disabled, false);
  assert.equal(funded.view.queryByRole('link', { name: 'Add BNB' }), null);
});

test('a refused purchase keeps the backend reason and offers the matching next step', async () => {
  const kyc = review({ command: { type: 'BUY', projectId: 'p1', chainId: 97, asset: 'USDT', quantity: '4', amountAtomic: '100000000' }, resources: { chains }, api: async () => { throw new PlatformError('Verify your identity in reID before buying. Open reID, finish verification, then try again.', 403, 'KYC_REQUIRED'); } });
  fireEvent.click(kyc.view.getByRole('button', { name: 'Send to reID' }));
  await waitFor(() => assert.ok(kyc.view.getByText('Verify your identity in reID before buying. Open reID, finish verification, then try again.')));
  assert.equal(kyc.view.getByRole('link', { name: 'Verify in reID' }).getAttribute('href'), approvalOrigin);
  cleanup();
  const pending = review({ command: { type: 'BUY', projectId: 'p1', chainId: 97, asset: 'USDT', quantity: '4', amountAtomic: '100000000' }, resources: { chains }, api: async () => { throw new PlatformError('You already have a purchase waiting on this network.', 409, 'MC_PENDING'); } });
  fireEvent.click(pending.view.getByRole('button', { name: 'Send to reID' }));
  await waitFor(() => assert.equal(pending.view.getByRole('link', { name: 'Open Activity' }).getAttribute('href'), '/invest/activity'));
});

// ---------- Q11: a waiting purchase cannot be lost by closing the dialog ----------
test('closing while reID approval is pending asks first, and the checkout note can reopen it', async () => {
  const { view } = checkout();
  fireEvent.click(buyButton(view));
  fireEvent.click(view.getByRole('button', { name: 'Send to reID' }));
  await waitFor(() => assert.ok(view.getByText(/Approve in your reID app/)));
  const dialog = view.getByRole('dialog');
  assert.equal(dialog.dataset.guarded, 'true', 'outside clicks and Escape are ignored while waiting');
  fireEvent.click(view.getByRole('button', { name: 'Close dialog' }));
  assert.ok(view.getByText('Your purchase is still waiting for approval in reID. You can come back to it from Activity.'));
  fireEvent.click(view.getByRole('button', { name: 'Keep waiting' }));
  assert.ok(view.getByText(/Approve in your reID app/));
  fireEvent.click(view.getByRole('button', { name: 'Close dialog' }));
  fireEvent.click(view.getByRole('button', { name: 'Close' }));
  assert.equal(view.queryByRole('dialog'), null);
  assert.ok(view.getByText(/Purchase waiting for approval –/));
  fireEvent.click(view.getByRole('button', { name: 'Continue' }));
  assert.ok(view.getByText(/Approve in your reID app/), 'the same request reopens without a new one');
});

test('a review closed while it is still being sent to reID is not offered as "Continue"', async () => {
  let release;
  const { view, calls } = checkout({ api: path => path === 'multichain/transactions' ? new Promise(resolve => { release = () => resolve({ id: 't1', status: 'AWAITING_APPROVAL', approvalUrl: `${approvalOrigin}/approve/t1` }); }) : { id: 't1', status: 'AWAITING_APPROVAL', approvalUrl: null } });
  fireEvent.click(buyButton(view));
  fireEvent.click(view.getByRole('button', { name: 'Send to reID' }));
  await waitFor(() => assert.equal(calls.length, 1));
  assert.equal(view.getByRole('dialog').dataset.guarded, 'true', 'still guarded while the request is in flight');
  fireEvent.click(view.getByRole('button', { name: 'Close dialog' }));
  fireEvent.click(view.getByRole('button', { name: 'Close' }));
  assert.equal(view.queryByRole('dialog'), null);
  assert.equal(view.queryByRole('button', { name: 'Continue' }), null, 'a request with no intent yet could never move on if reopened');
  await act(async () => { release(); });
});

test('when the browser closes a waiting review itself, the checkout note can still reopen it', async () => {
  const { view } = checkout();
  fireEvent.click(buyButton(view));
  fireEvent.click(view.getByRole('button', { name: 'Send to reID' }));
  await waitFor(() => assert.ok(view.getByText(/Approve in your reID app/)));
  fireEvent.click(view.getByRole('button', { name: 'Browser closes dialog' }));
  assert.equal(view.queryByRole('dialog'), null, 'React state follows the closed dialog, so Buy works again');
  fireEvent.click(view.getByRole('button', { name: 'Continue' }));
  assert.ok(view.getByText(/Approve in your reID app/), 'the same request reopens without a new one');
});

test('the review keeps the total shown at Buy when a fee-coin quote refreshes', () => {
  const quote = {};
  const { view, rerender } = checkout({ quote });
  fireEvent.click(view.getByRole('radio', { name: /BNB on BNB Smart Chain/ }));
  fireEvent.click(buyButton(view));
  const total = () => view.getByRole('dialog').querySelector('.iv-summary-total dd').textContent;
  assert.equal(total(), '0.16 BNB');
  Object.assign(quote, { costDisplay: '0.17', costAtomic: '170000000000000000' });
  rerender();
  assert.equal(total(), '0.16 BNB', 'not "—" after the 15-second refresh');
});

// ---------- Q12: plain end states ----------
test('a rejected purchase says nothing was charged; slow processing says it stays in Activity', async () => {
  const clock = timers();
  const buy = { type: 'BUY', projectId: 'p1', chainId: 97, asset: 'USDT', quantity: '4', amountAtomic: '100000000' };
  let state = 'AWAITING_APPROVAL';
  const rejected = review({ command: buy, resources: { chains }, clock, api: async (path) => path.endsWith('/submit') || path === 'multichain/transactions' ? { id: 't1', status: 'AWAITING_APPROVAL', approvalUrl: `${approvalOrigin}/approve/t1` } : { id: 't1', status: state, approvalUrl: null } });
  fireEvent.click(rejected.view.getByRole('button', { name: 'Send to reID' }));
  await waitFor(() => assert.ok(rejected.view.getByText(/Approve in your reID app/)));
  state = 'REJECTED';
  await act(async () => { await clock.tick(); });
  assert.ok(rejected.view.getByText('Rejected: nothing was charged.'));
  cleanup();

  const slowClock = timers();
  const slow = review({ command: buy, resources: { chains }, clock: slowClock, api: async () => ({ id: 't2', status: 'BROADCAST', approvalUrl: null }) });
  fireEvent.click(slow.view.getByRole('button', { name: 'Send to reID' }));
  await waitFor(() => assert.ok(slow.view.getByText('Processing. This usually takes under a minute.')));
  act(() => slowClock.elapse(120000));
  assert.match(slow.view.getByRole('status').textContent, /Still processing\. You can close this; the purchase stays in Activity\./);
});

test('success offers View my shares and Activity next to Close', async () => {
  const done = review({ command: { type: 'BUY', projectId: 'p1', chainId: 97, asset: 'USDT', quantity: '4', amountAtomic: '100000000' }, resources: { chains }, api: async () => ({ id: 't3', status: 'CONFIRMED', approvalUrl: null }) });
  fireEvent.click(done.view.getByRole('button', { name: 'Send to reID' }));
  await waitFor(() => assert.ok(done.view.getByText(/All done\./)));
  assert.equal(done.view.getByRole('link', { name: 'View my shares' }).getAttribute('href'), '/invest/wallet');
  assert.equal(done.view.getByRole('link', { name: 'Activity' }).getAttribute('href'), '/invest/activity');
  assert.ok(done.view.getByRole('button', { name: 'Close' }));
});

// ---------- Q10: project revenue in the existing slots ----------
test('the product page reads the existing multichain revenue endpoint, which the BFF allows', async () => {
  const { requested, overview } = checkout();
  assert.ok(requested.includes('projects/p1/multichain/revenue'));
  assert.ok('networkRevenue' in overview.at(-1));
  const config = proxyConfig({ PLATFORM_API_BASE: 'http://127.0.0.1:3005/v1', PLATFORM_APP_ORIGIN: 'https://localhost:3002' });
  const seen = [];
  const request = new Request(`${config.origin}/api/platform/projects/p1/multichain/revenue`, { method: 'GET' });
  const response = await proxyPlatform(request, ['projects', 'p1', 'multichain', 'revenue'], config, async url => { seen.push(String(url)); return Response.json({ ok: true }); });
  assert.equal(response.status, 200);
  assert.deepEqual(seen, ['http://127.0.0.1:3005/v1/projects/p1/multichain/revenue']);
});

function overviewHtml(networkRevenue) {
  const { ProjectOverview } = clientRenderer({
    'next/image': props => React.createElement('img', { alt: props.alt }),
    './InvestorUI': { CopyButton: () => null, DataState: () => null },
  }).load('src/components/invest/ProjectOverview.tsx');
  const html = renderToStaticMarkup(React.createElement(ProjectOverview, {
    project: resource({ id: 'p1', title: 'Portal Project', description: 'x', maxFractions: '1000', media: [] }), state: resource({ totalSupply: '10', remainingSupply: '990' }),
    revenue: resource(undefined), networkRevenue, supplyTotal: '1000', saleLimit: 90n, usdtPrice: '25000000', issuedPercent: '1.00%', networks: [],
  }));
  return new JSDOM(html).window.document;
}
const section = (doc, label) => doc.querySelector(`[aria-label="${label}"]`);
const usdt = micros => ({ REAED: 0n, USDT: micros });

test('verified network revenue fills the money flow and revenue slots; a real zero says "No revenue paid yet"', () => {
  const paid = overviewHtml(resource({ funded: usdt(3000000n), claimed: usdt(1000000n), last30: usdt(2000000n), series: null,
    payments: [{ id: 'a', projectId: 'p1', name: 'Portal Project', hash: `0x${'ab'.repeat(32)}`, block: '9', asset: 'USDT', amount: '3000000', display: '3 USDT', url: 'https://testnet.bscscan.com/tx/0xab', network: 'BNB Smart Chain Testnet' }] }));
  const flow = section(paid, 'Project money flow');
  assert.match(flow.textContent, /\+3 USDT/);
  assert.equal(flow.querySelector('a[href^="https://testnet.bscscan.com"]').getAttribute('target'), '_blank');
  assert.match(flow.textContent, /Total funded\$3\.00/);
  assert.match(flow.textContent, /Paid claims\$1\.00/);
  assert.match(section(paid, 'Revenue so far').textContent, /Last month\$2\.00/);
  const zero = overviewHtml(resource({ funded: usdt(0n), claimed: usdt(0n), last30: usdt(0n), series: null, payments: [] }));
  assert.match(section(zero, 'Project money flow').textContent, /No revenue paid yet\./);
  assert.match(section(zero, 'Revenue so far').textContent, /No revenue paid yet\./);
  assert.doesNotMatch(zero.body.textContent, /Revenue history unavailable/);
  const stale = overviewHtml(resource(null));
  assert.match(section(stale, 'Project money flow').textContent, /We couldn't load revenue right now\./);
  assert.doesNotMatch(section(stale, 'Project money flow').textContent, /\$0\.00/);
});

// ---------- Q8: the header Buy button stays on the project page ----------
function shell(page, path) {
  const { InvestorShell } = clientRenderer({
    './PlatformProvider': { usePlatform: () => ({ user: { id: 'u1', name: 'Synthetic QA', wallet, kycStatus: 'approved' }, live: true, portal: true, prefetch() {} }), useResource: () => resource({ items: [], nextCursor: null }) },
    '../ActionFeedback': { useActionFeedback: () => ({ notify() {}, registerDialog: () => () => {}, available: true }), useFeedbackMessage() {} },
    'next/image': props => React.createElement('img', { alt: props.alt }),
    'next/navigation': { usePathname: () => path, useRouter: () => ({ replace() {}, refresh() {} }) },
    'next/link': link,
    '@/components/Logo': { Logo: () => null },
    '@/lib/platform/client': { api: async () => ({}) },
  }).load('src/components/invest/InvestorUI.tsx');
  return render(React.createElement(InvestorShell, { title: 'x', subtitle: 'x', page }, null));
}
test('the header "Buy shares" button points to the checkout panel on a project page', () => {
  const product = shell('product', '/invest/products/p1');
  assert.equal(product.getByRole('link', { name: 'Buy shares' }).getAttribute('href'), '#invest');
  cleanup();
  const home = shell('home', '/invest/home');
  assert.equal(home.getByRole('link', { name: 'Buy shares' }).getAttribute('href'), '/invest/explore');
});

// ---------- Q5 / Q24: Explore cards and categories ----------
function explore(pages, api) {
  const supply = id => ({ projectId: id, maxFractions: '1000', reservedBlocks: '100', saleable: '900', sold: '250', pendingReservations: '0', available: '650', issuedOnChains: '250',
    chains: [{ chainId: 97, network: 'bsc-testnet', name: 'BNB Smart Chain Testnet', status: 'DEPLOYED', contract: null, explorerUrl: null, issued: '250', chainCap: null, saleOpen: true }],
    phases: [{ number: 1, name: 'Public sale', status: 'ACTIVE', whitelist: false, blocks: '600', sold: '250', reserved: '0', available: '350', priceUsdtMicros: '25000000', startsAt: null, endsAt: null }] });
  const calls = [];
  const { InvestorExplore } = clientRenderer({
    'next/image': props => React.createElement('img', { alt: props.alt }), 'next/link': link, './InvestorUI': ui,
    './PlatformProvider': { useResource(path) {
      if (path === 'projects') return resource(pages[0]);
      if (path === 'multichain/portfolio') return resource({ wallet, tronWallet: null, items: [] });
      if (path?.endsWith('/supply')) return resource(supply(path.split('/')[1]));
      return resource(undefined);
    } },
    '@/lib/platform/client': { api: async path => { calls.push(path); return api(path); } },
  }).load('src/components/invest/HomeExplore.tsx');
  return { view: render(React.createElement(InvestorExplore)), calls };
}
const project = (id, title, category, extra = {}) => ({ id, title, category, deploymentMode: 'MULTICHAIN', maxFractions: '1000', description: `${title} project`, media: [], ...extra });

test('Explore cards use shares, percent sold, the price phase and the minimum, never chain names as a location', () => {
  const { view } = explore([{ items: [project('p1', 'Solar', 'Finance', { minBlocks: 4 }), project('p2', 'Grid', 'Finance', { location: 'Dubai' })], nextCursor: null }]);
  const [solar, grid] = [...view.container.querySelectorAll('.iv-explore-card')];
  assert.match(solar.textContent, /25\.00% sold/);
  assert.match(solar.textContent, /650 shares left/);
  assert.match(solar.textContent, /350 shares available at this price · Min\. 4 shares ≈ 100 USDT/);
  assert.doesNotMatch(solar.textContent, /Reserved|blocks|issued|BNB · Ethereum · TRON/);
  assert.equal(solar.querySelector('small').textContent, '');
  assert.equal(grid.querySelector('small').textContent, 'Dubai');
  assert.doesNotMatch(grid.textContent, /Min\./, 'a minimum of one share is not repeated');
});

test('Explore categories cover every catalogue page, so a match on a later page is never missed', async () => {
  const pages = [{ items: [project('p1', 'Solar', 'Finance')], nextCursor: 'c2' }, { items: [project('p2', 'Clinic', 'Services')], nextCursor: null }];
  const { view, calls } = explore(pages, path => (path === 'projects?cursor=c2' ? pages[1] : null));
  await waitFor(() => assert.deepEqual(view.getAllByRole('tab').map(tab => tab.textContent), ['All', 'Finance', 'Services']));
  assert.deepEqual(calls, ['projects?cursor=c2']);
  fireEvent.click(view.getByRole('tab', { name: 'Services' }));
  assert.deepEqual([...view.container.querySelectorAll('.iv-explore-card h2')].map(node => node.textContent), ['Clinic']);
  assert.equal(view.queryByRole('button', { name: /Next projects/ }), null, 'a category view already covers all pages');
});

test('if a later catalogue page fails, every category stays and a chosen one offers Retry instead of the tabs vanishing', async () => {
  const pages = [{ items: [project('p1', 'Solar', 'Finance')], nextCursor: 'c2' }, { items: [project('p2', 'Clinic', 'Services')], nextCursor: null }];
  let fail = true;
  const { view, calls } = explore(pages, path => { if (fail) throw new Error('offline'); return path === 'projects?cursor=c2' ? pages[1] : null; });
  await waitFor(() => assert.deepEqual(view.getAllByRole('tab').map(tab => tab.textContent), ['All', 'Finance', 'Real-world assets', 'Identity', 'Services', 'Infrastructure']));
  fireEvent.click(view.getByRole('tab', { name: 'Services' }));
  assert.ok(view.getByRole('alert'));
  assert.equal(view.container.querySelector('.iv-explore-empty'), null, 'never a false "nothing here"');
  fail = false;
  fireEvent.click(view.getByRole('button', { name: 'Retry' }));
  await waitFor(() => assert.deepEqual([...view.container.querySelectorAll('.iv-explore-card h2')].map(node => node.textContent), ['Clinic']));
  assert.deepEqual(calls, ['projects?cursor=c2', 'projects?cursor=c2']);
  assert.deepEqual(view.getAllByRole('tab').map(tab => tab.textContent), ['All', 'Finance', 'Services']);
});
