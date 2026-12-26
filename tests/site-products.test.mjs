// The products of the public site: what is known about each one, its card, its sheet and its own page.
// Every figure has to come from a published record and a verified read. What is not known is a dash, never a zero.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import React from 'react';
import { clientRenderer } from './client-renderer.mjs';
import { safeInvestorPath } from '../src/lib/auth/security.ts';

const { window } = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://investor.example.invalid/' });
for (const [key, value] of Object.entries({ window, self: window, document: window.document, navigator: window.navigator, HTMLElement: window.HTMLElement })) Object.defineProperty(globalThis, key, { value, configurable: true });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
Object.assign(window.HTMLDialogElement.prototype, {
  showModal() { this.setAttribute('open', ''); },
  close() { if (this.open) { this.removeAttribute('open'); this.dispatchEvent(new window.Event('close')); } },
});
window.HTMLElement.prototype.scrollTo = () => {};
let wide = false;
window.matchMedia = query => ({ matches: wide && query === '(min-width: 900px)', addEventListener() {}, removeEventListener() {} });
const { act, cleanup, fireEvent, render, within } = await import('@testing-library/react');
afterEach(() => { cleanup(); wide = false; });

const el = React.createElement;
const plain = value => JSON.parse(JSON.stringify(value));
const now = Date.parse('2026-12-25T12:00:00Z');
const A = 'aaaaaaaa-1111-4111-8111-111111111111', B = 'bbbbbbbb-2222-4222-8222-222222222222', C = 'cccccccc-3333-4333-8333-333333333333';

// ---------- Published records as the platform sends them ----------
const project = (id, title, extra = {}) => ({ id, title, description: `${title} description`, status: 'PUBLISHED', deploymentMode: 'MULTICHAIN', maxFractions: '10000', totalValueUsdtAtomic: '250000000000', unitPriceUsdtAtomic: '25000000', unitPriceReaedAtomic: '90000000000000000000', category: 'Finance', media: [], ...extra });
const phase = (extra = {}) => ({ number: 2, name: 'Seed', status: 'ACTIVE', whitelist: false, requiresHni: false, blocks: '2000', sold: '8', reserved: '0', available: '1992', priceUsdtMicros: '25000000', startsAt: null, endsAt: null, ...extra });
const bsc = { chainId: 97, network: 'bsc-testnet', name: 'BNB Smart Chain Testnet', status: 'DEPLOYED', contract: `0x${'7'.repeat(40)}`, explorerUrl: `https://testnet.bscscan.com/address/0x${'7'.repeat(40)}`, issued: '8', chainCap: null, saleOpen: true };
const sepolia = { ...bsc, chainId: 11155111, network: 'sepolia', name: 'Ethereum Sepolia', status: 'PENDING', contract: null, explorerUrl: null, issued: null, saleOpen: null };
const supply = (id, { phases = [phase()], chains = [bsc, sepolia], ...extra } = {}) => ({ projectId: id, maxFractions: '10000', reservedBlocks: '8000', saleable: '2000', sold: '8', pendingReservations: '0', available: '1992', issuedOnChains: '8', chains, phases, ...extra });
const hash = n => `0x${String(n).repeat(64)}`;
const payment = (n, micros, day) => ({ chainId: 97, network: 'bsc-testnet', name: 'BNB Smart Chain Testnet', txHash: hash(n), explorerUrl: `https://testnet.bscscan.com/tx/${hash(n)}`, block: '900000', at: `2026-12-${day}T08:00:00Z`, usdtMicros: String(micros) });
/** Eight USDT in two deposits, one of them claimed. */
const revenue = (id, extra = {}) => ({
  projectId: id, fresh: true, complete: true, readAt: '2026-12-25T11:59:00Z',
  totals: { fundedUsdtMicros: '8000000', claimedUsdtMicros: '1000000', unclaimedUsdtMicros: '7000000', last30DaysUsdtMicros: '8000000', todayUsdtMicros: '3000000', monthUsdtMicros: '8000000' },
  chains: [{ chainId: 97, fundedUsdtMicros: '8000000' }],
  days: Array.from({ length: 30 }, (_, i) => ({ date: new Date(Date.parse('2026-11-26T00:00:00Z') + i * 86400000).toISOString().slice(0, 10), usdtMicros: i === 29 ? '3000000' : i === 27 ? '5000000' : '0' })),
  paymentsTruncated: false, payments: [payment(2, 3000000, 25), payment(1, 5000000, 23)], ...extra,
});
const lib = clientRenderer().load;
const row = (record, chain = null, money = null) => lib('src/lib/platform/landing-data.ts').verifiedLandingProject(record, chain, money, now);
const products = (...rows) => lib('src/lib/platform/site-product.ts').siteProducts(rows);
const open = () => row(project(A, 'IDOS'), supply(A), revenue(A));

// ---------- The page around them ----------
let landing, watchers = [];
class IntersectionObserver { constructor(seen) { this.seen = seen; watchers.push(this); } observe(node) { this.node = node; } disconnect() { this.node = null; } }
const { load } = clientRenderer({ './LandingData': { useLanding: () => landing } }, {}, {}, { IntersectionObserver, requestAnimationFrame: run => setTimeout(run), cancelAnimationFrame: clearTimeout, navigator: window.navigator });
const { SiteProvider } = load('src/components/site/SiteProvider.tsx'), { Products } = load('src/components/site/sections/Products.tsx'), { ProjectPage } = load('src/components/site/ProjectPage.tsx');

function site(rows, { initial, part = el(Products), ...state } = {}) {
  const retried = [];
  landing = { projects: rows, fetchedAt: now, loading: false, retry: () => retried.push('again'), ...state }; watchers = [];
  const view = render(el(SiteProvider, { initial }, part));
  return {
    view, retried,
    cards: () => [...view.container.querySelectorAll('article')],
    // The newest sheet: the one before it needs a moment to slide out.
    sheet: () => [...view.container.querySelectorAll('dialog')].findLast(dialog => dialog.open) ?? null,
    refresh(next) { landing = { ...landing, ...next }; view.rerender(el(SiteProvider, { initial }, React.cloneElement(part))); },
    see(card, intersectionRatio) { act(() => watchers.find(watcher => watcher.node === card).seen([{ intersectionRatio, target: card }])); },
  };
}
const page = (rows, options = {}) => site(rows, { initial: A, part: el(ProjectPage, { name: 'Name from the server' }), ...options });
const text = node => node.textContent.replace(/\s+/g, ' ');
const fact = (node, name) => { const term = [...node.querySelectorAll('dt')].find(dt => dt.textContent === name); return term ? text(term.nextElementSibling) : null; };
const buttons = node => [...node.querySelectorAll('button')].filter(button => /Invest|Buy/.test(button.textContent)).map(text);

// ---------- What is known about a product ----------
test('a product is open only when its sale, its price and its free shares are all confirmed', () => {
  const [product] = products(open());
  assert.deepEqual(plain({ ...product, revenue: null, phases: null, deposits: null, networks: null }), {
    id: A, path: '/projects/idos-aaaaaaaa1111', name: 'IDOS', description: 'IDOS description', category: 'Finance', comingSoon: false, stage: 'Public sale open', open: true, approval: false, phase: 'Seed',
    price: 25, total: 10000, reserved: 8000, issued: 8, available: 1992, minimum: 1, yield: null, networks: null, revenue: null, phases: null, deposits: null, documents: [],
  });
  assert.deepEqual(plain(product.networks), [
    { id: 97, name: 'BNB Smart Chain Testnet', contract: bsc.contract, explorer: bsc.explorerUrl, open: true, funded: 8 },
    { id: 11155111, name: 'Ethereum Sepolia', contract: null, explorer: null, open: false, funded: null },
  ]);
  const closed = {
    'no network sells': supply(A, { chains: [{ ...bsc, saleOpen: false }] }),
    'the phase is paused': supply(A, { phases: [phase({ status: 'PAUSED' })] }),
    'the phase is still a draft': supply(A, { phases: [phase({ status: 'DRAFT' })] }),
    'the phase has not started': supply(A, { phases: [phase({ startsAt: '2026-12-26T00:00:00Z' })] }),
    'the phase has ended': supply(A, { phases: [phase({ endsAt: '2026-12-25T11:59:59Z' })] }),
    'the phase is sold out': supply(A, { phases: [phase({ available: '0', sold: '2000' })], available: '0' }),
    'the phase has no price': supply(A, { phases: [phase({ priceUsdtMicros: null })] }),
    'more is left than there can be': supply(A, { available: '1993' }),
    'more is sold than is gone': supply(A, { sold: '9' }),
    'the answer is about another project': supply(B),
    'the answer counts other shares': supply(A, { maxFractions: '9999' }),
    'there is no answer': null,
  };
  for (const [why, chain] of Object.entries(closed)) assert.equal(products(row(project(A, 'IDOS'), chain))[0].open, false, why);
});

test('a project with one contract sells what that contract has left, or only its open phase at the price of that phase', () => {
  /** One contract and one supply. The phase is part of the published record, and an older platform does not name the network. */
  const infra = (record, chain) => products(row(
    project(A, 'IDOS', { deploymentMode: undefined, contractAddress: `0x${'3'.repeat(40)}`, publicationBlock: '100', publicationTxHash: hash(4), ...record }),
    chain && { chainId: 15324, source: 'INFRA RPC', headBlock: '200', totalSupply: '54', remainingSupply: '9946', maxFractions: '10000', totalValueUSDT: '250000000000', unitPriceUSDT: '25000000', saleOpen: true, purchasePaused: false, ...chain },
  ))[0];
  const facts = p => plain([p.open, p.price, p.available, p.issued, p.phase]);
  assert.deepEqual(facts(infra({}, {})), [true, 25, 9946, 54, null]);
  const phased = { businessOpportunity: true, reservedBlocks: '3000', currentPhase: 'Pre-launch', phasePriceAtomic: '30000000', phaseRemaining: '2946' }, left = { remainingSupply: '6946' };
  assert.deepEqual(facts(infra(phased, left)), [true, 30, 2946, 54, 'Pre-launch']);
  for (const [why, record, chain] of [
    ['paused', {}, { purchasePaused: true }], ['switched off', {}, { saleOpen: false }], ['sold out', {}, { totalSupply: '10000', remainingSupply: '0' }],
    ['no open phase', { ...phased, currentPhase: null }, left], ['a phase without a price', { ...phased, phasePriceAtomic: null }, left], ['a free phase', { ...phased, phasePriceAtomic: '0' }, left],
    ['a phase that is sold out', { ...phased, phaseRemaining: '0' }, left], ['a phase larger than what is left', { ...phased, phaseRemaining: '6947' }, left],
  ]) { const p = infra(record, chain); assert.deepEqual([p.open, p.available], [false, 0], why); }
  // An answer that is missing, from elsewhere or in contradiction to the record says nothing about the sale.
  for (const [why, record, chain] of [['no answer', {}, null], ['another chain', {}, { chainId: 1 }], ['another source', {}, { source: 'mock' }], ['other shares', {}, { maxFractions: '9999' }], ['shares that do not add up', {}, { remainingSupply: '9999' }], ['a negative count', {}, { totalSupply: '-54' }], ['a reserve that does not fit', phased, {}]]) {
    const p = infra(record, chain); assert.deepEqual([p.open, p.stage, p.available, p.issued], [false, null, null, null], why);
  }
});

test('a project on INFRA is coming soon on the public pages too, whatever its contract still sells', () => {
  const infra = () => row(project(B, 'INFRA Global', { deploymentMode: 'INFRA', listingStatus: 'LIVE', contractAddress: `0x${'3'.repeat(40)}`, publicationBlock: '100', publicationTxHash: hash(4) }),
    { chainId: 15324, source: 'INFRA RPC', headBlock: '200', totalSupply: '54', remainingSupply: '9946', maxFractions: '10000', totalValueUSDT: '250000000000', unitPriceUSDT: '25000000', saleOpen: true, purchasePaused: false });
  const [first, second] = products(infra(), open()); assert.deepEqual([first.name, second.name], ['IDOS', 'INFRA Global'], 'what can be bought comes first');
  assert.deepEqual(plain([second.comingSoon, second.open, second.stage, second.available]), [true, false, 'Coming soon', 0]);
  const s = site([infra(), open()]), card = s.cards()[1];
  assert.equal(fact(card, 'Sale'), 'Coming soon'); assert.doesNotMatch(text(card), /USDT|\d+ shares/); assert.deepEqual(buttons(card), []); cleanup();
  const main = site([infra()], { initial: B, part: el(ProjectPage, { name: 'INFRA Global' }) }).view.container.querySelector('main');
  assert.deepEqual(buttons(main), []); assert.ok(text(main).includes('Coming soon. INFRA Global can’t be bought right now.'));
});

test('share counts that contradict each other sell nothing and are not drawn as a split', () => {
  for (const change of [{ available: '1993' }, { sold: '9' }]) {
    const wrong = () => row(project(A, 'IDOS'), supply(A, change), revenue(A)), why = JSON.stringify(change);
    assert.deepEqual(plain(products(wrong()).map(p => [p.open, p.available, p.reserved, p.issued])), [[false, null, null, null]], why);
    const card = site([wrong()]).cards()[0]; assert.deepEqual(buttons(card), [], why); assert.ok(card.querySelector('dl [aria-label="Unavailable"]'), why); assert.doesNotMatch(text(card), /1,99\d shares/, why); cleanup();
    const main = page([wrong()]).view.container.querySelector('main'); assert.deepEqual(buttons(main), [], why); assert.match(text(main), /The share count could not be read right now/, why); cleanup();
  }
});

test('who holds how many shares is said only when the sale phases account for exactly the same shares', () => {
  const read = (closed = {}, ...more) => { const [p] = products(row(project(A, 'IDOS'), supply(A, { phases: [phase({ number: 1, name: 'Private round', status: 'CLOSED', blocks: '500', sold: '300', available: '200', ...closed }), phase({ blocks: '1500', sold: '8', available: '1492' }), ...more], sold: '308', available: '1692' }))); return plain([p.open, p.available, p.reserved, p.issued, p.phases.map(({ left }) => left)]); };
  assert.deepEqual(read(), [true, 1492, 8000, 308, [200, 1492]]);
  // The open phase can still be bought from. What is not certain is who holds the rest.
  assert.deepEqual(read({ sold: '400', available: '100' }), [true, 1492, 8000, null, [null, null]], 'phases that sold more than is gone');
  assert.deepEqual(read({ sold: '200', available: '300' }), [true, 1492, 8000, null, [null, null]], 'phases that sold less than is gone');
  assert.deepEqual(read({}, phase({ number: 3, name: 'Public round', status: 'DRAFT', blocks: '5000', sold: '0', available: '5000' })), [true, 1492, 8000, null, [null, null, null]], 'phases that promise more than is left');
});

test('an answer in a wrong shape counts as no answer, never as a zero', () => {
  for (const [why, change] of Object.entries({
    'a negative total': { maxFractions: '-1' }, 'a count that is not text': { sold: 8 }, 'a count with an exponent': { available: '1e3' }, 'another kind of project number': { projectId: 1 }, 'no phases': { phases: null }, 'no networks': { chains: null },
    'a network without a number': { chains: [{ ...bsc, chainId: 'x' }] }, 'a network without a state': { chains: [{ ...bsc, status: undefined }] }, 'a phase that does not say who it is for': { phases: [phase({ whitelist: 'no' })] }, 'a phase without a size': { phases: [phase({ blocks: undefined })] }, 'a price in words': { phases: [phase({ priceUsdtMicros: 'free' })] },
  })) { const [p] = products(row(project(A, 'IDOS'), supply(A, change))); assert.deepEqual(plain([p.open, p.price, p.available, p.issued, p.stage, p.phases, p.networks]), [false, null, null, null, null, [], []], why); }
  for (const [why, change] of Object.entries({
    'no totals': { totals: null }, 'a total that is not text': { totals: { ...revenue(A).totals, fundedUsdtMicros: 8000000 } }, 'a month with a missing day': { days: revenue(A).days.slice(1) }, 'a day without a date': { days: revenue(A).days.map(day => ({ ...day, date: 'today' })) }, 'an empty deposit': { payments: [null] }, 'no time of reading': { readAt: 'just now' }, 'nothing said about completeness': { complete: undefined },
  })) { const [p] = products(row(project(A, 'IDOS'), supply(A), revenue(A, change))); assert.equal(p.revenue, null, why); assert.equal(p.open, true, why); }
});

test('without a read of the sale every figure stays unknown, and none of them turns into a zero', () => {
  const [product] = products(row(project(A, 'IDOS')));
  for (const key of ['price', 'reserved', 'issued', 'available', 'revenue', 'deposits', 'stage', 'yield']) assert.equal(product[key], null, key);
  assert.deepEqual(plain([product.networks, product.phases, product.open, product.approval]), [[], [], false, false]);
  // The published record itself still counts: its text, its size and what it holds back.
  const [published] = products(row(project(A, 'IDOS', { reservedBlocks: '8000', indicativeYieldBps: 1000, indicativeYieldMaxBps: 3000 })));
  assert.deepEqual([published.total, published.reserved, published.yield], [10000, 8000, '10–30%']);
});

test('revenue is shown only from one fresh, complete and consistent answer', () => {
  const [product] = products(open());
  assert.deepEqual(plain({ ...product.revenue, days: product.revenue.days.length }), { funded: 8, claimed: 1, unclaimed: 7, last30: 8, deposits: 2, days: 30 });
  assert.deepEqual(plain(product.deposits.map(d => [d.amount, d.network, d.url])), [['3 USDT', 'BNB Smart Chain Testnet', `https://testnet.bscscan.com/tx/${hash(2)}`], ['5 USDT', 'BNB Smart Chain Testnet', `https://testnet.bscscan.com/tx/${hash(1)}`]]);
  const [cents] = products(row(project(A, 'IDOS'), supply(A), revenue(A, { payments: [payment(2, 2500000, 25), payment(1, 5500000, 23)] })));
  assert.deepEqual(plain(cents.deposits.map(d => d.amount)), ['2.50 USDT', '5.50 USDT'], 'cents in full, like every other amount');
  const totals = revenue(A).totals;
  for (const [why, money] of Object.entries({
    stale: revenue(A, { fresh: false }), partial: revenue(A, { complete: false }), old: revenue(A, { readAt: '2026-12-25T11:50:00Z' }), foreign: revenue(B), 'more claimed than funded': revenue(A, { totals: { ...totals, claimedUsdtMicros: '9000000' } }),
    'parts that do not add up': revenue(A, { totals: { ...totals, unclaimedUsdtMicros: '6000000' } }), 'an unsafe link': revenue(A, { payments: [{ ...payment(1, 8000000, 23), explorerUrl: 'javascript:alert(1)' }] }),
  })) { const [p] = products(row(project(A, 'IDOS'), supply(A), money)); assert.equal(p.revenue, null, why); assert.equal(p.deposits, null, why); assert.equal(p.open, true, why); }
  // A cut-off list of deposits is not the whole history, but the totals are still confirmed.
  const [cut] = products(row(project(A, 'IDOS'), supply(A), revenue(A, { paymentsTruncated: true })));
  assert.equal(cut.revenue.funded, 8); assert.equal(cut.revenue.deposits, null); assert.equal(cut.deposits, null);
});

test('the way to checkout carries only the chosen amount and network, and sign-in brings people back to exactly that', () => {
  const { checkoutPath } = lib('src/lib/platform/site-product.ts');
  assert.equal(checkoutPath(A), `/invest/products/${A}#invest`);
  assert.equal(checkoutPath(A, { shares: null, network: undefined }), `/invest/products/${A}#invest`);
  const path = checkoutPath(A, { shares: 4, network: 97 });
  assert.equal(path, `/invest/products/${A}?shares=4&network=97#invest`);
  for (const target of [path, checkoutPath(A)]) assert.equal(safeInvestorPath(target), target);
  for (const elsewhere of ['https://evil.invalid/', `//evil.invalid${path}`, `https://evil.invalid${path}`]) assert.equal(safeInvestorPath(elsewhere), '/invest/home');
});

// ---------- Cards ----------
test('a card shows the price and the free shares of an open sale, and only words before a sale opens', () => {
  const soon = row(project(B, 'INFRA Global', { listingStatus: 'COMING_SOON' }), supply(B));
  const s = site([open(), soon]), [idos, infra] = s.cards();
  assert.equal(within(idos).getByRole('heading', { level: 3 }).textContent, 'IDOS');
  assert.equal(fact(idos, 'One share'), '25 USDT'); assert.equal(fact(idos, 'On sale'), '1,992 shares'); assert.deepEqual(buttons(idos), ['Invest in IDOS']);
  // Coming soon wins over whatever its supply already says.
  assert.equal(fact(infra, 'Sale'), 'Coming soon'); assert.doesNotMatch(text(infra), /USDT|\d+ shares|Invest/); assert.equal(infra.querySelector('button').textContent, 'See INFRA Global');
});

test('a card says in words why nothing is on sale, and never shows a figure it could not read', () => {
  const card = chain => { const s = site([row(project(A, 'IDOS'), chain)]), [node] = s.cards(); const result = { sale: fact(node, 'Sale'), text: text(node), unknown: node.querySelectorAll('dl [aria-label="Unavailable"]').length, buttons: buttons(node) }; cleanup(); return result; };
  assert.equal(card(supply(A, { phases: [phase({ available: '0', sold: '2000' })], available: '0', sold: '2000' })).sale, 'Sold out');
  assert.equal(card(supply(A, { phases: [phase({ status: 'PAUSED' })] })).sale, 'Sales closed');
  assert.equal(card(supply(A, { phases: [phase({ status: 'DRAFT', sold: '0', available: '2000' })], sold: '0', available: '2000' })).sale, 'Sales not started');
  const unread = card(null);
  assert.equal(unread.unknown, 2); assert.doesNotMatch(unread.text, /\d/); assert.deepEqual(unread.buttons, []);
});

test('a phase for approved investors is described and never decided for a visitor who has not signed in', () => {
  for (const [extra, words] of [[{ whitelist: true }, 'For approved early-access investors.'], [{ requiresHni: true }, 'For approved HNI investors.']]) {
    const rows = [row(project(A, 'IDOS'), supply(A, { phases: [phase(extra)] }))];
    const [card] = site(rows).cards();
    assert.equal(fact(card, 'For approved investors'), '1,992 shares'); assert.deepEqual(buttons(card), ['Invest in IDOS']);
    cleanup();
    const main = page(rows).view.container.querySelector('main');
    assert.equal(fact(main, 'Open phase'), 'Seed, approval needed'); assert.ok(text(main).includes(`1,992 of 2,000 shares left. ${words}`));
    assert.doesNotMatch(text(main), /your wallet|you are (not )?approved|not eligible/i);
    cleanup();
  }
});

test('while early access and the public sale run side by side, name, price and free shares all belong to the public sale', () => {
  const early = phase({ number: 1, name: 'Early', whitelist: true, blocks: '500', available: '492', priceUsdtMicros: '20000000' }), all = phase({ blocks: '1500', sold: '0', available: '1500' });
  for (const phases of [[early, all], [all, early]]) {
    const rows = [row(project(A, 'IDOS'), supply(A, { phases }))], [card] = site(rows).cards();
    assert.deepEqual(['One share', 'On sale'].map(name => fact(card, name)), ['25 USDT', '1,500 shares']); cleanup();
    const main = page(rows).view.container.querySelector('main');
    assert.equal(fact(main, 'Open phase'), 'Seed, open to everyone'); assert.match(text(main), /Early.*20 USDT per share.*492 of 500 shares left\. For approved early-access investors\./); cleanup();
  }
});

test('the heading counts only what can really be bought', () => {
  const heading = (rows, landing) => { const s = site(rows, landing), words = s.view.getByRole('heading', { level: 2 }).textContent; cleanup(); return words; };
  const paused = id => row(project(id, 'Paused'), supply(id, { phases: [phase({ status: 'PAUSED' })] })), soon = row(project(C, 'Soon', { listingStatus: 'COMING_SOON' }), supply(C));
  assert.equal(heading([open(), row(project(B, 'INFRA Global'), supply(B))]), 'Two products are open to investors.');
  assert.equal(heading([open(), paused(B), soon]), 'One product is open to investors.');
  assert.equal(heading([paused(A), soon]), 'No product is open to investors right now.');
  assert.equal(heading([paused(A), paused(B)]), 'No product is open to investors right now.');
  assert.equal(heading([]), 'No products are listed right now.');
  // An unread sale or a missing answer is not a count.
  for (const rows of [[open(), row(project(B, 'INFRA Global'))], null]) assert.equal(heading(rows), 'Products open to investors.');
});

test('a card opens its details in place, while its link stays a real page for new tabs and search engines', () => {
  const s = site([open()]), link = s.view.getByRole('link', { name: /^IDOS\b/ });
  assert.equal(link.getAttribute('href'), '/projects/idos-aaaaaaaa1111');
  // jsdom cannot open another page, so the browser's own turn is stopped after React has had its say.
  let left = 0;
  const leave = event => { if (!event.defaultPrevented) left++; event.preventDefault(); };
  window.addEventListener('click', leave);
  for (const key of ['metaKey', 'ctrlKey', 'shiftKey', 'altKey']) fireEvent.click(link, { [key]: true });
  assert.equal(left, 4); assert.equal(s.sheet(), null);
  fireEvent.click(link); window.removeEventListener('click', leave);
  assert.equal(left, 4); assert.equal(within(s.sheet()).getByRole('heading', { level: 2 }).textContent, 'IDOS');
  fireEvent.click(within(s.sheet()).getByRole('button', { name: 'Invest in IDOS' }));
  assert.equal(within(s.sheet()).getByRole('heading', { level: 2 }).textContent, 'Choose your shares');
});

test('the category filter lists only categories that exist, and never leaves an empty page behind', () => {
  const rows = [open(), row(project(B, 'reID', { category: 'Identity' }), supply(B))];
  const s = site(rows), names = () => s.cards().map(card => card.querySelector('h3').textContent);
  const group = s.view.getByRole('group', { name: 'Filter products by category' });
  assert.deepEqual([...group.querySelectorAll('label')].map(text), ['All', 'Finance', 'Identity']);
  fireEvent.click(within(group).getByRole('radio', { name: 'Identity' })); assert.deepEqual(names(), ['reID']);
  s.refresh({ projects: [rows[0]] }); assert.deepEqual(names(), ['IDOS']);
  assert.equal(s.view.queryByRole('group', { name: 'Filter products by category' }), null); // one category needs no filter
});

test('swiping puts the product you can see in hand; a wide screen shows them all, so nothing changes there', () => {
  const s = site([open(), row(project(B, 'INFRA Global'), supply(B))]), [first, second] = s.cards();
  const dot = () => [...s.view.container.querySelectorAll('.deck__dots i')].findIndex(i => i.classList.contains('is-on'));
  assert.equal(dot(), 0);
  s.see(first, 0.3); s.see(second, 0.5); assert.equal(dot(), 0); // halfway
  s.see(first, 0.05); s.see(second, 0.95); assert.equal(dot(), 1);
  wide = true; s.see(second, 0.2); s.see(first, 1); assert.equal(dot(), 1);
});

test('while products load, are unavailable or could not be refreshed the list says so and offers another try', () => {
  const loading = site(null, { loading: true }); assert.match(text(loading.view.getByRole('status')), /^Loading published products…$/); cleanup();
  const down = site(null); assert.match(text(down.view.getByRole('status')), /Published products are unavailable right now\./);
  fireEvent.click(down.view.getByRole('button', { name: 'Try again' })); assert.equal(down.retried.length, 1); cleanup();
  const s = site([open()]); assert.equal(s.view.queryByRole('status'), null);
  s.refresh({ projects: null, fetchedAt: null });
  assert.match(text(s.view.getByRole('status')), /Prices and sales could not be refreshed\./);
  // The published name and text do not expire. Every figure does.
  const [card] = s.cards(); assert.match(text(card), /IDOS description/); assert.doesNotMatch(text(card), /\d/); assert.deepEqual(buttons(card), []);
});

// ---------- The page of one project ----------
test('the project page has one way to buy while the sale is open, and none while it is not', () => {
  const s = page([open()]); assert.deepEqual(buttons(s.view.container.querySelector('main')), ['Invest in IDOS']);
  fireEvent.click(s.view.getByRole('button', { name: 'Invest in IDOS' })); assert.equal(within(s.sheet()).getByRole('heading', { level: 2 }).textContent, 'Choose your shares'); cleanup();
  for (const [record, chain, words] of [
    [project(A, 'IDOS', { listingStatus: 'COMING_SOON' }), supply(A), 'Coming soon'], [project(A, 'IDOS'), supply(A, { phases: [phase({ status: 'CLOSED' })] }), 'Sales closed'],
    [project(A, 'IDOS'), supply(A, { phases: [phase({ available: '0', sold: '2000' })], available: '0', sold: '2000' }), 'Sold out'], [project(A, 'IDOS'), null, 'Sale status unavailable'],
  ]) {
    const main = page([row(record, chain)]).view.container.querySelector('main');
    assert.deepEqual(buttons(main), [], words); assert.ok(text(main).includes(`${words}. IDOS can’t be bought right now.`), words); assert.match(text(main), /IDOS description/);
    cleanup();
  }
});

test('the project page keeps its own project, whatever else is open for sale', () => {
  const s = page([row(project(B, 'INFRA Global'), supply(B)), open()]);
  assert.equal(s.view.getByRole('heading', { level: 1 }).textContent, 'IDOS'); assert.deepEqual(buttons(s.view.container.querySelector('main')), ['Invest in IDOS']);
  s.refresh({ projects: [row(project(B, 'INFRA Global'), supply(B))] }); // withdrawn while the page is open
  assert.match(text(s.view.getByRole('status')), /not published or is no longer available/); assert.doesNotMatch(text(s.view.container.querySelector('main')), /IDOS description|INFRA Global|USDT/);
});

test('the project page has a name and an honest state while there is nothing else to show', () => {
  const loading = page(null, { loading: true });
  assert.equal(loading.view.getByRole('heading', { level: 1 }).textContent, 'Name from the server'); assert.equal(text(loading.view.getByRole('status')), 'Loading project information…'); cleanup();
  const down = page(null); assert.match(text(down.view.getByRole('status')), /temporarily unavailable/); fireEvent.click(down.view.getByRole('button', { name: 'Try again' })); assert.equal(down.retried.length, 1); cleanup();
  const s = page([open()]); s.refresh({ projects: null, fetchedAt: null });
  const main = s.view.container.querySelector('main');
  assert.match(text(main), /Prices and sales could not be refreshed\./); assert.doesNotMatch(text(main), /25 USDT|1,992|\$8/); assert.deepEqual(buttons(main), []);
});

test('headings on the project page go down one level at a time', () => {
  const s = page([row(project(A, 'IDOS', { media: [{ cid: 'Q'.repeat(46), filename: 'Paper.pdf', mimeType: 'application/pdf' }] }), supply(A), revenue(A))]);
  const levels = [...s.view.container.querySelectorAll('main :is(h1, h2, h3, h4, h5, h6)')].map(node => Number(node.tagName[1]));
  assert.equal(levels.filter(level => level === 1).length, 1);
  levels.reduce((last, level) => { assert.ok(level <= last + 1, levels.join()); return level; }, 0);
});

test('every share has exactly one holder, and the parts add up to the whole project', () => {
  const chain = supply(A, { phases: [phase({ number: 1, name: 'Private round', status: 'CLOSED', blocks: '500', sold: '300', available: '200' }), phase({ blocks: '1500', sold: '8', available: '1492' })], sold: '308', available: '1692' });
  const s = page([row(project(A, 'IDOS'), chain, revenue(A))]), section = s.view.getByRole('heading', { name: 'Who holds the 10,000 shares' }).closest('section');
  const holders = Object.fromEntries([...section.querySelectorAll('li')].map(li => [li.querySelector('span').firstChild.textContent, Number(/([\d,]+) shares?/.exec(li.querySelector('small').textContent)[1].replaceAll(',', ''))]));
  assert.deepEqual(holders, { 'On sale now': 1492, 'Not on sale right now': 200, 'Already issued': 308, 'Reserved, not for sale': 8000 });
  assert.equal(Object.values(holders).reduce((a, b) => a + b), 10000);
  assert.ok(within(section).getByRole('img', { name: 'On sale now: 14.92%, Not on sale right now: 2%, Already issued: 3.08%, Reserved, not for sale: 80%' }));
  const reserved = within(section).getByRole('button', { name: /Reserved, not for sale/ });
  assert.equal(reserved.getAttribute('aria-pressed'), 'false'); fireEvent.click(reserved); assert.equal(reserved.getAttribute('aria-pressed'), 'true');
});

test('when the sale could not be read, the split of the shares is left out instead of guessed', () => {
  const s = page([row(project(A, 'IDOS', { reservedBlocks: '8000' }))]), section = s.view.getByRole('heading', { name: 'Who holds the 10,000 shares' }).closest('section');
  assert.match(text(section), /The share count could not be read right now/); assert.equal(section.querySelector('ul'), null);
  assert.equal(s.view.queryByRole('heading', { name: 'Sale phases' }), null);
  assert.match(text(s.view.getByRole('heading', { name: 'Contracts' }).closest('section')), /The contract addresses could not be read right now\./);
});

test('contracts link to their explorer, and a project that is coming soon has none yet', () => {
  const s = page([open()]), section = s.view.getByRole('heading', { name: 'Contracts' }).closest('section');
  assert.equal(section.querySelectorAll('li').length, 1); // a network without a contract is not listed
  const link = within(section).getByRole('link', { name: 'View the BNB Smart Chain Testnet contract on its explorer' });
  assert.equal(link.getAttribute('href'), bsc.explorerUrl); assert.match(link.rel, /noopener/); assert.equal(section.querySelector('code').title, bsc.contract); cleanup();
  // An address that arrives before its network is ready is not one to send people to.
  const early = products(row(project(A, 'IDOS'), supply(A, { chains: [bsc, { ...sepolia, contract: `0x${'9'.repeat(40)}`, explorerUrl: 'https://sepolia.etherscan.io/' }] })))[0];
  assert.deepEqual(plain(early.networks.map(({ contract, explorer }) => [contract, explorer])), [[bsc.contract, bsc.explorerUrl], [null, null]]);
  const soon = page([row(project(A, 'IDOS', { listingStatus: 'COMING_SOON' }), supply(A, { chains: [{ ...bsc, status: 'PENDING', contract: null, explorerUrl: null }] }))]);
  assert.match(text(soon.view.getByRole('heading', { name: 'Contracts' }).closest('section')), /The contracts are published when the project launches\./);
});

test('copying a contract address says so, and a blocked clipboard leaves the address on screen', async () => {
  const s = page([open()]), copied = [], button = s.view.getByRole('button', { name: 'Copy the BNB Smart Chain Testnet address' });
  Object.defineProperty(window.navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new Error('blocked'); } } });
  await act(async () => { fireEvent.click(button); }); assert.equal(button.textContent, 'Copy');
  Object.defineProperty(window.navigator, 'clipboard', { configurable: true, value: { writeText: async value => { copied.push(value); } } });
  await act(async () => { fireEvent.click(button); }); assert.equal(button.textContent, 'Copied'); assert.deepEqual(copied, [bsc.contract]); cleanup();
  const other = { ...sepolia, status: 'DEPLOYED', contract: `0x${'9'.repeat(40)}`, explorerUrl: `https://sepolia.etherscan.io/address/0x${'9'.repeat(40)}`, issued: '0', saleOpen: true };
  const two = page([row(project(A, 'IDOS'), supply(A, { chains: [bsc, other] }), revenue(A))]);
  await act(async () => { fireEvent.click(two.view.getByRole('button', { name: 'Copy the Ethereum Sepolia address' })); }); assert.equal(copied.at(-1), other.contract, 'each network copies its own');
});

test('only published PDF files with a valid address are offered as documents', () => {
  const cid = 'bafy'.padEnd(46, 'a');
  const media = [{ cid, filename: 'Whitepaper.pdf', mimeType: 'application/pdf' }, { cid: '../../secret', filename: 'Bad address.pdf', mimeType: 'application/pdf' }, { cid, filename: 'Cover.png', mimeType: 'image/png' }];
  const s = page([row(project(A, 'IDOS', { media }), supply(A))]), section = s.view.getByRole('heading', { name: 'Documents' }).closest('section');
  assert.deepEqual([...section.querySelectorAll('a')].map(a => [a.getAttribute('aria-label'), a.getAttribute('href')]), [['Open Whitepaper.pdf', `https://ipfs.filebase.io/ipfs/${cid}`]]); cleanup();
  assert.equal(page([open()]).view.queryByRole('heading', { name: 'Documents' }), null);
});

test('confirmed revenue is listed with a link to every deposit, and missing revenue is a dash instead of a zero', () => {
  const s = page([open()]), section = s.view.getByRole('heading', { name: 'Revenue so far' }).closest('section');
  assert.deepEqual(['Funded, all time', 'Funded, last 30 days', 'Claimed by holders', 'Indicative yield'].map(name => fact(section, name)), ['$8.00', '$8.00', '$1.00', 'Not set']);
  assert.deepEqual([...section.querySelectorAll('ul a')].map(a => a.getAttribute('href')), [2, 1].map(n => `https://testnet.bscscan.com/tx/${hash(n)}`));
  assert.match(text(section), /25 Dec, 08:00 UTC/); assert.match(text(section), /not a guaranteed return/); assert.equal(section.querySelector('.detail__say'), null); cleanup();
  const unread = page([row(project(A, 'IDOS'), supply(A))]).view.getByRole('heading', { name: 'Revenue so far' }).closest('section');
  assert.equal(unread.querySelectorAll('[aria-label="Unavailable"]').length, 3); assert.doesNotMatch(text(unread), /\$/); cleanup();
  // In words too: nothing was paid, it could not be read, or nothing can have been paid yet.
  const none = { totals: { ...revenue(A).totals, fundedUsdtMicros: '0', claimedUsdtMicros: '0', unclaimedUsdtMicros: '0', last30DaysUsdtMicros: '0' }, chains: [], days: revenue(A).days.map(day => ({ ...day, usdtMicros: '0' })), payments: [] };
  for (const [item, words] of [[row(project(A, 'IDOS'), supply(A), revenue(A, none)), 'No revenue paid yet.'], [row(project(A, 'IDOS'), supply(A)), 'We couldn’t load revenue right now.'], [row(project(A, 'IDOS', { listingStatus: 'COMING_SOON' }), supply(A)), undefined]]) {
    assert.equal(page([item]).view.getByRole('heading', { name: 'Revenue so far' }).closest('section').querySelector('.detail__say')?.textContent, words); cleanup();
  }
});
