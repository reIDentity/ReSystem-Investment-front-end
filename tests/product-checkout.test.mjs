// The checkout on a project's page: how many shares, what to pay with, why buying is stopped, and what goes to the review.
// Approved items kept from the old screens: Q3 and Q9 (why Buy is disabled), Q7 (costs up front), the minimum order,
// the referral code, HNI tiers, Coming soon, and the choice carried over from the public site.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import React from 'react';
import { clientRenderer } from './client-renderer.mjs';
import { BUY_BLOCK_LABELS, buyBlock, currentPhase, earlyAccessAnswer, isOpen, multichainSaleLimit, priceHold } from '../src/lib/platform/multichain-view.ts';
import { COMING_SOON_NOTICE, HNI_NOTICE, KYC_NOTICE } from '../src/lib/platform/portal.ts';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://investor.example.invalid/invest/products/p1' });
for (const [key, value] of Object.entries({ window: dom.window, self: dom.window, document: dom.window.document, navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement })) Object.defineProperty(globalThis, key, { value, configurable: true });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { act, cleanup, fireEvent, render, waitFor } = await import('@testing-library/react');
afterEach(() => { cleanup(); document.cookie = 'resystem_ref=; Max-Age=0; Path=/'; });

/** Page elements are never handed to `assert` itself: printing one after a failure takes minutes. */
const absent = (node, message = 'expected nothing here') => assert.ok(!node, message);
const same = (a, b, message = 'expected the same element') => assert.ok(a === b, message);
const plain = value => JSON.parse(JSON.stringify(value));
const wallet = `0x${'1'.repeat(40)}`;
const approvalOrigin = 'https://app.reidentity.example';
const NOTHING_ON_SALE = 'There are no shares on sale now.';
const TWO_APPROVALS = "You'll approve in reID. Paying with USDT needs two approvals: a USDT spending approval, then the purchase.";
class PlatformError extends Error { constructor(message, status, code) { super(message); this.status = status; this.code = code; } }
const link = ({ href, children, ...rest }) => { delete rest.prefetch; return React.createElement('a', { href, ...rest }, children); };
const Modal = ({ title, children, onClose }) => React.createElement('section', { role: 'dialog', 'aria-label': title }, React.createElement('button', { type: 'button', 'aria-label': 'Close dialog', onClick: onClose }, '×'), children);

const BNB = { chainId: 97, network: 'bsc-testnet', name: 'BNB Smart Chain Testnet', kind: 'evm', nativeSymbol: 'BNB', nativeDecimals: 18 };
const ETH = { chainId: 11155111, network: 'sepolia', name: 'Ethereum Sepolia', kind: 'evm', nativeSymbol: 'ETH', nativeDecimals: 18 };
const TRON = { chainId: 3448148188, network: 'tron-nile', name: 'TRON Nile', kind: 'tron', nativeSymbol: 'TRX', nativeDecimals: 6 };
const COIN = 10n ** 18n;
const ok = data => ({ data, error: undefined, isLoading: false });
const failed = (message = 'We could not load this right now.', data) => ({ data, error: new Error(message), isLoading: false });
const loading = { data: undefined, error: undefined, isLoading: true };

const phaseOf = (extra = {}) => ({ number: 1, name: 'Seed', status: 'ACTIVE', whitelist: false, blocks: '1000', sold: '0', reserved: '0', available: '100', priceUsdtMicros: '25000000', startsAt: null, endsAt: null, tier: 'SEED', requiresHni: false, ...extra });
/** What the wallet holds on each network. By default 1,000 USDT and one whole coin. */
const holds = (chain, { usdt = '1000000000', coin = String(10n ** BigInt(chain.nativeDecimals)), usdtDecimals = 6, coinDecimals = chain.nativeDecimals, status = 'ok' } = {}) => ({ chainId: chain.chainId, network: chain.network, name: chain.name, status, usdt: { balanceAtomic: usdt, decimals: usdtDecimals }, native: { symbol: chain.nativeSymbol, balanceAtomic: coin, decimals: coinDecimals } });
const walletOf = (...networks) => ok({ wallet, tronWallet: null, readAt: '2026-12-25T10:00:00Z', usdtTotalAtomic: '1000000000', usdtTotalDecimals: 6, complete: true, networks });

/** The whole project page with live-looking data. `legacy` drops every portal field, as an older backend does. */
function checkout({ project = {}, phase = {}, supply = {}, chains = [BNB], sale = () => ({}), balances, kycStatus = 'approved', session = null, portal = true, legacy = false, quote = {}, choice = {}, api, clock } = {}) {
  const without = (value, keys) => (legacy ? Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key))) : value);
  const current = without(phaseOf(phase), ['requiresHni', 'tier']);
  const resources = {
    'projects/p1': ok(without({ id: 'p1', title: 'Portal Project', description: 'A synthetic project.', deploymentMode: 'MULTICHAIN', maxFractions: '1000', minBlocks: 4, listingStatus: 'LIVE', media: [], ...project }, ['minBlocks', 'listingStatus'])),
    'projects/p1/supply': ok({ projectId: 'p1', maxFractions: '1000', reservedBlocks: '0', saleable: '1000', sold: '0', pendingReservations: '0', available: '1000', issuedOnChains: '0',
      chains: chains.map(c => ({ chainId: c.chainId, network: c.network, name: c.name, status: 'DEPLOYED', contract: `0x${'c'.repeat(40)}`, explorerUrl: null, issued: '0', chainCap: null, saleOpen: true, ...sale(c) })),
      phases: [current], ...supply }),
    chains: ok({ chains, comingSoon: [] }),
    'multichain/wallet': balances ?? walletOf(...chains.map(c => holds(c))),
    'multichain/portfolio': ok({ wallet, tronWallet: null, items: [] }),
    'projects/p1/multichain/revenue': ok(undefined),
  };
  const calls = [], requested = [], reloaded = [];
  /** 25 USDT a share, or 0.04 of the network's own coin. */
  const priced = path => {
    const ask = new URL(path, 'https://x').searchParams, quantity = ask.get('quantity'), asset = ask.get('asset');
    const chain = chains.find(c => String(c.chainId) === ask.get('chainId'));
    if (typeof quote === 'function') return quote({ quantity, asset, chain, path });
    const micros = BigInt(current.priceUsdtMicros) * BigInt(quantity);
    const cost = asset === 'USDT' ? { symbol: 'USDT', decimals: 6, costAtomic: String(micros) } : { symbol: chain.nativeSymbol, decimals: chain.nativeDecimals, costAtomic: String(4n * 10n ** BigInt(chain.nativeDecimals - 2) * BigInt(quantity)) };
    return ok({ projectId: 'p1', chainId: chain.chainId, quantity, asset, usdMicros: String(micros), validForSeconds: 45, phase: { number: current.number, name: current.name, whitelist: current.whitelist }, whitelisted: current.whitelist ? null : true, ...cost, ...quote });
  };
  const { InvestorProduct } = clientRenderer({
    './PlatformProvider': {
      usePlatform: () => ({ user: { id: 'u1', name: 'Synthetic QA', wallet, kycStatus }, live: true, portal, approvalOrigin, session }),
      useResource: path => {
        requested.push(path);
        const state = !path ? ok(undefined) : path.includes('/multichain-quote?') ? priced(path) : resources[path] ?? ok(undefined);
        return { ...state, mutate: async () => { reloaded.push(path); } };
      },
    },
    '../ActionFeedback': { useActionFeedback: () => ({ notify() {}, registerDialog: () => () => {} }) },
    './platform/ReidMobile': { ReidApprovalQr: () => null },
    './Modal': { Modal },
    './Shell': { useDockOffer() {} },
    'next/link': link,
    '@/lib/platform/client': { PlatformError, api: async (path, options = {}) => { calls.push([path, options.body]); return api ? api(path, options) : { id: 't1', status: 'AWAITING_APPROVAL', approvalUrl: null }; } },
  }, {}, clock ?? {}).load('src/components/invest/Product.tsx');
  const page = () => React.createElement(InvestorProduct, { id: 'p1', ...choice });
  const view = render(page());
  return { view, calls, requested, reloaded, resources, again: () => view.rerender(page()), quotes: () => requested.filter(path => path?.includes('multichain-quote')) };
}

const buyButton = view => view.container.querySelector('.iv-pay__go button.btn');
const amount = view => view.getByLabelText('Share quantity');
const type = (view, value) => fireEvent.change(amount(view), { target: { value } });
const more = view => view.getByLabelText('Increase share quantity');
const less = view => view.getByLabelText('Decrease share quantity');
const preset = (view, value) => view.getByRole('button', { name: value });
/** The big figure ("100 USDT", or a dash) and the line under it. */
const total = view => view.container.querySelector('.iv-order__total .iv-figure').textContent;
const totalNote = view => view.container.querySelector('.iv-order__total .fine').textContent;
const facts = view => Object.fromEntries([...view.container.querySelectorAll('.iv-pay dl.facts > div')].map(row => [row.querySelector('dt').textContent, row.querySelector('dd').textContent]));
const problem = view => view.container.querySelector('.iv-order__error')?.textContent ?? null;
const stops = view => [...view.container.querySelectorAll('.iv-pay__go .note')].map(note => note.textContent);
const networks = view => [...view.container.querySelectorAll('.iv-pay__networks label')].map(label => label.querySelector('span').childNodes[0].textContent);
const network = (view, name) => view.getByRole('radio', { name: new RegExp(`^${name}`) });
const payWith = (view, name) => fireEvent.click(view.getByRole('radio', { name }));
const text = view => view.container.textContent;
/** Only the checkout: the share counts further down have their own "On sale now". */
const checkoutText = view => view.container.querySelector('.iv-buy').textContent;
/** The words that explain the Buy button to a screen reader. */
const explained = view => buyButton(view).getAttribute('aria-describedby').split(' ').map(id => document.getElementById(id).textContent).join(' ');

/** A page clock that only moves when a test moves it. */
function clockAt(iso) {
  let now = Date.parse(iso), next = 1; const intervals = new Map();
  class Clock extends Date { constructor(...args) { super(...(args.length ? args : [now])); } static now() { return now; } }
  const window = { location: { hash: '' }, setInterval: fn => { intervals.set(next, fn); return next++; }, clearInterval: id => intervals.delete(id), setTimeout: () => 0, clearTimeout() {} };
  return { Date: Clock, window, pass: async ms => { now += ms; await act(async () => { for (const fn of [...intervals.values()]) await fn(); }); } };
}

// ---------- How many shares ----------
test('the checkout starts at the project minimum and disables smaller presets and steps', () => {
  const { view } = checkout();
  assert.equal(amount(view).value, '4');
  assert.deepEqual(['1', '10', '50'].map(value => preset(view, value).disabled), [true, false, false]);
  assert.equal(less(view).disabled, true);
  assert.equal(more(view).disabled, false);
  assert.equal(buyButton(view).textContent, 'Buy 4 shares · 100 USDT');
  assert.equal(buyButton(view).disabled, false);
  type(view, '3');
  assert.equal(view.getByRole('alert').textContent, 'The minimum purchase for this project is 4 shares.');
  assert.equal(amount(view).getAttribute('aria-invalid'), 'true');
  same(document.getElementById(amount(view).getAttribute('aria-describedby')), view.getByRole('alert'));
  assert.equal(buyButton(view).disabled, true);
  assert.equal(buyButton(view).textContent, 'Buy shares');
  absent(view.queryByText(/Referral code/));
  assert.ok(view.getByRole('button', { name: 'Add a referral code' }));
});

test('when fewer shares than the minimum remain, the checkout offers exactly the rest', () => {
  const { view } = checkout({ phase: { available: '2' } });
  assert.equal(amount(view).value, '2');
  assert.deepEqual(['1', '10', '50'].map(value => preset(view, value).disabled), [true, true, true]);
  assert.deepEqual([less(view).disabled, more(view).disabled], [true, true]);
  assert.equal(buyButton(view).disabled, false);
  assert.equal(buyButton(view).textContent, 'Buy 2 shares · 50 USDT');
  for (const value of ['1', '3']) { type(view, value); assert.equal(problem(view), 'Only 2 shares remain in this phase, so this purchase must be exactly 2.', value); }
  type(view, '4');
  assert.equal(problem(view), 'Choose up to 2 shares.');
  assert.equal(buyButton(view).disabled, true);
});

test('a sold-out phase never asks for exactly zero shares', () => {
  const { view, quotes } = checkout({ phase: { available: '0' }, choice: { shares: '2' } });
  assert.equal(problem(view), 'The minimum purchase for this project is 4 shares.');
  assert.doesNotMatch(text(view), /Only 0|exactly 0/);
  assert.deepEqual(stops(view), [NOTHING_ON_SALE]);
  assert.equal(totalNote(view), 'Not on sale right now');
  assert.equal(facts(view)['Available at this price'], undefined);
  assert.deepEqual(quotes(), []);
});

test('a typed amount is a whole number of shares that is on sale, no longer than the project is large; nothing else is priced or bought', () => {
  const { view, requested, quotes } = checkout();
  const whole = 'Enter a whole share quantity greater than zero.', most = 'Choose up to 100 shares.';
  for (const [typed, shown, message] of [['', '', whole], ['0', '0', whole], ['007', '007', whole], ['1a2b', '12', null], ['-5', '5', null], ['101', '101', most], ['9'.repeat(30), '9999', most]]) {
    requested.length = 0;
    type(view, typed);
    assert.equal(amount(view).value, shown, typed);
    assert.equal(problem(view), message, typed);
    assert.equal(buyButton(view).disabled, message !== null, typed);
    assert.equal(quotes().length > 0, message === null, `${typed}: a price is only asked for an amount that can be bought`);
    if (message) { assert.equal(total(view), '—', typed); assert.equal(buyButton(view).textContent, 'Buy shares', typed); assert.equal(view.getByRole('alert').textContent, message); }
  }
  type(view, '');
  assert.deepEqual([less(view).disabled, more(view).disabled], [true, true], 'there is no amount to step from');
  fireEvent.click(preset(view, '10'));
  assert.equal(buyButton(view).textContent, 'Buy 10 shares · 250 USDT', 'a preset recovers from a wrong amount');
});

test('minus and plus move by one, stop at the limits, and lead back to an amount that can be bought', () => {
  const { view } = checkout();
  fireEvent.click(more(view));
  assert.equal(amount(view).value, '5');
  fireEvent.click(less(view));
  assert.equal(amount(view).value, '4');
  assert.equal(less(view).disabled, true);
  type(view, '100');
  assert.equal(more(view).disabled, true, 'no more than what is left');
  type(view, '250');
  fireEvent.click(less(view));
  assert.equal(amount(view).value, '249');
  assert.equal(more(view).disabled, true);
  type(view, '1');
  assert.equal(less(view).disabled, true);
  fireEvent.click(more(view));
  assert.equal(amount(view).value, '4', 'one step up from below the minimum reaches the minimum');
  assert.equal(problem(view), null);
});

test('presets show which one is chosen and stop at what is left in the phase', () => {
  const { view } = checkout({ project: { minBlocks: 1 }, phase: { available: '12' } });
  assert.deepEqual(['1', '10', '50'].map(value => [preset(view, value).disabled, preset(view, value).getAttribute('aria-pressed')]), [[false, 'true'], [false, 'false'], [true, 'false']]);
  fireEvent.click(preset(view, '10'));
  assert.equal(amount(view).value, '10');
  assert.equal(preset(view, '10').getAttribute('aria-pressed'), 'true');
  assert.equal(facts(view)['Minimum order'], undefined, 'a minimum of one share is not worth a line');
});

test('the drawing says how much of the project is chosen and whether it shows one block or all of them, and nothing while no amount can be bought', () => {
  const { view } = checkout();
  const art = () => view.container.querySelector('.iv-order__art'), scale = () => view.container.querySelector('.iv-order__scale').textContent;
  assert.equal(art().getAttribute('aria-label'), '4 shares, 0.4% of Portal Project');
  assert.equal(scale(), 'A close look at one block: 1% of Portal Project, or 10 shares.');
  type(view, '11');
  assert.equal(scale(), 'All 100 blocks of Portal Project. Each one is 10 shares.');
  type(view, '101');
  assert.equal(art().getAttribute('aria-label'), null);
  assert.equal(art().getAttribute('aria-hidden'), 'true');
});

// ---------- Why buying is stopped (Q3, Q9) ----------
test('KYC: Buy is disabled, says "Verify your identity to buy" and links to reID', () => {
  const { view } = checkout({ kycStatus: 'pending' });
  assert.equal(buyButton(view).textContent, 'Verify your identity to buy');
  assert.equal(buyButton(view).disabled, true);
  assert.ok(view.getByText(KYC_NOTICE));
  const verify = view.getByRole('link', { name: 'Verify in reID' });
  assert.deepEqual([verify.getAttribute('href'), verify.getAttribute('target'), verify.getAttribute('rel')], [approvalOrigin, '_blank', 'noopener noreferrer']);
  assert.match(explained(view), /^Complete identity verification in reID before buying\./);
  assert.doesNotMatch(text(view), /Paying with USDT needs two approvals/);
});

test('the live session answer about verification wins over the one from sign-in', () => {
  const verified = checkout({ kycStatus: 'pending', session: { user: { kycStatus: 'approved' } } });
  assert.equal(buyButton(verified.view).disabled, false);
  cleanup();
  const lapsed = checkout({ kycStatus: 'approved', session: { user: { kycStatus: 'rejected' } } });
  assert.equal(buyButton(lapsed.view).textContent, 'Verify your identity to buy');
  cleanup();
  const exempt = checkout({ kycStatus: 'not_requested', session: { user: { kycStatus: 'not_requested', kycRequired: false } } });
  absent(exempt.view.queryByText(KYC_NOTICE));
  assert.equal(buyButton(exempt.view).disabled, false);
});

test('HNI tiers: Buy is disabled, says "Approved HNI investors only" and leads to Support', () => {
  const { view } = checkout({ phase: { requiresHni: true, tier: 'PRIVATE' } });
  assert.equal(buyButton(view).textContent, 'Approved HNI investors only');
  assert.equal(buyButton(view).disabled, true);
  assert.deepEqual(stops(view), [`${HNI_NOTICE} Contact support to join the waitlist.`]);
  assert.equal(view.getByRole('link', { name: 'Contact support' }).getAttribute('href'), '/invest/support');
  cleanup();
  const approved = checkout({ phase: { requiresHni: true, tier: 'PRIVATE' }, session: { user: { kycStatus: 'approved', isHni: true } } });
  absent(approved.view.queryByText(/HNI investors only/));
  assert.equal(buyButton(approved.view).disabled, false);
});

test('early access: the answer that comes with the price decides, and an unknown answer stops nobody', () => {
  const denied = checkout({ phase: { whitelist: true }, quote: { whitelisted: false } });
  assert.equal(buyButton(denied.view).textContent, 'Early-access investors only');
  assert.equal(buyButton(denied.view).disabled, true);
  assert.deepEqual(stops(denied.view), ['This phase is for approved early-access investors. Ask support about early access']);
  assert.equal(denied.view.getByRole('link', { name: 'Ask support about early access' }).getAttribute('href'), '/invest/support');
  assert.equal(facts(denied.view)['Early access'], 'Not approved yet');
  assert.doesNotMatch(text(denied.view), /whitelist/i);
  cleanup();
  const approved = checkout({ phase: { whitelist: true }, quote: { whitelisted: true } });
  assert.equal(facts(approved.view)['Early access'], 'You are approved');
  assert.match(buyButton(approved.view).textContent, /^Buy 4 shares/);
  assert.equal(buyButton(approved.view).disabled, false);
  cleanup();
  const unknown = checkout({ phase: { whitelist: true }, quote: { whitelisted: null } });
  assert.equal(facts(unknown.view)['Early access'], 'Checked with the price');
  assert.equal(buyButton(unknown.view).disabled, false, 'the backend still refuses a purchase that is not allowed');
  cleanup();
  const other = checkout({ phase: { whitelist: true }, quote: { whitelisted: false, phase: { number: 2, name: 'Later', whitelist: true } } });
  assert.equal(facts(other.view)['Early access'], 'Checked with the price', 'an answer about another phase is no answer');
  cleanup();
  assert.equal(facts(checkout().view)['Early access'], undefined, 'phases for everyone do not mention it');
});

test('several reasons are given one at a time, in the order the backend refuses', () => {
  const closed = { phase: { requiresHni: true, whitelist: true }, quote: { whitelisted: false } };
  assert.equal(buyButton(checkout({ ...closed, kycStatus: 'pending' }).view).textContent, BUY_BLOCK_LABELS.kyc);
  cleanup();
  assert.equal(buyButton(checkout(closed).view).textContent, BUY_BLOCK_LABELS.hni);
  cleanup();
  assert.equal(buyButton(checkout({ ...closed, session: { user: { kycStatus: 'approved', isHni: true } } }).view).textContent, BUY_BLOCK_LABELS.early_access);
  cleanup();
  const { view } = checkout({ ...closed, kycStatus: 'pending', phase: { ...closed.phase, available: '0' } });
  assert.deepEqual(stops(view), [NOTHING_ON_SALE], 'with nothing on sale, verifying would not help');
  assert.equal(buyButton(view).textContent, 'Buy shares');
});

test('early-access answers apply only to the same active early-access phase', () => {
  const current = { number: 2, whitelist: true };
  const answer = (number, whitelisted, whitelist = true) => earlyAccessAnswer(current, { phase: { number, whitelist }, whitelisted });
  assert.deepEqual([answer(2, false), answer(2, true), answer(2, null), answer(1, false), answer(2, false, false)], [false, true, undefined, undefined, undefined]);
  assert.equal(earlyAccessAnswer({ number: 2, whitelist: false }, { phase: { number: 2, whitelist: false }, whitelisted: true }), undefined);
  assert.equal(earlyAccessAnswer(current, undefined), undefined);
  assert.equal(buyBlock(null, false), 'early_access');
  assert.equal(buyBlock('kyc', false), 'kyc');
  assert.equal(buyBlock(null, undefined), null);
  assert.equal(BUY_BLOCK_LABELS.kyc, 'Verify your identity to buy');
});

// ---------- The phase that sells ----------
test('with early access and the public sale both open, everything on screen belongs to the public one, as every purchase does', () => {
  const early = phaseOf({ number: 1, name: 'Early', whitelist: true, requiresHni: true, blocks: '300', available: '300', priceUsdtMicros: '20000000' });
  const everyone = { number: 2, name: 'Public', blocks: '500', sold: '440', available: '60' };
  const both = extra => ({ phase: { ...everyone, ...extra }, supply: { sold: '440', available: '560', phases: [early, phaseOf({ ...everyone, ...extra })] } });
  const { view } = checkout(both());
  assert.deepEqual(facts(view), { 'Price per share': '25 USDT', 'Available at this price': '60 shares', 'Minimum order': '4 shares', 'Network fee': 'Paid in addition, from your BNB balance' });
  assert.deepEqual(stops(view), [], 'nobody needs to be an HNI investor or approved for early access');
  assert.equal(buyButton(view).textContent, 'Buy 4 shares · 100 USDT');
  assert.equal(buyButton(view).disabled, false);
  type(view, '61');
  assert.equal(problem(view), 'Choose up to 60 shares.');
  cleanup();
  // The platform goes on selling from the public phase once that is sold out. So nothing can be bought, whatever early access has left.
  const out = checkout(both({ sold: '500', available: '0' })).view;
  assert.deepEqual(stops(out), [NOTHING_ON_SALE]);
  assert.equal(buyButton(out).disabled, true);
});

test('the page picks the same phase as the platform, whichever phases run, are paused, sold out, for early access or for HNI investors', () => {
  const now = Date.parse('2026-12-26T12:00:00Z'), before = '2026-12-01T00:00:00Z', at = '2026-12-26T12:00:00.000Z', after = '2027-01-31T00:00:00Z';
  /** The platform's own rule: activePhase in src/multichain/service.ts of the backend, which reads the phases by number. */
  const platform = phases => {
    const open = [...phases].sort((a, b) => a.number - b.number).filter(p => p.status === 'ACTIVE' && (!p.startsAt || new Date(p.startsAt) <= new Date(now)) && (!p.endsAt || new Date(p.endsAt) > new Date(now)));
    return open.find(p => !p.whitelist) ?? open[0];
  };
  const chains = [{ status: 'DEPLOYED', saleOpen: true }], kinds = [];
  for (const status of ['DRAFT', 'ACTIVE', 'PAUSED', 'CLOSED']) for (const whitelist of [true, false]) for (const requiresHni of [true, false]) for (const available of ['0', '10'])
    for (const [startsAt, endsAt] of [[null, null], [before, null], [null, after], [before, after], [after, null], [null, before], [at, null], [null, at]]) kinds.push({ status, whitelist, requiresHni, available, startsAt, endsAt });
  const wrong = [], chosen = new Set();
  for (const a of kinds) for (const b of kinds) {
    const one = { ...a, number: 1 }, two = { ...b, number: 2 }, expected = platform([one, two]);
    for (const phases of [[one, two], [two, one]]) {
      const picked = currentPhase({ phases }, now), { limit } = multichainSaleLimit({ chains, phases }, now);
      chosen.add(expected?.number ?? 'none');
      // With no phase open the platform refuses every purchase, so whichever one the page shows, it sells nothing.
      if (expected ? picked !== expected || limit !== BigInt(expected.available) : limit !== 0n) wrong.push(JSON.stringify(phases));
    }
  }
  assert.deepEqual([wrong.length, wrong[0]], [0, undefined]);
  assert.deepEqual([...chosen].sort(), [1, 2, 'none']);
  // Phases go by their number, not by the order they arrive in.
  const list = [3, 1, 2].map(number => phaseOf({ number }));
  assert.equal(currentPhase({ phases: list }, now).number, 1);
  assert.deepEqual(list.map(phase => phase.number), [3, 1, 2], 'the answer itself is left alone');
});

test('a phase whose dates cannot be read never counts as open', () => {
  const now = Date.parse('2026-12-26T12:00:00Z'), chains = [{ status: 'DEPLOYED', saleOpen: true }];
  for (const dates of [{ startsAt: 'soon' }, { endsAt: 'later' }, { startsAt: 'soon', endsAt: 'later' }]) {
    const odd = phaseOf({ number: 1, ...dates });
    assert.equal(isOpen(odd, now), false);
    assert.equal(multichainSaleLimit({ chains, phases: [odd] }, now).limit, 0n);
    assert.equal(currentPhase({ phases: [odd, phaseOf({ number: 2, whitelist: true })] }, now).number, 2, 'another phase that does run is the one');
    const { view } = checkout({ phase: dates });
    assert.deepEqual(stops(view), [NOTHING_ON_SALE]);
    assert.equal(buyButton(view).disabled, true);
    cleanup();
  }
});

// ---------- What it costs and how it is paid (Q7) ----------
test('the price, what is left, the minimum, the fee and how long the price is held are said before Buy', () => {
  const { view } = checkout({ phase: { blocks: '2000', available: '1250' }, project: { maxFractions: '10000' }, supply: { maxFractions: '10000', available: '10000' } });
  assert.deepEqual(facts(view), { 'Price per share': '25 USDT', 'Available at this price': '1,250 shares', 'Minimum order': '4 shares', 'Network fee': 'Paid in addition, from your BNB balance' });
  assert.equal(total(view), '100 USDT');
  assert.equal(totalNote(view), 'Price held for 45 s once sent to reID', 'the platform fixes the price when it gets the order, not before');
  assert.equal(explained(view), TWO_APPROVALS);
  assert.ok(view.getByText('Returns depend on future revenue. Review the exact transaction before signing.'));
  assert.doesNotMatch(text(view), /small network fee/);
  cleanup();
  assert.equal(totalNote(checkout({ quote: { validForSeconds: undefined } }).view), 'Confirmed price', 'no time is invented');
  assert.deepEqual([priceHold(45), priceHold(300), priceHold(90)], ['45 s', '5 min', '90 s']);
  for (const bad of [0, -1, 1.5, '45', undefined, null]) assert.equal(priceHold(bad), null);
});

test('paying with the network coin is priced by the quote alone, checked against the balance, and offers Deposit when short', () => {
  // A tenth of a coin does not cover 4 × 0.04 = 0.16.
  const { view } = checkout({ balances: walletOf(holds(BNB, { usdt: '0', coin: String(COIN / 10n) })) });
  payWith(view, 'BNB');
  assert.equal(total(view), '0.16 BNB');
  assert.equal(totalNote(view), "100 USDT at today's rate · Price held for 45 s once sent to reID");
  assert.equal(buyButton(view).disabled, true);
  assert.equal(view.getByRole('link', { name: 'Deposit BNB on BNB Smart Chain' }).getAttribute('href'), '/invest/deposit?network=bsc-testnet&asset=fee');
  assert.equal(view.getByText(/Your BNB balance does not cover this total\./).querySelector('a').getAttribute('href'), '/invest/deposit?network=bsc-testnet&asset=fee');
  assert.equal(explained(view), "Your BNB balance does not cover this total. Add BNB You'll approve the purchase in reID.", 'a coin payment has no spending approval');
  cleanup();
  const enough = checkout({ balances: walletOf(holds(BNB, { usdt: '0' })) });
  assert.equal(buyButton(enough.view).disabled, true, 'there is no USDT');
  payWith(enough.view, 'BNB');
  assert.equal(network(enough.view, 'BNB Smart Chain').checked, true);
  assert.equal(enough.view.getByText('You have 1 BNB').tagName, 'SMALL');
  assert.equal(buyButton(enough.view).disabled, false);
  assert.equal(buyButton(enough.view).textContent, 'Buy 4 shares · 0.16 BNB');
  absent(enough.view.queryByRole('link', { name: /^Deposit/ }));
});

test('a balance that could not be read is said to be unavailable, never zero, and does not stop the purchase', () => {
  for (const balances of [walletOf(holds(BNB, { status: 'unavailable' })), walletOf(holds(BNB, { usdt: null, coin: null })), failed('Unavailable'), failed('Unavailable', walletOf(holds(BNB, { usdt: '0', coin: '0' })).data), walletOf()]) {
    const { view } = checkout({ balances });
    for (const asset of ['USDT', 'BNB']) {
      payWith(view, asset);
      assert.ok(view.getByText('Balance unavailable'), asset);
      assert.doesNotMatch(text(view), /You have|does not cover|You also need/, asset);
      absent(view.queryByRole('link', { name: /^Deposit/ }), asset);
      assert.equal(buyButton(view).disabled, false, `${asset}: the backend checks the balance`);
    }
    cleanup();
  }
  // Balance and quote in different units cannot be compared, so nothing is claimed about them.
  const { view } = checkout({ balances: walletOf(holds(BNB, { coin: '1000', coinDecimals: 6 })) });
  payWith(view, 'BNB');
  assert.doesNotMatch(text(view), /does not cover/);
});

test('an empty coin balance is short before any price is known', () => {
  const { view } = checkout({ balances: walletOf(holds(BNB, { coin: '0' })), quote: () => loading });
  payWith(view, 'BNB');
  assert.ok(view.getByText('You have 0 BNB'));
  assert.ok(view.getByRole('link', { name: 'Deposit BNB on BNB Smart Chain' }));
  assert.equal(total(view), '—', 'the coin price is not worked out from the USDT price');
  assert.equal(totalNote(view), 'Checking the price…');
  assert.equal(buyButton(view).disabled, true);
});

test('USDT must cover the whole total, and the network fee needs a little of the network coin', () => {
  const short = checkout({ balances: walletOf(holds(BNB, { usdt: '99999999' })) });
  assert.ok(short.view.getByText('You have 99.99 USDT'), 'never rounded up to an amount that is not there');
  assert.equal(short.view.getByRole('link', { name: 'Deposit USDT on BNB Smart Chain' }).getAttribute('href'), '/invest/deposit?network=bsc-testnet');
  assert.equal(buyButton(short.view).disabled, true);
  // The grey button has a reason in words, for the eye and for a screen reader, and the way out next to it.
  assert.equal(short.view.getByText(/^Your USDT on BNB Smart Chain does not cover this total\./).querySelector('a').getAttribute('href'), '/invest/deposit?network=bsc-testnet');
  assert.match(explained(short.view), /^Your USDT on BNB Smart Chain does not cover this total\. Deposit USDT You'll approve in reID\./);
  type(short.view, '3'.repeat(6)); assert.doesNotMatch(text(short.view), /does not cover/, 'more shares than there are has no total to compare with');
  cleanup();
  const exact = checkout({ balances: walletOf(holds(BNB, { usdt: String(100n * COIN), usdtDecimals: 18 })) });
  assert.ok(exact.view.getByText('You have 100 USDT'), 'networks count USDT with different decimals');
  assert.equal(buyButton(exact.view).disabled, false);
  cleanup();
  const noFee = checkout({ balances: walletOf(holds(BNB, { coin: '0' })) });
  assert.equal(noFee.view.getByText(/You also need a little BNB for the network fee\./).querySelector('a').getAttribute('href'), '/invest/deposit?network=bsc-testnet&asset=fee');
  assert.equal(noFee.view.getByRole('link', { name: 'Add BNB' }).textContent, 'Add BNB');
  assert.equal(buyButton(noFee.view).disabled, true);
  assert.match(explained(noFee.view), /^You also need a little BNB for the network fee\./); assert.doesNotMatch(text(noFee.view), /does not cover/);
  cleanup();
  // A new wallet has neither.
  assert.match(explained(checkout({ balances: walletOf(holds(BNB, { usdt: '0', coin: '0' })) }).view), /^Your USDT on BNB Smart Chain does not cover this total\. Deposit USDT You also need a little BNB for the network fee\. Add BNB You'll approve/);
});

test('the first network with enough USDT is chosen until the investor picks one', () => {
  const chains = [BNB, ETH, TRON];
  const balances = walletOf(holds(BNB, { usdt: '120000000' }), holds(ETH, { usdt: '1000000000' }), holds(TRON, { usdt: '0' }));
  const { view, quotes } = checkout({ chains, balances });
  assert.deepEqual(networks(view), ['BNB Smart Chain', 'Ethereum', 'TRON']);
  assert.equal(network(view, 'BNB Smart Chain').checked, true);
  fireEvent.click(preset(view, '10'));
  assert.equal(network(view, 'Ethereum').checked, true, '250 USDT is only on Ethereum');
  assert.equal(facts(view)['Network fee'], 'Paid in addition, from your ETH balance');
  fireEvent.click(network(view, 'TRON'));
  assert.equal(network(view, 'TRON').checked, true);
  assert.equal(facts(view)['Network fee'], 'Paid in addition, from your TRX balance');
  assert.equal(buyButton(view).disabled, true);
  payWith(view, 'BNB / ETH / TRX');
  assert.equal(network(view, 'TRON').checked, true, 'changing what to pay with keeps the network');
  assert.equal(quotes().at(-1), `projects/p1/multichain-quote?chainId=${TRON.chainId}&asset=NATIVE&quantity=10`);
  assert.equal(total(view), '0.4 TRX');
  cleanup();
  const poor = checkout({ chains, balances: walletOf(...chains.map(c => holds(c, { usdt: '0' }))) });
  assert.equal(network(poor.view, 'BNB Smart Chain').checked, true);
  assert.equal(poor.view.getAllByRole('link', { name: /^Deposit USDT on/ }).length, 3);
});

test('only networks that are deployed and selling are offered', () => {
  const states = { [BNB.chainId]: { saleOpen: false }, [ETH.chainId]: {}, [TRON.chainId]: { status: 'PENDING', contract: null, saleOpen: null } };
  const { view } = checkout({ chains: [BNB, ETH, TRON], sale: c => states[c.chainId] });
  assert.deepEqual(networks(view), ['Ethereum']);
  assert.deepEqual([...view.container.querySelectorAll('.iv-pay .segmented label')].map(label => label.textContent), ['USDT', 'ETH']);
  assert.equal(buyButton(view).disabled, false);
  cleanup();
  const none = checkout({ sale: () => ({ saleOpen: false }) });
  assert.ok(none.view.getByText('No network is selling this project right now.'));
  assert.deepEqual(stops(none.view), ["Sales haven't opened yet."]);
  assert.equal(buyButton(none.view).disabled, true);
  absent(none.view.queryByRole('radio'));
});

test('large amounts keep every digit, and a small coin amount is never shown as nothing', () => {
  const huge = String(Number.MAX_SAFE_INTEGER); // The most shares a project page can count. Their price is far beyond a plain number.
  const { view } = checkout({ project: { maxFractions: huge, minBlocks: 1 }, supply: { maxFractions: huge, available: huge }, phase: { blocks: huge, available: huge, priceUsdtMicros: '1000001' }, balances: walletOf(holds(BNB, { usdt: `${huge}0000000` })), choice: { shares: huge } });
  assert.equal(buyButton(view).textContent, 'Buy 9,007,199,254,740,991 shares · 9,007,208,261,940,245.740991 USDT');
  assert.equal(facts(view)['Available at this price'], '9,007,199,254,740,991 shares');
  cleanup();
  const tiny = checkout({ quote: ({ quantity, asset, chain }) => ok({ chainId: chain.chainId, quantity, asset, symbol: 'BNB', decimals: 18, costAtomic: '400000000000', usdMicros: '250', validForSeconds: 45 }) });
  payWith(tiny.view, 'BNB');
  assert.equal(total(tiny.view), '0.0000004 BNB');
  assert.equal(buyButton(tiny.view).textContent, 'Buy 4 shares · 0.0000004 BNB');
  cleanup();
  const long = checkout({ quote: ({ quantity, asset, chain }) => ok({ chainId: chain.chainId, quantity, asset, symbol: 'BNB', decimals: 18, costAtomic: '123456789012345678', usdMicros: '100000000', validForSeconds: 45 }) });
  payWith(long.view, 'BNB');
  assert.equal(total(long.view), '0.123456 BNB', 'the big figure is shortened');
  fireEvent.click(buyButton(long.view));
  assert.equal(long.view.container.querySelector('.iv-review__total dd').textContent, '0.123456789012345678 BNB', 'the review is not');
});

// ---------- The price ----------
test('while a USDT price loads the listed total stays, marked as busy, and Buy waits', () => {
  let state = loading;
  const { view, again } = checkout({ quote: ({ quantity, asset, chain }) => (state === loading ? loading : ok({ chainId: chain.chainId, quantity, asset, symbol: 'USDT', decimals: 6, costAtomic: '100000000', usdMicros: '100000000', validForSeconds: 45 })) });
  assert.equal(total(view), '100 USDT');
  assert.equal(totalNote(view), 'Checking the price…');
  const box = view.container.querySelector('.iv-order__total');
  assert.deepEqual([box.getAttribute('aria-busy'), box.getAttribute('aria-live')], ['true', 'polite']);
  assert.equal(buyButton(view).disabled, true);
  assert.equal(buyButton(view).textContent, 'Buy shares');
  state = 'priced';
  again();
  assert.equal(box.getAttribute('aria-busy'), 'false');
  assert.equal(buyButton(view).disabled, false);
});

test('a price for another amount, asset or network is never used', () => {
  const priced = { symbol: 'USDT', decimals: 6, costAtomic: '100000000', usdMicros: '100000000', validForSeconds: 45 };
  for (const wrong of [{ quantity: '4' }, { asset: 'NATIVE' }, { chainId: ETH.chainId }]) {
    const { view } = checkout({ quote: ({ quantity, asset, chain }) => ok({ quantity, asset, chainId: chain.chainId, ...priced, ...wrong }) });
    fireEvent.click(preset(view, '10'));
    assert.equal(total(view), '250 USDT', 'the listed total for the amount on screen');
    assert.equal(totalNote(view), 'Checking the price…');
    assert.equal(buyButton(view).disabled, true, JSON.stringify(wrong));
    cleanup();
  }
});

test('an amount with cents is written out in every line of checkout, and a fee coin keeps its own digits', () => {
  const price = { phase: { priceUsdtMicros: '12625000' } }, balances = walletOf(holds(BNB, { usdt: '75500000', coin: String(COIN / 2n) }));
  const { view } = checkout({ ...price, balances });
  assert.deepEqual([total(view), facts(view)['Price per share'], buyButton(view).textContent], ['50.50 USDT', '12.625 USDT', 'Buy 4 shares · 50.50 USDT']);
  assert.ok(view.getByText('You have 75.50 USDT'));
  payWith(view, 'BNB');
  assert.ok(view.getByText('You have 0.5 BNB'));
  assert.equal(total(view), '0.16 BNB');
  assert.match(totalNote(view), /^50\.50 USDT at today's rate/);
  cleanup();
  assert.equal(total(checkout({ ...price, quote: () => loading }).view), '50.50 USDT', 'and so is the listed total while the price is checked');
});

test('the price per share is the one the total was made of, even when the listed price is a moment older', () => {
  const { view } = checkout({ quote: { priceUsdtMicros: '26000000', costAtomic: '104000000', usdMicros: '104000000' } });
  assert.equal(facts(view)['Price per share'], '26 USDT');
  assert.equal(buyButton(view).textContent, 'Buy 4 shares · 104 USDT');
  cleanup();
  for (const priceUsdtMicros of [undefined, null, '-1', 'soon']) {
    assert.equal(facts(checkout({ quote: { priceUsdtMicros } }).view)['Price per share'], '25 USDT', 'without one in the answer, the listed price');
    cleanup();
  }
});

test('a price that could not be confirmed shows no total, keeps the reason, and can be asked for again', () => {
  const stale = { symbol: 'USDT', decimals: 6, costAtomic: '100000000', usdMicros: '100000000', validForSeconds: 45 };
  const { view, reloaded } = checkout({ quote: ({ quantity, asset, chain }) => failed('You already have a purchase waiting on this network.', { quantity, asset, chainId: chain.chainId, ...stale }) });
  assert.equal(total(view), '—', 'not the listed total, and not the last price either');
  assert.equal(totalNote(view), 'The price could not be confirmed');
  assert.equal(buyButton(view).disabled, true);
  assert.equal(view.getByRole('alert').querySelector('p').textContent, 'You already have a purchase waiting on this network.');
  fireEvent.click(view.getByRole('button', { name: 'Retry' }));
  assert.deepEqual(reloaded, ['projects/p1/multichain-quote?chainId=97&asset=USDT&quantity=4']);
});

// ---------- Whether there is a sale ----------
test('a sale that could not be read is said to be unknown: no price, no stock, nothing to buy', () => {
  for (const old of [undefined, 'cached']) {
    const page = checkout();
    page.resources['projects/p1/supply'] = failed('Supply unavailable', old && page.resources['projects/p1/supply'].data);
    page.requested.length = 0;
    page.again();
    const { view } = page;
    assert.deepEqual(stops(view), ['The sale could not be checked right now, so nothing can be bought.']);
    assert.equal(explained(view), 'The sale could not be checked right now, so nothing can be bought.');
    assert.equal(total(view), '—');
    assert.equal(totalNote(view), 'The price could not be read');
    assert.deepEqual(facts(view), { 'Price per share': '—', 'Minimum order': '4 shares', 'Network fee': 'Paid in addition, from your fee coin balance' });
    assert.ok(view.getByText('The networks could not be read right now.'));
    assert.ok(['1', '10', '50'].every(value => preset(view, value).disabled));
    assert.equal(more(view).disabled, true);
    assert.equal(buyButton(view).disabled, true);
    absent(view.queryByRole('button', { name: 'Add a referral code' }));
    assert.doesNotMatch(text(view), /25 USDT|no shares on sale/);
    assert.deepEqual(page.quotes(), []);
    cleanup();
  }
});

test('networks that could not be read never read as "nothing on sale", and Retry asks for them again', () => {
  const page = checkout();
  page.resources.chains = failed('Networks unavailable');
  page.again();
  assert.deepEqual(stops(page.view), ['The sale could not be checked right now, so nothing can be bought.']);
  assert.ok(page.view.getByText('The networks could not be read right now.'));
  assert.doesNotMatch(checkoutText(page.view), /Checking the networks|no shares on sale|Not on sale/);
  assert.equal(buyButton(page.view).disabled, true);
  page.reloaded.length = 0;
  fireEvent.click(page.view.getByRole('button', { name: 'Retry' }));
  assert.ok(page.reloaded.includes('chains'), String(page.reloaded));
});

test('networks that were read once are kept when a later read fails', () => {
  const page = checkout();
  type(page.view, '12');
  page.resources.chains = failed('Networks unavailable', page.resources.chains.data);
  page.again();
  assert.deepEqual(networks(page.view), ['BNB Smart Chain']);
  assert.equal(buyButton(page.view).textContent, 'Buy 12 shares · 300 USDT');
  assert.equal(buyButton(page.view).disabled, false);
});

test('nothing is said about the sale until it and its networks have been read', () => {
  for (const path of ['projects/p1/supply', 'chains']) {
    const page = checkout();
    page.resources[path] = loading;
    page.again();
    absent(page.view.container.querySelector('.iv-buy'), path);
    assert.ok(page.view.getByText('Loading this project…'), path);
    assert.doesNotMatch(text(page.view), /no shares on sale|on sale right now|could not be|25 USDT/, path);
    cleanup();
  }
});

test('asking again after a failure leaves the checkout where it is', () => {
  const page = checkout();
  type(page.view, '12');
  for (const path of ['projects/p1/supply', 'chains']) {
    const answered = page.resources[path];
    // Retry sets loading while the last error is still known.
    for (const state of [failed('Unavailable'), { ...failed('Unavailable'), isLoading: true }]) {
      page.resources[path] = state;
      page.again();
      assert.equal(amount(page.view).value, '12', path);
      assert.equal(buyButton(page.view).disabled, true, path);
      assert.equal(page.view.getAllByRole('button', { name: 'Retry' }).length, 1, path);
    }
    page.resources[path] = answered;
    page.again();
    assert.equal(buyButton(page.view).textContent, 'Buy 12 shares · 300 USDT', path);
  }
});

test('a phase opens and closes on a page that stays open', async () => {
  const clock = clockAt('2026-12-25T09:59:40Z');
  const { view, quotes } = checkout({ clock, phase: { startsAt: '2026-12-25T10:00:00Z', endsAt: '2026-12-25T10:01:00Z' } });
  assert.deepEqual(stops(view), [NOTHING_ON_SALE]);
  assert.equal(buyButton(view).disabled, true);
  assert.deepEqual(quotes(), []);
  await clock.pass(30000);
  assert.deepEqual(stops(view), []);
  assert.equal(buyButton(view).disabled, false);
  type(view, '7');
  await clock.pass(60000);
  assert.deepEqual(stops(view), [NOTHING_ON_SALE]);
  assert.equal(totalNote(view), 'Not on sale right now');
  assert.equal(total(view), '—');
  assert.equal(buyButton(view).disabled, true);
  assert.equal(amount(view).value, '7', 'what was typed is kept');
});

test('a paused, closed or missing phase sells nothing', () => {
  for (const status of ['PAUSED', 'CLOSED', 'DRAFT']) {
    const { view, quotes } = checkout({ phase: { status } });
    assert.deepEqual(stops(view), [NOTHING_ON_SALE], status);
    assert.equal(facts(view)['Price per share'], '—', status);
    assert.equal(buyButton(view).disabled, true, status);
    assert.deepEqual(quotes(), [], status);
    cleanup();
  }
});

// ---------- The choice made on the public site ----------
test('the amount and network from the address are used like typed ones', () => {
  const { view, quotes } = checkout({ chains: [BNB, ETH], choice: { shares: '12', network: String(ETH.chainId) } });
  assert.equal(amount(view).value, '12');
  assert.equal(network(view, 'Ethereum').checked, true);
  assert.deepEqual(quotes().at(-1), `projects/p1/multichain-quote?chainId=${ETH.chainId}&asset=USDT&quantity=12`);
  assert.equal(buyButton(view).textContent, 'Buy 12 shares · 300 USDT');
  fireEvent.click(network(view, 'BNB Smart Chain'));
  type(view, '5');
  assert.equal(buyButton(view).textContent, 'Buy 5 shares · 125 USDT', 'they are only a start');
});

test('an amount from the address that cannot be bought is explained, never changed or priced', () => {
  for (const [shares, message] of [['2', 'The minimum purchase for this project is 4 shares.'], ['500', 'Choose up to 100 shares.'], ['999999999999999999', 'Choose up to 100 shares.']]) {
    const { view, quotes } = checkout({ choice: { shares } });
    assert.equal(amount(view).value, shares);
    assert.equal(problem(view), message);
    assert.equal(buyButton(view).disabled, true);
    assert.deepEqual(quotes(), [], shares);
    cleanup();
  }
});

test('a network from the address that is closed or unknown falls back to one that sells', () => {
  for (const asked of [String(BNB.chainId), '1', '123456']) {
    const { view } = checkout({ chains: [BNB, ETH], sale: c => (c === BNB ? { saleOpen: false } : {}), choice: { network: asked } });
    assert.deepEqual(networks(view), ['Ethereum'], asked);
    assert.equal(network(view, 'Ethereum').checked, true, asked);
    assert.equal(buyButton(view).disabled, false, asked);
    cleanup();
  }
});

test('the page takes only plain whole numbers from the address', async () => {
  const { default: Page, instant } = clientRenderer({ '@/components/invest/Product': { InvestorProduct: 'investor-product' } }).load('src/app/invest/(authenticated)/products/[slug]/page.tsx');
  const open = async query => { const page = await Page({ params: Promise.resolve({ slug: 'p1' }), searchParams: Promise.resolve(query) }); return [page.key, plain(page.props)]; };
  assert.deepEqual(await open({ shares: '12', network: '97' }), ['p1:12:97', { id: 'p1', shares: '12', network: '97' }]);
  for (const bad of ['', '0', '007', '-5', '1.5', '1e3', ' 4', 'abc', '9'.repeat(19), ['4', '5'], undefined]) assert.deepEqual(await open({ shares: bad, network: bad }), ['p1::', { id: 'p1' }], String(bad));
  assert.notEqual((await open({ shares: '4' }))[0], (await open({ shares: '5' }))[0], 'another choice starts a new checkout');
  assert.equal(instant, false, 'the session is checked on every visit');
});

// ---------- Referral code ----------
test('the referral link code is shown read-only and sent with the purchase', async () => {
  document.cookie = 'resystem_ref=abc123; Path=/';
  const { view, calls } = checkout({ api: async () => { throw new PlatformError('This referral code was not found.', 400); } });
  assert.equal(facts(view)['Referral code'], 'ABC123 Change');
  absent(view.queryByLabelText('Referral code'));
  absent(view.queryByRole('button', { name: 'Add a referral code' }));
  fireEvent.click(buyButton(view));
  assert.equal(calls.length, 0);
  fireEvent.click(view.getByRole('button', { name: /^Send to reID/ }));
  await waitFor(() => assert.ok(view.getByText('This referral code was not found.')));
  assert.equal(calls[0][0], 'multichain/transactions');
  assert.deepEqual(plain(calls[0][1]), { type: 'BUY', projectId: 'p1', chainId: 97, asset: 'USDT', quantity: '4', amountAtomic: '100000000', referralCode: 'ABC123' });
});

test('Change reveals one input; an invalid code blocks buying and an empty one buys without a code', async () => {
  document.cookie = 'resystem_ref=abc123; Path=/';
  const { view, calls } = checkout();
  fireEvent.click(view.getByRole('button', { name: 'Change' }));
  const input = view.getByLabelText('Referral code');
  assert.equal(input.value, 'ABC123');
  assert.equal(facts(view)['Referral code'], undefined);
  assert.equal(view.getAllByRole('textbox').filter(node => node !== amount(view)).length, 1);
  fireEvent.change(input, { target: { value: 'ab-1' } });
  assert.equal(input.value, 'AB1');
  assert.equal(view.getByRole('alert').textContent, 'Enter a referral code of 6 to 16 letters or numbers, or leave it empty.');
  assert.equal(buyButton(view).disabled, true);
  fireEvent.change(input, { target: { value: 'friend77 and much longer' } });
  assert.equal(input.value, 'FRIEND77ANDMUCHL');
  assert.equal(input.maxLength, 16);
  assert.equal(buyButton(view).disabled, false);
  fireEvent.change(input, { target: { value: '' } });
  fireEvent.click(buyButton(view));
  assert.doesNotMatch(view.getByRole('dialog').textContent, /Referral code/);
  fireEvent.click(view.getByRole('button', { name: /^Send to reID/ }));
  await waitFor(() => assert.equal(calls.length > 0, true));
  assert.equal('referralCode' in calls[0][1], false);
});

test('without a link code an investor can add one, and a damaged stored code is ignored', () => {
  document.cookie = 'resystem_ref=%E0%A4%A; Path=/';
  const { view } = checkout();
  assert.equal(facts(view)['Referral code'], undefined);
  fireEvent.click(view.getByRole('button', { name: 'Add a referral code' }));
  const input = view.getByLabelText('Referral code');
  assert.equal(input.value, '');
  assert.equal(buyButton(view).disabled, false, 'an empty code is no code');
  fireEvent.change(input, { target: { value: 'friend77' } });
  fireEvent.click(buyButton(view));
  assert.match(view.getByRole('dialog').textContent, /Referral codeFRIEND77/);
  cleanup();
  absent(checkout({ phase: { available: '0' } }).view.queryByRole('button', { name: 'Add a referral code' }), 'nothing to use it on');
});

// ---------- The Investment Portal flag ----------
test("with the flag off and an older backend there is no referral line, code or KYC notice", async () => {
  document.cookie = 'resystem_ref=abc123; Path=/';
  const { view, calls } = checkout({ portal: false, legacy: true, kycStatus: 'not_requested', session: { user: { kycStatus: 'not_requested' } } });
  assert.equal(amount(view).value, '1');
  assert.deepEqual(['1', '10', '50'].map(value => preset(view, value).disabled), [false, false, false]);
  assert.equal(less(view).disabled, true);
  assert.doesNotMatch(text(view), /Referral code|ABC123|HNI|Coming soon|Minimum order/);
  for (const name of ['Change', 'Add a referral code']) absent(view.queryByRole('button', { name }), name);
  absent(view.queryByText(KYC_NOTICE));
  assert.ok(view.getByText(TWO_APPROVALS));
  assert.deepEqual(Object.keys(facts(view)), ['Price per share', 'Available at this price', 'Network fee']);
  fireEvent.click(buyButton(view));
  fireEvent.click(view.getByRole('button', { name: /^Send to reID/ }));
  await waitFor(() => assert.equal(calls.length > 0, true));
  assert.deepEqual(plain(calls[0][1]), { type: 'BUY', projectId: 'p1', chainId: 97, asset: 'USDT', quantity: '1', amountAtomic: '25000000' });
});

test('with the flag off, portal notices and the minimum appear only when the backend supplies their fields', () => {
  const kyc = checkout({ portal: false, legacy: true, kycStatus: 'pending', session: { user: { kycStatus: 'pending', kycRequired: true } } });
  assert.ok(kyc.view.getByText(KYC_NOTICE));
  cleanup();
  const soon = checkout({ portal: false, project: { listingStatus: 'COMING_SOON' } });
  assert.ok(soon.view.getByText(COMING_SOON_NOTICE));
  assert.deepEqual([COMING_SOON_NOTICE, KYC_NOTICE, HNI_NOTICE], ['This project is coming soon. Purchases open when it launches.', 'Complete identity verification in reID before buying.', 'This sale tier is open to approved HNI investors only.']);
  absent(soon.view.queryByRole('button', { name: /^Buy / }));
  cleanup();
  const minimum = checkout({ portal: false });
  assert.equal(amount(minimum.view).value, '4');
  absent(minimum.view.queryByRole('button', { name: 'Add a referral code' }));
  cleanup();
  const hni = checkout({ portal: false, phase: { requiresHni: true } });
  assert.match(stops(hni.view)[0], /^This sale tier is open to approved HNI investors only\./);
});

test('the flag stays on the server: these pages never read it themselves', () => {
  for (const file of ['Product', 'Checkout', 'Review']) assert.doesNotMatch(readFileSync(new URL(`../src/components/invest/${file}.tsx`, import.meta.url), 'utf8'), /process\.env|lib\/platform\/features/, file);
});

// ---------- Coming soon ----------
test('a Coming soon project shows that, and no amount, payment or Buy, whatever its supply says (flag on or off)', () => {
  for (const portal of [true, false]) {
    const { view, quotes } = checkout({ portal, project: { listingStatus: 'COMING_SOON' }, choice: { shares: '10', network: '97' } });
    const section = view.container.querySelector('.iv-buy');
    assert.equal(section.querySelector('h2').textContent, 'Not on sale yet');
    assert.equal(section.querySelector('.lead').textContent, COMING_SOON_NOTICE);
    absent(section.querySelector('input, button, .stepper, .iv-pay, .iv-order__total'));
    assert.deepEqual([...section.querySelectorAll('a')].map(a => [a.textContent, a.getAttribute('href')]), [['Explore live projects', '/invest/explore']], 'the only way on leads to what is on sale');
    absent(view.queryByRole('button', { name: /^Buy|Add a referral code/ }));
    absent(view.queryByRole('link', { name: 'Buy shares' }));
    assert.deepEqual(quotes(), []);
    assert.doesNotMatch(text(view), /Open for investment/);
    assert.doesNotMatch(checkoutText(view), /on sale (now|on)|Choose (how many|your) shares|USDT/i);
    assert.ok(document.getElementById('invest'), 'a link to the checkout still arrives here');
    cleanup();
  }
});

test('a live project, also one from an older backend without that field, keeps its amount, payment and Buy', () => {
  for (const listingStatus of ['LIVE', undefined]) {
    const { view } = checkout({ project: { listingStatus, minBlocks: undefined }, portal: false });
    assert.equal(amount(view).value, '1');
    assert.equal(view.getAllByRole('radio').length, 3, 'USDT or BNB, on one network');
    assert.equal(buyButton(view).textContent, 'Buy 1 share · 25 USDT');
    assert.doesNotMatch(text(view), /Coming soon/i);
    cleanup();
  }
});

// ---------- To the review ----------
test('Buy opens one review with the exact order and sends nothing', () => {
  const { view, calls } = checkout({ chains: [BNB, ETH], choice: { shares: '10', network: String(ETH.chainId) } });
  fireEvent.click(buyButton(view));
  fireEvent.click(buyButton(view));
  assert.equal(view.getAllByRole('dialog').length, 1);
  assert.ok(view.getByRole('dialog', { name: 'Buy 10 shares' }));
  assert.match(view.getByRole('dialog').textContent, /Pay withUSDT on Ethereum/);
  assert.match(view.getByRole('dialog').textContent, /Total250 USDT/);
  assert.deepEqual(calls, []);
});

test('closing the review reads the sale, the holdings, the price and the balances again', () => {
  const { view, reloaded } = checkout();
  fireEvent.click(buyButton(view));
  assert.deepEqual(reloaded, []);
  fireEvent.click(view.getByRole('button', { name: 'Close dialog' }));
  absent(view.queryByRole('dialog'));
  assert.deepEqual([...reloaded].sort(), ['multichain/portfolio', 'multichain/wallet', 'projects/p1/multichain-quote?chainId=97&asset=USDT&quantity=4', 'projects/p1/supply']);
});

test('every control has a name, and the Buy button is always explained', () => {
  for (const options of [{}, { kycStatus: 'pending' }, { phase: { available: '0' } }, { phase: { requiresHni: true } }]) {
    const { view } = checkout(options);
    assert.ok(explained(view), JSON.stringify(options));
    assert.ok(view.getByRole('group', { name: 'Number of shares' }).contains(amount(view)));
    assert.ok(view.getByRole('group', { name: 'Quick amounts' }).contains(preset(view, '10')));
    assert.ok(view.getByRole('group', { name: 'Pay with' }));
    assert.ok(view.getByRole('group', { name: 'Network to pay on' }));
    cleanup();
  }
});
