// A project's page in the dashboard, around its checkout: what it is, whether it sells, who holds the shares, the sale
// phases, the revenue, the contracts, and what this investor holds. The one rule behind all of it: a figure the platform
// has not confirmed is a dash that says "Unavailable", never a zero and never an old number.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';
import React from 'react';
import { clientRenderer } from './client-renderer.mjs';
import { revenueSeries } from './revenue-fixtures.mjs';
import { proxyConfig, proxyPlatform } from '../src/lib/platform/proxy.ts';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://investor.example.invalid/invest/products/p1' });
for (const [key, value] of Object.entries({ window: dom.window, self: dom.window, document: dom.window.document, navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement })) Object.defineProperty(globalThis, key, { value, configurable: true });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { act, cleanup, fireEvent, render, waitFor, within } = await import('@testing-library/react');
const { SWRConfig } = createRequire(import.meta.url)('swr');
const originalFetch = globalThis.fetch;
afterEach(() => { cleanup(); globalThis.fetch = originalFetch; window.location.hash = ''; delete window.Element.prototype.scrollIntoView; });

/** Page elements are never handed to `assert` itself: printing one after a failure takes minutes. */
const absent = (node, message = 'expected nothing here') => assert.ok(!node, message);
const same = (a, b, message = 'expected the same element') => assert.ok(a === b, message);
const plain = value => JSON.parse(JSON.stringify(value));
const NOW = Date.parse('2026-12-25T10:00:00Z');
const iso = ms => new Date(ms).toISOString();
const wallet = `0x${'1'.repeat(40)}`, contract = `0x${'ab'.repeat(20)}`;
const approvalOrigin = 'https://app.reidentity.example';
const link = ({ href, children, ...rest }) => { delete rest.prefetch; return React.createElement('a', { href, ...rest }, children); };
const Modal = ({ title, children, onClose, onDismissed }) => React.createElement('section', { role: 'dialog', 'aria-label': title }, React.createElement('button', { type: 'button', 'aria-label': 'Close dialog', onClick: onDismissed ?? onClose }, '×'), children);
const ok = data => ({ data, error: undefined, isLoading: false });
const failed = (message = 'We could not load this right now.', data) => ({ data, error: new Error(message), isLoading: false });
const loading = { data: undefined, error: undefined, isLoading: true };

const BNB = { chainId: 97, network: 'bsc-testnet', name: 'BNB Smart Chain Testnet', kind: 'evm', nativeSymbol: 'BNB', nativeDecimals: 18 };
const TRON = { chainId: 3448148188, network: 'tron-nile', name: 'TRON Nile', kind: 'tron', nativeSymbol: 'TRX', nativeDecimals: 6 };
const NEW = { chainId: 80002, network: 'polygon-amoy', name: 'Polygon Amoy', kind: 'evm', nativeSymbol: 'POL', nativeDecimals: 18 };
const phase = (number, extra = {}) => ({ number, name: 'Seed', status: 'ACTIVE', whitelist: false, blocks: '200', sold: '50', reserved: '0', available: '150', priceUsdtMicros: '25000000', startsAt: null, endsAt: null, tier: 'SEED', requiresHni: false, ...extra });
const later = phase(2, { name: 'Public', status: 'DRAFT', blocks: '500', sold: '0', available: '500', priceUsdtMicros: '30500000', tier: 'PRESALE' });
/** 1,000 shares: 50 sold, 150 on sale, 500 for later and 300 reserved. */
const supply = (extra = {}) => ({ projectId: 'p1', maxFractions: '1000', reservedBlocks: '300', saleable: '700', sold: '50', pendingReservations: '0', available: '650', issuedOnChains: '50',
  chains: [BNB, TRON].map(c => ({ chainId: c.chainId, network: c.network, name: c.name, status: 'DEPLOYED', contract, explorerUrl: `https://explorer.example/${c.network}/${contract}`, issued: '25', chainCap: null, saleOpen: true })),
  phases: [phase(1), later], ...extra });
const project = (extra = {}) => ({ id: 'p1', title: 'Portal Project', description: 'A synthetic project.', deploymentMode: 'MULTICHAIN', maxFractions: '1000', minBlocks: 4, listingStatus: 'LIVE', media: [], indicativeYieldBps: 1000, indicativeYieldMaxBps: 3000, ...extra });
const payment = (n, micros, extra = {}) => ({ chainId: 97, name: 'BNB Smart Chain Testnet', txHash: `0x${String(n).padStart(64, '0')}`, explorerUrl: `https://explorer.example/tx/${n}`, block: String(100 + n), usdtMicros: String(micros), at: iso(NOW - n * 3600000), ...extra });
/** Verified revenue: every total has to agree with the others. */
function revenue({ funded = 3000000n, claimed = 1000000n, last30 = 2000000n, ...extra } = {}) {
  const first = NOW - 29 * 86400000;
  return { projectId: 'p1', fresh: true, complete: true, readAt: iso(NOW), chains: [], payments: funded ? [payment(1, funded)] : [], paymentsTruncated: false,
    totals: { fundedUsdtMicros: String(funded), claimedUsdtMicros: String(claimed), unclaimedUsdtMicros: String(funded - claimed), last30DaysUsdtMicros: String(last30), todayUsdtMicros: '0', monthUsdtMicros: String(last30) },
    days: Array.from({ length: 30 }, (_, i) => ({ date: iso(first + i * 86400000).slice(0, 10), usdtMicros: i === 29 ? String(last30) : '0' })), ...extra };
}
const holding = (chains, extra = {}) => ({ wallet, tronWallet: null, items: [{ projectId: 'p1', title: 'Portal Project', totalShares: chains.reduce((sum, c) => sum + BigInt(c.shares), 0n).toString(), chains: chains.map(c => ({ contract, claimableAtomic: '0', claimedAtomic: '0', usdtDecimals: 6, ...c })), ...extra }] });

/** A clock that stands still at NOW unless a test moves it. */
function fixedClock(at = NOW) {
  let now = at, next = 1; const intervals = new Map();
  class Clock extends Date { constructor(...args) { super(...(args.length ? args : [now])); } static now() { return now; } }
  return { Date: Clock, intervals, pass: async ms => { now += ms; await act(async () => { for (const fn of [...intervals.values()]) await fn(); }); },
    window: { location: { get hash() { return window.location.hash; } }, navigator: window.navigator, setInterval: fn => { intervals.set(next, fn); return next++; }, clearInterval: id => intervals.delete(id), setTimeout: () => 0, clearTimeout() {} } };
}

/** The page for one or more projects. `answers` are the resources by path; anything left out has not been answered. */
function build({ answers = {}, live = true, clock = fixedClock(), globals = {}, api, mocks = {} } = {}) {
  const resources = { 'projects/p1': ok(project()), 'projects/p1/supply': ok(supply()), chains: ok({ chains: [BNB, TRON], comingSoon: [] }), 'multichain/portfolio': ok({ wallet, tronWallet: null, items: [] }), 'projects/p1/multichain/revenue': ok(revenue()), 'multichain/wallet': ok(undefined), ...answers };
  const requested = [], reloaded = [], offers = [];
  const { InvestorProduct } = clientRenderer({
    './PlatformProvider': {
      usePlatform: () => ({ user: { id: 'u1', name: 'Synthetic QA', wallet, kycStatus: 'approved' }, live, portal: true, approvalOrigin, session: null }),
      useResource: (path, every) => { if (path) requested.push([path, every]); return { ...(live && path ? resources[path] ?? loading : ok(undefined)), mutate: async () => { reloaded.push(path); } }; },
    },
    '../ActionFeedback': { useActionFeedback: () => ({ notify() {}, registerDialog: () => () => {} }) },
    './platform/ReidMobile': { ReidApprovalQr: () => null },
    './Modal': { Modal }, 'next/link': link, './Shell': { useDockOffer: offer => { offers.push(offer); } },
    '@/lib/platform/client': { PlatformError: Error, api: api ?? (async () => ({ id: 't1', status: 'AWAITING_APPROVAL', approvalUrl: `${approvalOrigin}/approve/t1`, explorerUrl: null })) }, ...mocks,
  }, {}, clock, globals).load('src/components/invest/Product.tsx');
  return { InvestorProduct, resources, requested, reloaded, offers, clock };
}
function open(options = {}) {
  const built = build(options), page = () => React.createElement(built.InvestorProduct, { id: 'p1' });
  const view = render(page());
  return { ...built, view, again: () => view.rerender(page()) };
}

const text = view => view.container.textContent;
const tag = view => view.container.querySelector('.iv-product__state')?.textContent ?? null;
/** The section under a heading. */
const section = (view, name) => view.getByRole('heading', { name }).closest('section');
const facts = node => Object.fromEntries([...node.querySelectorAll('dl.facts > div')].map(row => [row.querySelector('dt').textContent, row.querySelector('dd').textContent]));
const project_facts = view => facts(view.container.querySelector('.iv-product__intro'));
const holders = view => [...section(view, /^Who holds the/).querySelectorAll('li')].map(li => [li.querySelector('span').childNodes[0].textContent, li.querySelector('small').textContent, li.querySelector('b').textContent]);
const phases = view => [...section(view, 'Sale phases').querySelectorAll('li')].map(li => [li.querySelector('b').textContent, li.querySelector('.phases__name span').textContent, li.querySelector('.phases__price').textContent, li.querySelector('.fine').textContent]);
/** Every dash on the page says out loud that it stands for something unknown. */
const silentDashes = view => [...view.container.querySelectorAll('.iv-product__intro *, .iv-product__detail *')].filter(node => node.childNodes.length === 1 && node.firstChild.nodeValue === '—' && node.getAttribute('aria-label') !== 'Unavailable').map(node => node.outerHTML);

// ---------- The page itself ----------
test('one title, headings in order, a way back, and the network it runs on', () => {
  const { view } = open({ answers: { 'multichain/portfolio': ok(holding([{ chainId: 97, network: 'bsc-testnet', shares: '4' }])) } });
  const levels = view.getAllByRole('heading').map(node => Number(node.tagName[1]));
  assert.deepEqual(levels.filter(level => level === 1), [1]);
  assert.equal(levels[0], 1);
  for (let i = 1; i < levels.length; i++) assert.ok(levels[i] <= levels[i - 1] + 1, `heading ${i} skips a level: ${levels}`);
  assert.equal(view.getByRole('heading', { level: 1 }).textContent, 'Portal Project');
  assert.deepEqual(view.getAllByRole('heading', { level: 2 }).map(node => node.textContent), ['Choose your shares', 'About Portal Project']);
  assert.equal(view.getByRole('link', { name: 'All projects' }).getAttribute('href'), '/invest/explore');
  assert.ok(view.getByText('Test network · BNB · Ethereum · TRON'));
  assert.ok(view.getByText('A synthetic project.'));
});

test('an INFRA project says it is coming soon and leads to the live ones, without prices or a checkout', () => {
  const { view, offers } = open({ answers: { 'projects/p1': ok(project({ deploymentMode: 'INFRA', title: 'Older project' })) } });
  assert.equal(view.getByRole('heading', { level: 1 }).textContent, 'Older project');
  assert.ok(view.getByText('This project runs on INFRA, which is coming soon. Projects on BNB Smart Chain, Ethereum and TRON are open now.'));
  assert.equal(view.getByRole('link', { name: 'Explore live projects' }).getAttribute('href'), '/invest/explore');
  absent(document.getElementById('invest'));
  absent(view.queryByRole('button'));
  assert.doesNotMatch(text(view), /USDT|Buy/);
  assert.deepEqual(offers, []);
});

test('the page waits for the project, the sale and the networks before it says anything about them', () => {
  for (const path of ['projects/p1', 'projects/p1/supply', 'chains']) {
    const { view, offers } = open({ answers: { [path]: loading } });
    assert.equal(view.getByRole('status').textContent, 'Loading this project…', path);
    assert.equal(view.getByRole('heading', { level: 1 }).textContent, path === 'projects/p1' ? 'Project details' : 'Portal Project');
    assert.equal(tag(view), null, path);
    absent(document.getElementById('invest'), path);
    assert.doesNotMatch(text(view), /25 USDT|—/, path);
    assert.equal(offers.every(offer => offer === null), true, path);
    cleanup();
  }
});

test('a project that could not be loaded says so once, with Retry for everything the page needs', () => {
  const { view, reloaded } = open({ answers: { 'projects/p1': failed('This project is not published or is no longer available.') } });
  assert.equal(view.getAllByRole('alert').length, 1);
  assert.match(view.getByRole('alert').textContent, /This project is not published or is no longer available\./);
  absent(view.queryByRole('status'));
  absent(document.getElementById('invest'));
  fireEvent.click(view.getByRole('button', { name: 'Retry' }));
  assert.deepEqual([...reloaded].sort(), ['chains', 'projects/p1', 'projects/p1/supply']);
});

test('a project whose record has no share total is not shown, whatever its supply says', () => {
  for (const maxFractions of ['0', 'broken', '-5', '1.5', undefined]) {
    const { view, requested, reloaded } = open({ answers: { 'projects/p1': ok(project({ maxFractions })), 'projects/p1/supply': ok(supply({ maxFractions, reservedBlocks: '0', sold: '0', available: '0', phases: [] })) } });
    assert.equal(view.getAllByRole('alert').length, 1, String(maxFractions));
    assert.equal(view.getByRole('heading', { level: 1 }).textContent, 'Project details');
    assert.doesNotMatch(text(view), /NaN|Infinity|%| shares/, String(maxFractions));
    absent(document.getElementById('invest'));
    absent(view.queryByRole('img'));
    assert.ok(!requested.some(([path]) => path.includes('multichain-quote')));
    fireEvent.click(view.getByRole('button', { name: 'Retry' }));
    assert.ok(reloaded.includes('projects/p1'));
    cleanup();
  }
});

test('without a live connection the page says once that this is unavailable', () => {
  const { view } = open({ live: false });
  assert.equal(view.getAllByText('This information is unavailable right now.').length, 1);
  assert.equal(view.getByRole('heading', { level: 1 }).textContent, 'Project details');
  absent(view.queryByRole('button'));
});

test('the tag says whether the project sells: open, closed, unknown or coming soon', () => {
  const cases = [
    [supply(), {}, 'Open for investment', true],
    [supply({ phases: [phase(1, { status: 'PAUSED' }), later] }), {}, 'Purchases closed', false],
    [supply({ phases: [phase(1, { available: '0', sold: '200' }), later] }), {}, 'Purchases closed', false],
    [supply({ chains: supply().chains.map(c => ({ ...c, saleOpen: false })) }), {}, 'Purchases closed', false],
    [supply(), { listingStatus: 'COMING_SOON' }, 'Coming soon', false],
    [null, {}, 'Availability unverified', false],
    [null, { listingStatus: 'COMING_SOON' }, 'Coming soon', false],
  ];
  for (const [sale, extra, words, sells] of cases) {
    const { view } = open({ answers: { 'projects/p1': ok(project(extra)), 'projects/p1/supply': sale ? ok(sale) : failed() } });
    assert.equal(tag(view), words);
    assert.equal(Boolean(view.queryByRole('link', { name: 'Buy shares' })), sells, words);
    if (sells) assert.equal(view.getByRole('link', { name: 'Buy shares' }).getAttribute('href'), '#invest');
    assert.ok(document.getElementById('invest'), words);
    cleanup();
  }
});

// ---------- What it is ----------
test('the facts give the price, what one share is, the open phase, the minimum and the transfer rule', () => {
  assert.deepEqual(project_facts(open().view), { 'Price per share': '25 USDT', 'One share is': '0.1% of Portal Project', 'Open phase': 'Seed, open to everyone', 'Minimum order': '4 shares', 'Transfer lock': 'None' });
  cleanup();
  for (const extra of [{ whitelist: true }, { requiresHni: true }]) {
    assert.equal(project_facts(open({ answers: { 'projects/p1/supply': ok(supply({ phases: [phase(1, extra), later] })) } }).view)['Open phase'], 'Seed, approval needed');
    cleanup();
  }
  assert.equal(project_facts(open({ answers: { 'projects/p1': ok(project({ minBlocks: 1 })) } }).view)['Minimum order'], undefined);
  cleanup();
  const closed = project_facts(open({ answers: { 'projects/p1/supply': ok(supply({ phases: [phase(1, { status: 'CLOSED' }), later] })) } }).view);
  assert.deepEqual([closed.Sale, closed['Price per share'], closed['Open phase']], ['Sales closed', '—', undefined]);
  cleanup();
  assert.equal(project_facts(open({ answers: { 'projects/p1': ok(project({ listingStatus: 'COMING_SOON' })) } }).view).Sale, 'Coming soon');
});

test('a price below one cent keeps its value', () => {
  const { view } = open({ answers: { 'projects/p1/supply': ok(supply({ phases: [phase(1, { priceUsdtMicros: '2500' }), later] })) } });
  assert.equal(project_facts(view)['Price per share'], '0.0025 USDT');
  assert.equal(phases(view)[0][2], '0.0025 USDT per share');
});

// ---------- Who holds the shares ----------
test('every share is counted once: on sale, for later, issued and reserved add up to the whole project', () => {
  const { view } = open();
  assert.ok(view.getByRole('heading', { name: 'Who holds the 1,000 shares' }));
  assert.deepEqual(holders(view), [['On sale now', '150 shares', '15%'], ['Not on sale right now', '500 shares', '50%'], ['Already issued', '50 shares', '5%'], ['Reserved, not for sale', '300 shares', '30%']]);
  assert.ok(within(section(view, /^Who holds the/)).getByRole('img', { name: 'On sale now: 15%, Not on sale right now: 50%, Already issued: 5%, Reserved, not for sale: 30%' }));
});

test('closing or pausing a sale moves its shares to "Not on sale right now"', () => {
  for (const sale of [supply({ phases: [phase(1, { status: 'PAUSED' }), later] }), supply({ chains: supply().chains.map(c => ({ ...c, saleOpen: false })) })]) {
    const { view } = open({ answers: { 'projects/p1/supply': ok(sale) } });
    assert.deepEqual(holders(view).map(([, count]) => count), ['0 shares', '650 shares', '50 shares', '300 shares']);
    cleanup();
  }
  // A Coming soon project sells nothing yet, whatever its supply says.
  const { view } = open({ answers: { 'projects/p1': ok(project({ listingStatus: 'COMING_SOON' })) } });
  assert.deepEqual(holders(view).map(([, count]) => count), ['0 shares', '650 shares', '50 shares', '300 shares']);
});

test('a project with one open sale has no invented "for later" part, and a few shares are never 0%', () => {
  const { view } = open({ answers: { 'projects/p1': ok(project({ maxFractions: '100000' })), 'projects/p1/supply': ok(supply({ maxFractions: '100000', reservedBlocks: '0', sold: '1', available: '99999', phases: [phase(1, { blocks: '100000', sold: '1', available: '99999' })] })) } });
  assert.deepEqual(holders(view), [['On sale now', '99,999 shares', '100%'], ['Already issued', '1 share, less than one block', '<0.01%'], ['Reserved, not for sale', '0 shares', '0%']]);
});

test('shares held for a purchase that is not finished are neither on sale nor issued', () => {
  const { view } = open({ answers: { 'projects/p1/supply': ok(supply({ available: '640', pendingReservations: '10', phases: [phase(1, { reserved: '10', available: '140' }), later] })) } });
  assert.deepEqual(holders(view).map(([name, count]) => [name, count]), [['On sale now', '140 shares'], ['Not on sale right now', '510 shares'], ['Already issued', '50 shares'], ['Reserved, not for sale', '300 shares']]);
});

test('the drawing is always 100 blocks, split the way the counts are', () => {
  const Blocks = ({ label, tone }) => React.createElement('div', { role: 'img', 'aria-label': label, 'data-tones': Array.from({ length: 100 }, (_, i) => tone?.(i)).join(' ') });
  const drawn = (total, reserved, sold, onSale, extra = {}) => {
    const { view } = open({ mocks: { '@/components/blocks/Blocks': { Blocks } }, answers: { 'projects/p1': ok(project({ maxFractions: String(total), minBlocks: 1 })), 'projects/p1/supply': ok(supply({ maxFractions: String(total), reservedBlocks: String(reserved), sold: String(sold), available: String(total - reserved - sold), phases: [phase(1, { blocks: String(onSale + sold), sold: String(sold), available: String(onSale), ...extra })] })) } });
    const tones = within(section(view, /^Who holds the/)).getByRole('img').getAttribute('data-tones').split(' ');
    cleanup();
    return tones;
  };
  const parts = ['blue', 'pale', 'ink', 'white'];
  const count = tones => parts.map(tone => tones.filter(item => item === tone).length);
  assert.deepEqual(count(drawn(1000n, 300n, 50n, 150n)), [15, 50, 5, 30]);
  assert.deepEqual(drawn(1000n, 300n, 50n, 150n), parts.flatMap((tone, i) => Array(count(drawn(1000n, 300n, 50n, 150n))[i]).fill(tone)), 'each part is one piece of the solid');
  assert.deepEqual(count(drawn(1000n, 300n, 50n, 150n, { status: 'PAUSED' })), [0, 65, 5, 30], 'nothing is blue while nothing is on sale');
  // Rounded one by one, 5 + 95 blocks would leave none for the ten shares on sale.
  assert.deepEqual(count(drawn(1000n, 0n, 45n, 10n))[0], 1, 'one percent on sale is one blue block');
  for (const [total, reserved, sold, onSale] of [[1n, 0n, 0n, 1n], [1000n, 0n, 45n, 10n], [7n, 1n, 1n, 4n], [20001n, 4000n, 2857n, 13143n], [1000000000000000n, 200000000000000n, 142857142857142n, 657142857142857n], [10000n, 0n, 22n, 9978n]]) {
    const counts = count(drawn(total, reserved, sold, onSale));
    assert.equal(counts.reduce((sum, n) => sum + n, 0), 100, 'every block belongs to one part');
    for (const [i, shares] of [onSale, total - reserved - sold - onSale, sold, reserved].entries()) assert.ok(Math.abs(counts[i] - Number(shares) / Number(total) * 100) <= 1, `${total}: ${counts}`);
  }
});

test('large and uneven supplies keep exact counts', () => {
  for (const total of [7n, 20001n, 1000000000000000n]) {
    const reserved = total / 5n, sold = total / 7n, available = total - reserved - sold, onSale = available - 1n;
    const { view } = open({ answers: { 'projects/p1': ok(project({ maxFractions: String(total), minBlocks: 1 })), 'projects/p1/supply': ok(supply({ maxFractions: String(total), reservedBlocks: String(reserved), sold: String(sold), available: String(available), phases: [phase(1, { blocks: String(onSale + sold), sold: String(sold), available: String(onSale) })] })) } });
    const counts = holders(view).map(([, count]) => BigInt(count.replace(/[^0-9]/g, '')));
    assert.deepEqual(counts, [onSale, 1n, sold, reserved], String(total));
    assert.equal(counts.reduce((sum, n) => sum + n, 0n), total);
    cleanup();
  }
});

test('choosing a part lights it up in the drawing, one at a time', () => {
  const { view } = open();
  const parts = within(section(view, /^Who holds the/)).getAllByRole('button');
  const pressed = () => parts.map(button => button.getAttribute('aria-pressed'));
  assert.deepEqual(pressed(), ['false', 'false', 'false', 'false']);
  fireEvent.click(parts[2]);
  assert.deepEqual(pressed(), ['false', 'false', 'true', 'false']);
  fireEvent.click(parts[0]);
  assert.deepEqual(pressed(), ['true', 'false', 'false', 'false']);
  fireEvent.click(parts[0]);
  assert.deepEqual(pressed(), ['false', 'false', 'false', 'false']);
});

test('a share count that was not read, or does not belong to this project, is never drawn', () => {
  const answers = [failed('Supply unavailable'), failed('Supply unavailable', supply()), ok(supply({ projectId: 'p2' })), ok(supply({ maxFractions: '1001' })), ok(supply({ sold: '-1' })), ok(supply({ available: '1.5' })), ok(supply({ reservedBlocks: undefined })), ok(supply({ phases: [phase(1, { available: 'many' })] }))];
  for (const [i, sale] of answers.entries()) {
    const { view } = open({ answers: { 'projects/p1/supply': sale } });
    assert.equal(tag(view), 'Availability unverified', String(i));
    assert.equal(within(section(view, /^Who holds the/)).getByRole('status').textContent, 'The share count could not be read right now. It will appear here as soon as the platform answers.', String(i));
    absent(section(view, /^Who holds the/).querySelector('ul, [role="img"]'), String(i));
    absent(view.queryByRole('heading', { name: 'Sale phases' }), String(i));
    assert.equal(project_facts(view)['Price per share'], '—', String(i));
    assert.equal(facts(section(view, 'Revenue so far'))['Funded, all time'], '—', 'revenue is only shown next to a verified supply');
    assert.deepEqual(silentDashes(view), [], String(i));
    cleanup();
  }
});

test('share counts that contradict each other are shown as unknown, and nothing is sold from them', () => {
  // 1,000 shares: 300 reserved, 50 sold and 650 left. Each answer below breaks that in one place.
  const wrong = {
    'more are left than there can be': { available: '651' },
    'more are sold than are gone': { sold: '51' },
    'more are reserved than there are': { reservedBlocks: '1001' },
    'a phase has more left than it is large': { phases: [phase(1, { available: '201' }), later] },
    'a phase is larger than the project': { phases: [phase(1), { ...later, blocks: '1001' }] },
    'the open phase sells more than is left': { sold: '600', available: '100', phases: [phase(1)] },
    'more shares than a page can count': { maxFractions: '9007199254740993', reservedBlocks: '0', sold: '0', available: '9007199254740993', phases: [phase(1, { sold: '0', available: '200' })] },
  };
  for (const [why, extra] of Object.entries(wrong)) {
    const { view, requested } = open({ answers: { 'projects/p1/supply': ok(supply(extra)), ...(extra.maxFractions ? { 'projects/p1': ok(project({ maxFractions: extra.maxFractions })) } : {}) } });
    assert.equal(tag(view), 'Availability unverified', why);
    assert.equal(within(section(view, /^Who holds the/)).getByRole('status').textContent, 'The share count could not be read right now. It will appear here as soon as the platform answers.', why);
    absent(section(view, /^Who holds the/).querySelector('ul, [role="img"]'), why);
    assert.equal(project_facts(view).Sale, '—', why);
    const checkout = document.getElementById('invest'), button = checkout.querySelector('.iv-pay__go button.btn');
    assert.equal(button.disabled, true, why);
    assert.equal(document.getElementById(button.getAttribute('aria-describedby')).textContent, 'The sale could not be checked right now, so nothing can be bought.', why);
    assert.deepEqual(facts(checkout), { 'Price per share': '—', 'Minimum order': '4 shares', 'Network fee': 'Paid in addition, from your fee coin balance' }, why);
    assert.ok(!requested.some(([path]) => path.includes('multichain-quote')), `${why}: no price is asked for`);
    absent(view.queryByRole('link', { name: 'Buy shares' }), why);
    assert.deepEqual(silentDashes(view), [], why);
    cleanup();
  }
});

test('phases that do not account for every share that is gone leave the split unknown, and the sale goes on', () => {
  // 50 shares are sold, but the phases only know of 40.
  const { view, requested } = open({ answers: { 'projects/p1/supply': ok(supply({ phases: [phase(1, { sold: '40', available: '160' }), later] })) } });
  assert.equal(tag(view), 'Open for investment');
  absent(section(view, /^Who holds the/).querySelector('ul, [role="img"]'));
  assert.deepEqual(phases(view).map(([name, state, price, left]) => [name, state, price, left]), [
    ['Seed', 'Open now', '25 USDT per share', '— left. For all investors.'],
    ['Public', 'Not open yet', '30.50 USDT per share', '— left. For all investors.'],
  ]);
  assert.deepEqual(silentDashes(view), []);
  assert.ok(requested.some(([path]) => path === 'projects/p1/multichain-quote?chainId=97&asset=USDT&quantity=4'), 'the checkout asks for a price');
});

// ---------- Sale phases ----------
test('every phase shows its price, what is left, who may buy, and its state in plain words', () => {
  const list = [phase(1, { name: 'Private', status: 'CLOSED', requiresHni: true, blocks: '100', sold: '40', available: '60' }), phase(2, { name: 'Early', whitelist: true }), phase(3, { name: 'Paused one', status: 'PAUSED' }), phase(4, { name: 'Gone', status: 'CLOSED', blocks: '1', sold: '1', available: '0' }), phase(5, { ...later, number: 5 })];
  // 141 shares are sold, so the counts of the phases and of the whole project agree.
  const { view } = open({ answers: { 'projects/p1': ok(project({ maxFractions: '2000' })), 'projects/p1/supply': ok(supply({ maxFractions: '2000', reservedBlocks: '900', saleable: '1100', sold: '141', available: '959', phases: list })) } });
  assert.deepEqual(phases(view), [
    ['Private', 'Closed', '25 USDT per share', '60 of 100 shares left. For approved HNI investors.'],
    ['Early', 'Open now', '25 USDT per share', '150 of 200 shares left. For approved early-access investors.'],
    ['Paused one', 'Paused', '25 USDT per share', '150 of 200 shares left. For all investors.'],
    ['Gone', 'Sold out', '25 USDT per share', '0 of 1 share left. For all investors.'],
    ['Public', 'Not open yet', '30.50 USDT per share', '500 of 500 shares left. For all investors.'],
  ]);
  assert.deepEqual([...section(view, 'Sale phases').querySelectorAll('li')].map(li => li.className), ['', 'is-open', '', '', '']);
  absent(section(view, 'Sale phases').querySelector('a, button'), 'buying starts at the checkout only');
  assert.doesNotMatch(section(view, 'Sale phases').textContent, /whitelist|blocks/i);
});

test('a Coming soon project locks every phase, whatever its supply says', () => {
  const { view } = open({ answers: { 'projects/p1': ok(project({ listingStatus: 'COMING_SOON' })) } });
  assert.deepEqual(phases(view).map(([, state]) => state), ['Coming soon', 'Coming soon']);
  absent(section(view, 'Sale phases').querySelector('.is-open, a'));
});

test('phases open, close and sell out while the page stays open', async () => {
  const opening = phase(1, { startsAt: iso(NOW + 60000), endsAt: iso(NOW + 120000) });
  const { view, clock } = open({ answers: { 'projects/p1/supply': ok(supply({ phases: [opening, later] })) } });
  const state = () => [tag(view), phases(view)[0][1]];
  assert.deepEqual(state(), ['Purchases closed', 'Not open yet']);
  await clock.pass(60000);
  assert.deepEqual(state(), ['Open for investment', 'Open now']);
  await clock.pass(60000);
  assert.deepEqual(state(), ['Purchases closed', 'Closed']);
});

// ---------- Revenue ----------
test('the page reads the network revenue every minute, and the BFF lets that read through', async () => {
  const { requested } = open();
  assert.ok(requested.some(([path, every]) => path === 'projects/p1/multichain/revenue' && every === 60000));
  assert.deepEqual(Object.fromEntries(requested.filter(([path]) => ['projects/p1/supply', 'chains', 'multichain/portfolio'].includes(path))), { 'projects/p1/supply': 15000, chains: 0, 'multichain/portfolio': 15000 });
  const config = proxyConfig({ PLATFORM_API_BASE: 'http://127.0.0.1:3005/v1', PLATFORM_APP_ORIGIN: 'https://localhost:3002' });
  const seen = [];
  const request = new Request(`${config.origin}/api/platform/projects/p1/multichain/revenue`, { method: 'GET' });
  const response = await proxyPlatform(request, ['projects', 'p1', 'multichain', 'revenue'], config, async url => { seen.push(String(url)); return Response.json({ ok: true }); });
  assert.equal(response.status, 200);
  assert.deepEqual(seen, ['http://127.0.0.1:3005/v1/projects/p1/multichain/revenue']);
});

test('verified revenue shows what was funded and claimed, with the latest deposits and their explorer', () => {
  const list = Array.from({ length: 7 }, (_, i) => payment(i + 1, 1000000n));
  const { view } = open({ answers: { 'projects/p1/multichain/revenue': ok(revenue({ funded: 7000000n, payments: list })) } });
  const box = section(view, 'Revenue so far');
  assert.deepEqual(facts(box), { 'Funded, all time': '$7.00', 'Funded, last 30 days': '$2.00', 'Claimed by holders': '$1.00', 'Indicative yield': '10–30% a year' });
  const deposits = within(box).getByRole('list', { name: 'Latest confirmed deposits' }).querySelectorAll('li');
  assert.equal(deposits.length, 5);
  assert.equal(deposits[0].querySelector('span').textContent, '1 USDTBNB Smart Chain Testnet, 25 Dec, 09:00 UTC');
  const explorer = within(deposits[0]).getByRole('link', { name: 'View the 1 USDT deposit on its explorer' });
  assert.deepEqual([explorer.getAttribute('href'), explorer.getAttribute('target'), explorer.getAttribute('rel')], ['https://explorer.example/tx/1', '_blank', 'noopener noreferrer']);
  assert.ok(within(box).getByText('The indicative yield is entered by the project operator and is not a guaranteed return. Earnings depend on revenue that is actually funded.'));
  absent(box.querySelector('.detail__say'), 'the figures speak for themselves');
});

test('a verified zero is a zero, and no yield is made up', () => {
  const { view } = open({ answers: { 'projects/p1': ok(project({ indicativeYieldBps: null, indicativeYieldMaxBps: null })), 'projects/p1/multichain/revenue': ok(revenue({ funded: 0n, claimed: 0n, last30: 0n })) } });
  assert.deepEqual(facts(section(view, 'Revenue so far')), { 'Funded, all time': '$0.00', 'Funded, last 30 days': '$0.00', 'Claimed by holders': '$0.00', 'Indicative yield': 'Not set' });
  absent(within(section(view, 'Revenue so far')).queryByRole('list'));
  assert.equal(section(view, 'Revenue so far').querySelector('.detail__say').textContent, 'No revenue paid yet.');
});

test('revenue that is stale, incomplete, contradictory or about something else is a dash, never a number', () => {
  const totals = extra => ({ ...revenue().totals, ...extra });
  const wrong = { stale: revenue({ fresh: false }), incomplete: revenue({ complete: false }), 'another project': revenue({ projectId: 'p2' }), 'claims above funding': revenue({ funded: 1000000n, claimed: 1000000n, totals: totals({ claimedUsdtMicros: '9000000' }) }),
    'totals that do not add up': revenue({ totals: totals({ unclaimedUsdtMicros: '5' }) }), 'a broken amount': revenue({ totals: totals({ fundedUsdtMicros: 'lots' }) }), 'a missing day': revenue({ days: revenue().days.slice(1) }), 'nothing yet': undefined };
  for (const [name, data] of Object.entries(wrong)) {
    const { view } = open({ answers: { 'projects/p1/multichain/revenue': ok(data) } });
    const box = section(view, 'Revenue so far');
    assert.deepEqual(facts(box), { 'Funded, all time': '—', 'Funded, last 30 days': '—', 'Claimed by holders': '—', 'Indicative yield': '10–30% a year' }, name);
    absent(within(box).queryByRole('list'), name);
    assert.equal(box.querySelector('.detail__say').textContent, 'We couldn’t load revenue right now.', name);
    assert.deepEqual(silentDashes(view), [], name);
    cleanup();
  }
});

// A project on INFRA reports its revenue with one row per asset. Its figures come from the same two functions as this page.
test('a revenue record that names one asset twice counts as unknown, and none of its rows is used', () => {
  const { load } = clientRenderer();
  const { verifiedLandingProject } = load('src/lib/platform/landing-data.ts'), { siteProduct } = load('src/lib/platform/site-product.ts');
  const record = project({ deploymentMode: 'INFRA', status: 'PUBLISHED', maxFractions: '10000', contractAddress: contract, publicationBlock: '100', publicationTxHash: `0x${'4'.repeat(64)}`, totalValueUsdtAtomic: '10000000', unitPriceUsdtAtomic: '1000', unitPriceReaedAtomic: '3600000000000000' });
  const series = revenueSeries(), row = (asset, decimals, funded) => ({ asset, decimals, fundedAtomic: funded, claimedTotalAtomic: '0', reserveAtomic: funded });
  const reaed = row('REAED', 18, '0'), usdt = row('USDT', 6, '105000000');
  const read = assets => {
    const answer = verifiedLandingProject(record, null, { series, assets, history: { status: 'available', items: [] } }, Date.parse(series.asOf));
    return siteProduct(answer, [answer]).revenue;
  };
  assert.deepEqual(plain([read([reaed, usdt]).funded, read([reaed, usdt]).claimed, read([reaed, usdt]).unclaimed]), [105, 0, 105]);
  // 3.6 reAED count as 1 USDT, the fixed rate of the platform.
  assert.deepEqual(['3600000000000000000', '900000000000000000', '36000000000000000000000'].map(amount => read([row('REAED', 18, amount), usdt]).funded), [106, 105.25, 10105]);
  for (const [why, assets] of Object.entries({
    'the same row once more': [reaed, usdt, usdt], 'a second row with another amount': [reaed, usdt, row('USDT', 6, '205000000')], 'the other asset once more': [reaed, reaed, usdt],
    'one asset twice and the other missing': [usdt, usdt], 'an asset nobody knows next to the two': [reaed, usdt, row('OTHER', 6, '1')],
  })) assert.equal(read(assets), null, why);
});

test('an answer that has grown too old turns into a dash on a page that stays open', async () => {
  const { view, clock, resources, again } = open();
  assert.equal(facts(section(view, 'Revenue so far'))['Funded, all time'], '$3.00');
  await clock.pass(4 * 60000);
  assert.equal(facts(section(view, 'Revenue so far'))['Funded, all time'], '$3.00');
  await clock.pass(2 * 60000);
  assert.equal(facts(section(view, 'Revenue so far'))['Funded, all time'], '—');
  // The server's clock may be a little ahead of this one, and that is no reason to doubt the answer.
  resources['projects/p1/multichain/revenue'] = ok(revenue({ readAt: iso(NOW + 7 * 60000) }));
  again();
  assert.equal(facts(section(view, 'Revenue so far'))['Funded, all time'], '$3.00');
});

test('deposits are listed only when the whole list is known and adds up', () => {
  for (const extra of [{ paymentsTruncated: true }, { payments: [payment(1, 1000000n)] }]) {
    const { view } = open({ answers: { 'projects/p1/multichain/revenue': ok(revenue(extra)) } });
    assert.equal(facts(section(view, 'Revenue so far'))['Funded, all time'], '$3.00');
    absent(within(section(view, 'Revenue so far')).queryByRole('list'));
    cleanup();
  }
});

test('revenue that is loading or failed says so, and failed revenue can be asked for again', () => {
  const waiting = open({ answers: { 'projects/p1/multichain/revenue': loading } });
  assert.equal(waiting.view.getByRole('status').textContent, 'Loading revenue…');
  assert.equal(facts(section(waiting.view, 'Revenue so far'))['Funded, all time'], '—');
  absent(waiting.view.container.querySelector('.detail__say'), 'it is only on its way');
  cleanup();
  const { view, reloaded } = open({ answers: { 'projects/p1/multichain/revenue': failed('Revenue is unavailable right now.', revenue()) } });
  assert.deepEqual(Object.values(facts(section(view, 'Revenue so far'))).slice(0, 3), ['—', '—', '—'], 'not the last answer');
  assert.match(view.getByRole('alert').textContent, /Revenue is unavailable right now\./);
  absent(view.container.querySelector('.detail__say'), 'one sentence about it is enough');
  fireEvent.click(view.getByRole('button', { name: 'Retry' }));
  assert.deepEqual(reloaded, ['projects/p1/multichain/revenue']);
});

// ---------- Contracts and documents ----------
test('each network shows its contract, to copy or to check on its explorer', async () => {
  const copied = [];
  Object.defineProperty(window.navigator, 'clipboard', { value: { writeText: async value => { copied.push(value); } }, configurable: true });
  const own = `T${'c'.repeat(33)}`; // every network has an address of its own
  const chains = supply().chains.map(c => (c.network === 'tron-nile' ? { ...c, contract: own, explorerUrl: `https://explorer.example/tron-nile/${own}` } : c)).concat({ chainId: 11155111, network: 'sepolia', name: 'Ethereum Sepolia', status: 'PENDING', contract: null, explorerUrl: null, issued: null, chainCap: null, saleOpen: null });
  const { view } = open({ answers: { 'projects/p1/supply': ok(supply({ chains })) } });
  const box = section(view, 'Contracts');
  assert.ok(within(box).getByText('One project and one share supply, on every network below. Check each contract on its explorer.'));
  assert.deepEqual([...box.querySelectorAll('li > span')].map(node => node.textContent), ['BNB Smart Chain Testnet0xababab…ababab', 'TRON NileTccccccc…cccccc'], 'a network without a contract is left out');
  assert.equal(box.querySelector('code').title, contract, 'the whole address is there to read');
  const explorer = within(box).getByRole('link', { name: 'View the TRON Nile contract on its explorer' });
  assert.deepEqual([explorer.getAttribute('href'), explorer.getAttribute('target'), explorer.getAttribute('rel')], [`https://explorer.example/tron-nile/${own}`, '_blank', 'noopener noreferrer']);
  const copy = within(box).getByRole('button', { name: 'Copy the TRON Nile address' });
  await act(async () => { fireEvent.click(copy); });
  assert.deepEqual(copied, [own]);
  assert.equal(copy.textContent, 'Copied');
});

test('contracts that are not published yet, or could not be read, say which', () => {
  const pending = supply({ chains: supply().chains.map(c => ({ ...c, status: 'PENDING', contract: null, explorerUrl: null, saleOpen: null })) });
  const soon = open({ answers: { 'projects/p1': ok(project({ listingStatus: 'COMING_SOON' })), 'projects/p1/supply': ok(pending) } });
  assert.ok(within(section(soon.view, 'Contracts')).getByText('The contracts are published when the project launches.'));
  cleanup();
  const { view } = open({ answers: { 'projects/p1/supply': failed() } });
  assert.ok(within(section(view, 'Contracts')).getByText('The contract addresses could not be read right now.'));
  absent(section(view, 'Contracts').querySelector('a, button, code'));
});

test('only real PDF files are offered as documents', () => {
  const cid = 'bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi';
  const media = [{ cid, mimeType: 'application/pdf', filename: 'Offer.pdf' }, { cid, mimeType: 'image/png', filename: 'Photo.png' }, { cid: '../../evil', mimeType: 'application/pdf', filename: 'Bad.pdf' }];
  const { view } = open({ answers: { 'projects/p1': ok(project({ media })) } });
  const files = within(section(view, 'Documents')).getAllByRole('link');
  assert.deepEqual(files.map(file => file.getAttribute('aria-label')), ['Open Offer.pdf']);
  assert.match(files[0].getAttribute('href'), new RegExp(`^https://[^/]+/ipfs/${cid}$`));
  assert.equal(files[0].getAttribute('rel'), 'noopener noreferrer');
  cleanup();
  absent(open().view.queryByRole('heading', { name: 'Documents' }));
});

// ---------- What this investor holds ----------
test('holdings are listed network by network, with a Claim only where there is something to claim', async () => {
  const mine = holding([{ chainId: 97, network: 'bsc-testnet', shares: '1200', claimableAtomic: '1500000' }, { chainId: TRON.chainId, network: 'tron-nile', shares: '1' }, { chainId: NEW.chainId, network: NEW.network, shares: '3', claimableAtomic: null }, { chainId: 5, network: 'unknown-net', shares: '2', claimableAtomic: '2500000000000000000', usdtDecimals: 18 }]);
  const { view, reloaded } = open({ answers: { 'multichain/portfolio': ok(mine), chains: ok({ chains: [BNB, TRON, NEW], comingSoon: [] }) } });
  assert.equal(tag(view), 'Open for investmentYou own 1,206 shares');
  const rows = [...section(view, 'Your shares on each network').querySelectorAll('li')].map(li => [li.querySelector('b').textContent, li.querySelector('small').textContent, li.querySelector('.iv-yours__claim b').textContent, li.querySelector('button')?.getAttribute('aria-label') ?? null]);
  assert.deepEqual(rows, [
    ['BNB Smart Chain', '1,200 shares', '1.50 USDT', 'Claim 1.50 USDT on BNB Smart Chain'],
    ['TRON', '1 share', '0 USDT', null],
    ['Polygon Amoy', '3 shares', '—', null],
    ['unknown-net', '2 shares', '2.50 USDT', 'Claim 2.50 USDT on unknown-net'],
  ]);
  fireEvent.click(view.getByRole('button', { name: 'Claim 1.50 USDT on BNB Smart Chain' }));
  const review = view.getByRole('dialog', { name: 'Claim earnings' });
  assert.match(review.textContent, /NetworkBNB Smart ChainEarnings to claim1\.50 USDT/);
  fireEvent.click(within(review).getByRole('button', { name: 'Close dialog' }));
  assert.deepEqual([...reloaded].sort(), ['multichain/portfolio', 'projects/p1/supply']);
});

test('shares counted in hundredths read as shares, and one share is singular', () => {
  const { view } = open({ answers: { 'multichain/portfolio': ok(holding([{ chainId: 97, network: 'bsc-testnet', shares: '250' }], { unitsPerBlock: 100 })) } });
  assert.equal(tag(view), 'Open for investmentYou own 2.5 shares');
  assert.equal(section(view, 'Your shares on each network').querySelector('small').textContent, '2.5 shares');
  cleanup();
  assert.equal(tag(open({ answers: { 'multichain/portfolio': ok(holding([{ chainId: 97, network: 'bsc-testnet', shares: '1' }])) } }).view), 'Open for investmentYou own 1 share');
  cleanup();
  const none = open({ answers: { 'multichain/portfolio': ok(holding([{ chainId: 97, network: 'bsc-testnet', shares: '0' }])) } });
  assert.equal(tag(none.view), 'Open for investment');
  absent(none.view.queryByRole('heading', { name: 'Your shares on each network' }));
});

test('each network counts its shares in the unit of its own contract', () => {
  const mixed = holding([{ chainId: 97, network: 'bsc-testnet', shares: '2', unitsPerBlock: 1 }, { chainId: TRON.chainId, network: 'tron-nile', shares: '150', unitsPerBlock: 100 }], { totalShares: '350', unitsPerBlock: 100 });
  const { view } = open({ answers: { 'multichain/portfolio': ok(mixed) } });
  assert.equal(tag(view), 'Open for investmentYou own 3.5 shares');
  assert.deepEqual([...section(view, 'Your shares on each network').querySelectorAll('li')].map(li => li.querySelector('small').textContent), ['2 shares', '1.5 shares']);
});

test('a Claim is sent for its own network, not for the first one', async () => {
  const sent = [];
  const { view } = open({
    answers: { 'multichain/portfolio': ok(holding([{ chainId: 97, network: 'bsc-testnet', shares: '4', claimableAtomic: '1500000' }, { chainId: TRON.chainId, network: 'tron-nile', shares: '4', claimableAtomic: '2000000' }])) },
    api: async (path, options) => { sent.push([path, options?.body && { ...options.body }]); return { id: 't1', status: 'AWAITING_APPROVAL', approvalUrl: `${approvalOrigin}/approve/t1`, explorerUrl: null }; },
  });
  fireEvent.click(view.getByRole('button', { name: 'Claim 2 USDT on TRON' }));
  assert.match(view.getByRole('dialog', { name: 'Claim earnings' }).textContent, /NetworkTRONEarnings to claim2 USDT/);
  await act(async () => { fireEvent.click(view.getByRole('button', { name: 'Send to reID' })); });
  assert.deepEqual(sent[0], ['multichain/transactions', { type: 'CLAIM', projectId: 'p1', chainId: TRON.chainId }]);
});

test('holdings that could not be read are not passed off as none', () => {
  const { view, reloaded } = open({ answers: { 'multichain/portfolio': failed('Your holdings are unavailable.', holding([{ chainId: 97, network: 'bsc-testnet', shares: '4' }])) } });
  assert.equal(tag(view), 'Open for investment', 'and an old number is not shown either');
  const box = section(view, 'Your shares on each network');
  assert.match(within(box).getByRole('alert').textContent, /Your holdings are unavailable\./);
  fireEvent.click(within(box).getByRole('button', { name: 'Retry' }));
  assert.deepEqual(reloaded, ['multichain/portfolio']);
});

test('holders of a Coming soon project still see and claim what they have', () => {
  const { view } = open({ answers: { 'projects/p1': ok(project({ listingStatus: 'COMING_SOON' })), 'multichain/portfolio': ok(holding([{ chainId: 97, network: 'bsc-testnet', shares: '4', claimableAtomic: '1500000' }])) } });
  assert.equal(tag(view), 'Coming soonYou own 4 shares');
  assert.ok(view.getByRole('button', { name: 'Claim 1.50 USDT on BNB Smart Chain' }));
});

// ---------- The offer in the dock ----------
class Observer {
  static all = [];
  constructor(report) { this.report = report; this.watched = []; Observer.all.push(this); }
  observe(node) { this.watched.push(node); }
  disconnect() { this.gone = true; }
  see(isIntersecting) { return act(async () => { this.report([{ isIntersecting }]); }); }
}

test('on a phone the dock offers the shares until the checkout is on screen', async () => {
  Observer.all = [];
  const { view, offers } = open({ globals: { IntersectionObserver: Observer } });
  assert.equal(offers.at(-1), null, 'nothing before it is known where the checkout is');
  const [watch] = Observer.all;
  assert.equal(watch.watched.length, 1);
  same(watch.watched[0], document.getElementById('invest'));
  await watch.see(false);
  assert.deepEqual(plain(offers.at(-1)), { name: 'Portal Project', text: '25 USDT per share', label: 'Buy shares', href: '#invest' });
  await watch.see(true);
  assert.equal(offers.at(-1), null);
  view.unmount();
  assert.equal(watch.gone, true);
});

test('nothing is offered for a project that cannot be bought', async () => {
  for (const answers of [{ 'projects/p1': ok(project({ listingStatus: 'COMING_SOON' })) }, { 'projects/p1/supply': ok(supply({ phases: [phase(1, { status: 'PAUSED' })] })) }, { 'projects/p1/supply': failed() }]) {
    Observer.all = [];
    const { offers } = open({ answers, globals: { IntersectionObserver: Observer } });
    await Observer.all[0].see(false);
    assert.equal(offers.every(offer => offer === null), true);
    cleanup();
  }
});

// ---------- Links to the checkout, and pages kept in the background ----------
test('a link to #invest scrolls to the checkout once it is there, and only once', () => {
  const scrolled = [];
  window.Element.prototype.scrollIntoView = function () { scrolled.push(this.className); };
  window.location.hash = '#invest';
  const page = open({ answers: { 'projects/p1/supply': loading } });
  assert.deepEqual(scrolled, []);
  page.resources['projects/p1/supply'] = ok(supply());
  page.again();
  assert.deepEqual(scrolled, ['iv-buy']);
  page.resources['projects/p1/supply'] = failed();
  page.again();
  page.resources['projects/p1/supply'] = ok(supply());
  page.again();
  assert.deepEqual(scrolled, ['iv-buy'], 'a refresh never moves the page');
  cleanup();
  window.location.hash = '';
  open();
  assert.deepEqual(scrolled, ['iv-buy'], 'and neither does a visit without the link');
});

test('a page left for another project stays in the background without getting in its way', async () => {
  const asked = [];
  const { InvestorProduct, clock } = build({
    answers: { 'projects/p2': ok(project({ id: 'p2', title: 'Second Project' })), 'projects/p2/supply': ok(supply({ projectId: 'p2' })), 'projects/p2/multichain/revenue': ok(revenue({ projectId: 'p2' })), 'multichain/portfolio': ok(holding([{ chainId: 97, network: 'bsc-testnet', shares: '4', claimableAtomic: '1500000' }])) },
    api: async path => { asked.push(path); return { id: 't1', status: 'AWAITING_APPROVAL', approvalUrl: `${approvalOrigin}/approve/t1`, explorerUrl: null }; },
  });
  const page = (id, shown) => React.createElement(React.Activity, { key: id, mode: shown ? 'visible' : 'hidden' }, React.createElement('div', { 'data-testid': id }, React.createElement(InvestorProduct, { id })));
  const both = shown => React.createElement(React.Fragment, null, page('p1', shown === 'p1'), shown === 'p1' && !both.second ? null : page('p2', shown === 'p2'));
  const view = render(both('p1'));
  const first = within(view.getByTestId('p1'));
  fireEvent.change(first.getByLabelText('Share quantity'), { target: { value: '12' } });
  fireEvent.click(first.getByRole('radio', { name: /^TRON/ }));
  fireEvent.click(first.getByRole('button', { name: 'Claim 1.50 USDT on BNB Smart Chain' }));
  await act(async () => { fireEvent.click(first.getByRole('button', { name: 'Send to reID' })); });
  assert.deepEqual(asked, ['multichain/transactions']);
  assert.equal(clock.intervals.size, 2, 'the page clock and the question about the claim');

  both.second = true;
  await act(async () => { view.rerender(both('p2')); });
  const second = within(view.getByTestId('p2'));
  assert.equal(clock.intervals.size, 1, 'only the page on screen keeps a clock');
  assert.equal(view.container.querySelectorAll('#invest').length, 1);
  assert.ok(view.getByTestId('p2').contains(document.getElementById('invest')), 'the link leads to the page on screen');
  const names = id => new Set([...view.getByTestId(id).querySelectorAll('input[type=radio]')].map(input => input.name));
  assert.equal([...names('p1')].some(name => names('p2').has(name)), false, 'choices of two pages never share a group');
  const ids = [...view.container.querySelectorAll('[id]')].map(node => node.id);
  assert.equal(new Set(ids).size, ids.length, 'no id twice');
  fireEvent.click(second.getByRole('radio', { name: /^BNB Smart Chain/ }));

  await act(async () => { view.rerender(both('p1')); });
  assert.ok(view.getByTestId('p1').contains(document.getElementById('invest')));
  assert.equal(first.getByLabelText('Share quantity').value, '12', 'coming back finds what was typed');
  assert.equal(first.getByRole('radio', { name: /^TRON/ }).checked, true);
  assert.equal(clock.intervals.size, 2, 'and the claim is asked about again');
  await clock.pass(4000);
  assert.deepEqual(asked, ['multichain/transactions', 'multichain/transactions/t1'], 'the same request, not a new one');
});

// ---------- The real connection ----------
test('coming back to the page while the project cannot be read keeps everything that was typed', async () => {
  const quote = { symbol: 'USDT', decimals: 6, costAtomic: '300000000', usdMicros: '300000000', validForSeconds: 45, phase: { number: 1, name: 'Seed', whitelist: false }, whitelisted: true };
  const session = { authenticated: true, kind: 'investor', csrfToken: 'synthetic-csrf', user: { id: 'u1', walletAddress: wallet, kycStatus: 'approved' } };
  let down = false; const now = Date.now();
  const answers = { 'projects/p1': project({ minBlocks: 1 }), 'projects/p1/supply': supply(), chains: { chains: [BNB, TRON], comingSoon: [] }, 'multichain/portfolio': { wallet, tronWallet: null, items: [] }, 'auth/session': session, 'projects/p1/multichain/revenue': revenue({ readAt: iso(now) }),
    'multichain/wallet': { wallet, tronWallet: null, readAt: iso(now), usdtTotalAtomic: '0', usdtTotalDecimals: 6, complete: true, networks: [] } };
  globalThis.fetch = async url => {
    const [path, query] = String(url).replace('/api/platform/', '').split('?');
    if (path.endsWith('/multichain-quote')) { const ask = new URLSearchParams(query); return Response.json({ ...quote, chainId: Number(ask.get('chainId')), asset: ask.get('asset'), quantity: ask.get('quantity') }); }
    if (down && path === 'projects/p1') return Response.json({ error: { code: 'UNAVAILABLE' } }, { status: 503 });
    return answers[path] ? Response.json(answers[path]) : Response.json({}, { status: 404 });
  };
  const client = clientRenderer({ './Shell': { useDockOffer() {} }, './platform/ReidMobile': { ReidApprovalQr: () => null }, './Modal': { Modal }, 'next/link': link });
  const { InvestorProduct } = client.load('src/components/invest/Product.tsx'), { PlatformProvider } = client.load('src/components/invest/PlatformProvider.tsx');
  const user = { id: 'u1', name: 'Synthetic QA', wallet, kycStatus: 'approved' };
  const view = render(React.createElement(SWRConfig, { value: { dedupingInterval: 0, focusThrottleInterval: 0 } }, React.createElement(PlatformProvider, { user, live: true, portal: true, approvalOrigin, initialSession: session }, React.createElement(InvestorProduct, { id: 'p1' }))));
  const buyButton = () => view.container.querySelector('.iv-pay__go button.btn');
  await waitFor(() => assert.ok(buyButton()));
  fireEvent.change(view.getByLabelText('Share quantity'), { target: { value: '12' } });
  fireEvent.click(view.getByRole('radio', { name: /^TRON/ }));
  fireEvent.click(view.getByRole('button', { name: 'Add a referral code' }));
  fireEvent.change(view.getByLabelText('Referral code'), { target: { value: 'friend77' } });
  await waitFor(() => assert.equal(buyButton().textContent, 'Buy 12 shares · 300 USDT'));
  down = true;
  await act(async () => { window.dispatchEvent(new window.Event('focus')); });
  await waitFor(() => assert.ok(view.getByRole('alert')));
  assert.equal(view.getByLabelText('Share quantity').value, '12');
  assert.equal(view.getByRole('radio', { name: /^TRON/ }).checked, true);
  assert.equal(view.getByLabelText('Referral code').value, 'FRIEND77');
  down = false;
  fireEvent.click(view.getByRole('button', { name: 'Retry' }));
  await waitFor(() => absent(view.queryByRole('alert')));
  await waitFor(() => assert.equal(buyButton().textContent, 'Buy 12 shares · 300 USDT'));
  assert.equal(buyButton().disabled, false);
});
