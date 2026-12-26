// The public home page: live figures and their age, the shared choice of product and amount, the header and dock,
// the hero's scroll story, the calculator, the revenue section, the buying and sign-in sheets, and what the page may claim.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { clientRenderer } from './client-renderer.mjs';
import { SCENES, COMPARE, STEPS as HOW, QUESTIONS } from '../src/lib/site-content.ts';
import { STEPS, stepAt, stopAt } from '../src/components/site/hero/story.ts';

const { window } = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://investor.example.invalid/' });
for (const [key, value] of Object.entries({ window, self: window, document: window.document, navigator: window.navigator, HTMLElement: window.HTMLElement })) Object.defineProperty(globalThis, key, { value, configurable: true });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
// Parts of a browser that jsdom leaves out.
window.PointerEvent = class extends window.MouseEvent { constructor(type, init = {}) { super(type, init); this.pointerId = init.pointerId ?? 1; this.pointerType = init.pointerType ?? 'mouse'; } };
Object.assign(window.HTMLDialogElement.prototype, {
  showModal() { this.setAttribute('open', ''); },
  close() { if (this.open) { this.removeAttribute('open'); this.dispatchEvent(new window.Event('close')); } },
});
window.HTMLElement.prototype.scrollTo = () => {};
window.HTMLElement.prototype.setPointerCapture = () => {};
/** The media queries of the visitor's screen, by a part of their text. */
const media = new Set(), motion = new Set();
window.matchMedia = query => ({
  get matches() { return [...media].some(part => query.includes(part)); },
  addEventListener: (_, changed) => query.includes('reduced-motion') && motion.add(changed), removeEventListener: (_, changed) => motion.delete(changed),
});
const { act, cleanup, fireEvent, render, within } = await import('@testing-library/react');
const reduceMotion = on => act(() => { if (on) media.add('reduced-motion'); else media.delete('reduced-motion'); for (const changed of [...motion]) changed(); });

const el = React.createElement;
const text = node => node.textContent.replace(/\s+/g, ' ').trim();
const visible = html => html.replace(/<(style|script)[\s\S]*?<\/\1>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const now = Date.parse('2026-12-25T12:00:00Z');
const A = 'aaaaaaaa-1111-4111-8111-111111111111', B = 'bbbbbbbb-2222-4222-8222-222222222222';

// ---------- Published records as the platform sends them ----------
const project = (id, title, extra = {}) => ({ id, title, description: `${title} description`, status: 'PUBLISHED', deploymentMode: 'MULTICHAIN', maxFractions: '10000', totalValueUsdtAtomic: '250000000000', unitPriceUsdtAtomic: '25000000', unitPriceReaedAtomic: '90000000000000000000', category: 'Finance', media: [], ...extra });
const phase = (extra = {}) => ({ number: 2, name: 'Seed', status: 'ACTIVE', whitelist: false, requiresHni: false, blocks: '2000', sold: '8', reserved: '0', available: '1992', priceUsdtMicros: '25000000', startsAt: null, endsAt: null, ...extra });
const network = (chainId, name, extra = {}) => ({ chainId, network: `net-${chainId}`, name, status: 'DEPLOYED', contract: `0x${'7'.repeat(40)}`, explorerUrl: 'https://explorer.example/address', issued: '8', chainCap: null, saleOpen: true, ...extra });
const supply = (id, { phases = [phase()], chains = [network(97, 'BNB Smart Chain Testnet'), network(11155111, 'Ethereum Sepolia'), network(3448148188, 'TRON Nile', { saleOpen: false })], ...extra } = {}) => ({ projectId: id, maxFractions: '10000', reservedBlocks: '8000', saleable: '2000', sold: '8', pendingReservations: '0', available: '1992', issuedOnChains: '8', chains, phases, ...extra });
/** The same sale once `sold` of its 2,000 shares are gone. Every count of the answer moves along: one that contradicts itself is not shown. */
const after = sold => ({ sold: `${sold}`, available: `${2000 - sold}`, issuedOnChains: `${sold}`, phases: [phase({ sold: `${sold}`, available: `${2000 - sold}` })] });
/** Confirmed revenue: `funded` USDT on the last day, half of it claimed. */
const revenue = (id, funded = 8, extra = {}) => {
  const micros = n => String(Math.round(n * 1e6));
  return {
    projectId: id, fresh: true, complete: true, readAt: '2026-12-25T11:59:00Z', paymentsTruncated: false, chains: [{ chainId: 97, fundedUsdtMicros: micros(funded) }],
    totals: { fundedUsdtMicros: micros(funded), claimedUsdtMicros: micros(funded / 2), unclaimedUsdtMicros: micros(funded / 2), last30DaysUsdtMicros: micros(funded), todayUsdtMicros: micros(funded), monthUsdtMicros: micros(funded) },
    days: Array.from({ length: 30 }, (_, i) => ({ date: new Date(Date.parse('2026-11-26T00:00:00Z') + i * 86400000).toISOString().slice(0, 10), usdtMicros: i === 29 ? micros(funded) : '0' })),
    payments: funded ? [{ chainId: 97, network: 'net-97', name: 'BNB Smart Chain Testnet', txHash: `0x${'1'.repeat(64)}`, explorerUrl: 'https://explorer.example/tx', block: '9', at: '2026-12-25T08:00:00Z', usdtMicros: micros(funded) }] : [], ...extra,
  };
};
const lib = clientRenderer().load;
const row = (record, chain = null, money = null) => lib('src/lib/platform/landing-data.ts').verifiedLandingProject(record, chain, money, now);
const idos = (extra = {}, chain = {}, money = 8) => row(project(A, 'IDOS', extra), supply(A, chain), revenue(A, money));
/** A smaller, more expensive project: 1,000 shares of 3,000 USDT, 200 of them on sale. */
const infra = (extra = {}, chain = {}, money = 4) => row(project(B, 'INFRA Global', { maxFractions: '1000', ...extra }), supply(B, { maxFractions: '1000', reservedBlocks: '800', saleable: '200', sold: '0', available: '200', phases: [phase({ blocks: '200', sold: '0', available: '200', priceUsdtMicros: '3000000000' })], ...chain }), revenue(B, money));

// ---------- The page around one section ----------
let landing, watchers = [], sizes = [], engines = [], noEngine = false, time = 0;
class IntersectionObserver { constructor(seen) { this.seen = seen; this.nodes = []; watchers.push(this); } observe(node) { this.nodes.push(node); } disconnect() { this.nodes = []; } }
class ResizeObserver { constructor(changed) { this.changed = changed; this.nodes = []; sizes.push(this); } observe(node) { this.nodes.push(node); } disconnect() { this.nodes = []; } }
const createSculpture = (canvas, options) => {
  if (noEngine) throw new Error('No WebGL');
  const engine = { canvas, options, calls: [], resize() { this.calls.push(['resize']); }, scroll(p, jump) { this.calls.push(['scroll', p, !!jump]); }, show(on) { this.calls.push(['show', on]); }, destroy() { this.calls.push(['destroy']); } };
  engines.push(engine);
  return engine;
};
const globals = { IntersectionObserver, ResizeObserver, requestAnimationFrame: run => setTimeout(run), cancelAnimationFrame: clearTimeout, navigator: window.navigator, performance: { now: () => time } };
const { load } = clientRenderer({ './LandingData': { useLanding: () => landing }, './engine': { __esModule: true, createSculpture } }, {}, {}, globals);
const { SiteProvider, useSite } = load('src/components/site/SiteProvider.tsx');
const part = (file, name) => el(load(`src/components/site/${file}.tsx`)[name]);
const PAGE = [['Chrome', 'Chrome'], ['hero/Hero', 'Hero'], ['sections/Products', 'Products'], ['sections/Ownership', 'Ownership'], ['sections/Revenue', 'Revenue'], ['sections/Calculator', 'Calculator'], ['sections/Closing', 'HowItWorks'], ['sections/Closing', 'Questions'], ['sections/Closing', 'Account']];

afterEach(() => { cleanup(); media.clear(); motion.clear(); watchers = []; sizes = []; engines = []; noEngine = false; time = 0; });

function site(rows, parts, { signIn, ...state } = {}) {
  let shared;
  const Probe = () => { shared = useSite(); return null; };
  landing = { projects: rows, fetchedAt: rows ? now : null, loading: false, retry() {}, ...state };
  const draw = () => el(SiteProvider, { signIn }, el(Probe), ...parts.map(([file, name], i) => el('div', { key: i }, part(file, name))));
  const view = render(draw());
  return {
    view, get shared() { return shared; },
    do: action => act(() => action(shared)),
    refresh(rows, next = {}) { landing = { ...landing, projects: rows, fetchedAt: rows ? now : null, ...next }; view.rerender(draw()); },
    // The newest sheet: the one before it needs a moment to slide out.
    sheet: () => [...view.container.querySelectorAll('dialog')].findLast(dialog => dialog.open) ?? null,
    at: id => view.container.querySelector(`#${id}`),
  };
}
const fact = (node, name) => { const term = [...node.querySelectorAll('dt')].find(dt => text(dt) === name); return term ? text(term.nextElementSibling) : null; };
const title = sheet => sheet && text(sheet.querySelector('h2'));
/** The buttons a visitor can reach. Looking them up by role takes minutes on a page with thousands of drawn block sides. */
const buttons = (node, words) => [...node.querySelectorAll('button')].filter(button => words.test(text(button)) && !button.closest('dialog:not([open]), [inert]'));

// ---------- Live figures and their age ----------
/** The real data provider with a swappable answer and hand-driven timers. */
function live(props, answer = {}) {
  let snapshot = { data: undefined, error: undefined, isLoading: true, mutate() {}, ...answer }, asked;
  const timers = new Map(); let key = 0;
  const { LandingData, useLanding } = clientRenderer({ swr: { __esModule: true, default: (...args) => { asked = args; return snapshot; } } }, {}, { setTimeout(run, ms) { timers.set(++key, { run, ms }); return key; }, clearTimeout(id) { timers.delete(id); } }).load('src/components/site/LandingData.tsx');
  const Read = () => { const { projects, loading } = useLanding(); return el('p', null, `${projects?.map(p => `${p.project.title} ${p.chain?.totalSupply ?? '—'}`).join() ?? 'unknown'}${loading ? ', loading' : ''}`); };
  const draw = () => el(LandingData, props, el(Read));
  const view = render(draw());
  return { read: () => view.container.textContent, answer(next) { snapshot = { ...snapshot, isLoading: false, ...next }; view.rerender(draw()); }, timers, pass: () => act(() => { for (const [id, { run }] of [...timers]) { timers.delete(id); run(); } }), get asked() { return asked; } };
}

test('the first answer replaces the cards the server drew, and an empty answer never brings them back', () => {
  const at = Date.now(), page = live({ initialCatalogue: { projects: [project(A, 'IDOS')], fetchedAt: at } });
  assert.equal(page.read(), 'IDOS —'); // published text at once, without a figure
  page.answer({ data: { projects: [idos()], fetchedAt: at + 1 } }); assert.equal(page.read(), 'IDOS 8');
  page.answer({ data: { projects: [], fetchedAt: at + 2 } }); assert.equal(page.read(), '');
  page.answer({ error: new Error('Do not show upstream details') }); assert.equal(page.read(), 'unknown');
});

test('figures are never older than two minutes, with or without a new answer', () => {
  const at = Date.now(), page = live({}, { isLoading: false, data: { projects: [idos()], fetchedAt: at - 30000 } });
  const [{ ms }] = page.timers.values(); assert.ok(ms > 85000 && ms <= 90000, `${ms} ms left for an answer that is 30 seconds old`);
  assert.equal(page.read(), 'IDOS 8'); page.pass(); assert.equal(page.read(), 'unknown');
  page.answer({ data: { projects: [idos()], fetchedAt: Date.now() + 1 } }); assert.equal(page.read(), 'IDOS 8');
  // One failed refresh is enough: figures that could not be confirmed again are taken away.
  page.answer({ error: new Error('down') }); assert.equal(page.read(), 'unknown');
  const [, , options] = page.asked; assert.equal(options.refreshInterval, 60000); assert.equal(options.shouldRetryOnError, false);
});

test('when only the browser cannot reach the platform, the server\'s answer stays until it is too old', () => {
  const at = Date.now(), items = [{ project: project(A, 'IDOS'), chain: supply(A), revenue: null }];
  const page = live({ initialSnapshot: { items, fetchedAt: at } }); assert.equal(page.read(), 'IDOS 8');
  page.answer({ error: new Error('offline') }); assert.equal(page.read(), 'IDOS 8');
  page.pass(); assert.equal(page.read(), 'unknown');
});

test('the server\'s answer is checked like any other: a bad record shows nothing at all', () => {
  const good = { project: project(A, 'IDOS'), chain: supply(A), revenue: null };
  for (const [why, items] of Object.entries({ draft: [{ ...good, project: project(A, 'IDOS', { status: 'DRAFT' }) }], twice: [good, good], 'broken files': [{ ...good, project: project(A, 'IDOS', { media: [null] }) }] })) { assert.equal(live({ initialSnapshot: { items, fetchedAt: Date.now() } }).read(), 'unknown, loading', why); cleanup(); }
  assert.equal(live({ initialCatalogue: { projects: [project(A, 'IDOS', { status: 'DRAFT' })], fetchedAt: Date.now() } }).read(), 'unknown, loading');
});

// ---------- One product and one amount for the whole page ----------
test('the amount starts small, stays inside what is on sale and is remembered for each product', () => {
  const s = site([idos(), infra()], []);
  assert.equal(s.shared.product.name, 'IDOS'); assert.equal(s.shared.shares, 4);
  s.do(({ setShares }) => setShares(5000)); assert.equal(s.shared.shares, 1992);
  s.do(({ choose }) => choose(B)); assert.equal(s.shared.shares, 1); // one share costs 3,000 USDT
  s.do(({ setShares }) => setShares(0)); assert.equal(s.shared.shares, 1);
  s.do(({ choose }) => choose(A)); assert.equal(s.shared.shares, 1992);
  s.refresh([idos({}, after(1990)), infra()]); assert.equal(s.shared.shares, 10); // sold meanwhile
  s.refresh([idos({ minBlocks: 5 }), infra()]); s.do(({ setShares }) => setShares(2)); assert.equal(s.shared.shares, 5);
});

test('the opening story keeps its product for the whole visit, and waits for the sales before it settles on one', () => {
  const soon = infra({ listingStatus: 'COMING_SOON', displayOrder: 1 });
  const s = site([soon, row(project(A, 'IDOS', { displayOrder: 2 }))], []);
  assert.equal(s.shared.lead.name, 'INFRA Global'); // the first one for now: whether IDOS is open is not known yet
  s.refresh([soon, idos({ displayOrder: 2 })]); assert.equal(s.shared.lead.name, 'IDOS');
  s.refresh([infra({ displayOrder: 1 }), idos({ displayOrder: 2 }, { phases: [phase({ status: 'PAUSED' })] })]); assert.equal(s.shared.lead.name, 'IDOS');
});

test('when the figures run out names and texts stay, every figure goes and nothing can be bought', () => {
  const s = site([idos(), infra()], PAGE.filter(([, name]) => name !== 'Hero'));
  s.refresh(null);
  assert.equal(s.shared.stale, true); assert.deepEqual([...s.shared.products].map(p => [p.name, p.open, p.price, p.revenue, p.issued]), [['IDOS', false, null, null, null], ['INFRA Global', false, null, null, null]]);
  assert.ok(s.shared.products.every(p => p.networks.every(n => !n.open && n.funded === null)));
  assert.deepEqual(buttons(s.view.container, /^Invest|^Buy/), []);
  s.refresh([idos(), infra()]); assert.equal(s.shared.stale, false); assert.ok(buttons(s.view.container, /^Invest/).length > 3);
});

test('a page that was left comes back without a sheet over it', () => {
  landing = { projects: [idos()], fetchedAt: now, loading: false, retry() {} };
  let shared; const Probe = () => { shared = useSite(); return null; };
  const draw = mode => el(React.Activity, { mode }, el(SiteProvider, null, el(Probe)));
  const view = render(draw('visible')), sheets = () => [...view.container.querySelectorAll('dialog')].filter(dialog => dialog.open).length;
  act(() => shared.open('invest')); assert.equal(sheets(), 1);
  view.rerender(draw('hidden')); view.rerender(draw('visible')); assert.equal(sheets(), 0); assert.equal(document.documentElement.dataset.sheet, undefined);
});

// ---------- Header and dock ----------
test('the header and the dock lead to the same four places and mark the one you are looking at', () => {
  const s = site([idos()], [['Chrome', 'Chrome'], ['sections/Calculator', 'Calculator'], ['sections/Revenue', 'Revenue']]);
  const [header, dock] = s.view.getAllByRole('navigation', { name: 'Main' });
  for (const nav of [header, dock]) assert.deepEqual(within(nav).getAllByRole('link').map(a => [text(a), a.getAttribute('href')]), [['Explore', '#explore'], ['Revenue', '#revenue'], ['Calculate', '#calculate'], ['Account', '#account']]);
  const marked = nav => within(nav).getAllByRole('link').filter(a => a.getAttribute('aria-current')).map(text);
  const look = id => act(() => watchers.find(w => w.nodes.includes(s.at(id))).seen([{ isIntersecting: true, target: s.at(id) }]));
  assert.deepEqual([marked(header), marked(dock)], [[], ['Explore']]); // at the very top only the dock has a place
  look('calculate'); assert.deepEqual([marked(header), marked(dock)], [['Calculate'], ['Calculate']]);
  look('revenue'); assert.deepEqual([marked(header), marked(dock)], [['Revenue'], ['Revenue']]);
});

test('the invest row follows what the visitor looks at, and is out of reach while it is hidden', () => {
  const s = site([idos()], [['Chrome', 'Chrome'], ['sections/Products', 'Products'], ['sections/Calculator', 'Calculator']]);
  const dock = s.view.container.querySelector('.dock'), row = dock.querySelector('.dock__offer');
  const look = id => act(() => watchers.find(w => w.nodes.length > 1).seen([{ isIntersecting: true, target: s.at(id) }]));
  assert.equal(dock.dataset.offer, undefined); assert.ok(row.hasAttribute('inert'));
  look('explore'); assert.equal(text(row.querySelector('p')), 'IDOS25 USDT per share'); assert.ok(!row.hasAttribute('inert')); assert.equal(dock.dataset.offer, '');
  look('calculate'); s.do(({ setShares }) => setShares(12)); assert.equal(text(row.querySelector('p')), 'IDOS12 shares for 300 USDT');
  fireEvent.click(within(row).getByRole('button', { name: 'Invest' })); assert.equal(title(s.sheet()), 'Choose your shares'); assert.equal(text(s.sheet().querySelector('.order__total')), '300 USDT');
  s.refresh([idos({}, { phases: [phase({ status: 'PAUSED' })] })]); assert.equal(dock.dataset.offer, undefined); assert.ok(row.hasAttribute('inert'));
  assert.deepEqual(buttons(s.view.container, /^Invest$/), []); assert.equal(s.view.container.querySelector('.top__invest').getAttribute('href'), '/#explore');
});

test('Sign in opens a sheet, and is a real link for new tabs and for a page that is still loading', () => {
  const s = site([idos()], [['Chrome', 'Chrome']]), link = s.view.getByRole('link', { name: 'Sign in' });
  assert.equal(link.getAttribute('href'), '/invest');
  let left = 0; const leave = event => { if (!event.defaultPrevented) left++; event.preventDefault(); };
  window.addEventListener('click', leave);
  fireEvent.click(link, { metaKey: true }); assert.equal(left, 1); assert.equal(s.sheet(), null);
  fireEvent.click(link); window.removeEventListener('click', leave); assert.equal(left, 1); assert.equal(title(s.sheet()), 'Sign in with reID');
});

// ---------- Hero ----------
/** Scrolls the story to a place between 0 and 1. The hero is 8 screens tall and the picture stays for 7 of them. */
function scrollHero(s, p) {
  const hero = s.at('top'), stage = hero.querySelector('.hero__stage');
  Object.defineProperty(stage, 'offsetHeight', { value: 800, configurable: true }); hero.getBoundingClientRect = () => ({ top: -p * 5600, height: 6400 });
  fireEvent.scroll(window);
}
const hero = async rows => { const s = site(rows, [['hero/Hero', 'Hero']]); await act(async () => { await new Promise(done => setTimeout(done, 5)); }); return s; };
const middle = [0, 0.14, 0.26, 0.39, 0.51, 0.66, 0.8, 1];

test('the story has eight stops in order, each held still for a stretch of scroll, with nothing shown in between', () => {
  assert.deepEqual(middle.map(stepAt), [...STEPS]); assert.deepEqual(middle.map(stopAt), [0, 1, 2, 3, 4, 5, 6, 7]);
  let last = -1; for (let p = 0; p <= 1; p += 0.001) { const stop = stopAt(p); assert.ok(stop >= last, `goes back at ${p}`); last = stop; }
  for (const p of [0.065, 0.2, 0.325, 0.45, 0.585, 0.73, 0.88]) assert.equal(stepAt(p), 'between', `${p}`);
  assert.equal(STEPS.length, SCENES.length + 4);
});

test('scrolling shows one caption at a time, and hidden buttons cannot be reached with the keyboard', async () => {
  const s = await hero([idos()]), rest = s.at('top').querySelector('.hero__rest');
  const captions = [...s.at('top').querySelectorAll('.hero__caption')], on = () => [rest, ...captions].findIndex(node => node.classList.contains('is-on'));
  const button = () => s.view.container.querySelector('.hero__caption button');
  middle.forEach((p, i) => {
    scrollHero(s, p); assert.equal(on(), i, `stop ${i}`); assert.equal([rest, ...captions].filter(node => node.classList.contains('is-on')).length, 1);
    assert.equal(rest.hasAttribute('inert'), i !== 0); assert.equal(button().closest('.hero__caption').hasAttribute('inert'), i !== 7);
    assert.deepEqual(captions.slice(0, -1).map(node => node.getAttribute('aria-hidden')), captions.slice(0, -1).map((_, n) => String(n + 1 !== i)));
  });
  assert.equal(document.documentElement.dataset.tone, 'canvas'); scrollHero(s, 0); assert.equal(document.documentElement.dataset.tone, 'blue');
  scrollHero(s, 1); fireEvent.click(button()); assert.equal(title(s.sheet()), 'Choose your shares');
});

test('the story only says what the platform has confirmed about its product', async () => {
  const caption = (s, name) => text(s.at('top').querySelectorAll('.hero__caption')[STEPS.indexOf(name) - 1]);
  let s = await hero([idos()]);
  assert.equal(caption(s, 'sale'), '20 blocks are for investors.The other 80 blocks of IDOS are reserved. They can’t be bought.');
  assert.match(caption(s, 'one'), /Each block of IDOS holds 100 shares\. One share is 0\.01% of the product and costs 25 USDT\./); assert.deepEqual({ ...engines[0].options, layout: 0, ground: 0 }, { layout: 0, ground: 0, sale: 20, sharesPerBlock: 100 }); cleanup();
  s = await hero([idos({}, { reservedBlocks: '0', saleable: '10000', available: '9992' })]); assert.match(caption(s, 'sale'), /^All 100 blocks are for investors\.None of IDOS is held back\.$/); cleanup();
  s = await hero([row(project(A, 'IDOS', { maxFractions: '1050' }), supply(A, { maxFractions: '1050', reservedBlocks: '0', saleable: '1050', available: '1042', phases: [phase({ blocks: '1050', available: '1042' })] }))]); assert.match(caption(s, 'one'), /holds about 11 shares\./); cleanup();
  s = await hero([idos(), infra()]); s.refresh([infra()]); await act(async () => { await new Promise(done => setTimeout(done, 5)); }); // withdrawn in the middle of a visit
  assert.doesNotMatch(text(s.at('top')), /IDOS/); assert.match(caption(s, 'one'), /Each block of INFRA Global holds 10 shares\. One share is 0\.1% of the product and costs 3,000 USDT\./); assert.deepEqual(engines.at(-2).calls.at(-1), ['destroy']); assert.equal(engines.at(-1).options.sharesPerBlock, 10); cleanup();
  for (const rows of [null, [], [row(project(A, 'IDOS'))]]) { // nothing is known yet: no number and no block painted for sale
    s = await hero(rows); assert.doesNotMatch(caption(s, 'sale') + caption(s, 'one'), /\d/); assert.equal(engines.at(-1).options.sale, 0); assert.equal(s.at('top').querySelector('.hero__caption a').getAttribute('href'), '#explore'); cleanup();
  }
});

test('reduced motion gets the headline, both links and a drawn picture, without a scroll story or a running engine', async () => {
  media.add('reduced-motion');
  const s = await hero([idos()]), top = s.at('top');
  assert.equal(engines.length, 0); assert.equal(top.querySelector('canvas'), null); assert.ok(top.classList.contains('hero--flat')); assert.equal(watchers.length + sizes.length, 0);
  assert.equal(text(s.view.getByRole('heading', { level: 1 })), 'Own a piece of what’s next.');
  for (const [name, href] of [['Explore opportunities', '#explore'], ['See how it works', '#how']]) { const link = s.view.getByRole('link', { name }); assert.equal(link.getAttribute('href'), href); assert.equal(link.closest('[inert]'), null); }
  assert.ok(s.view.getByRole('img', { name: '20 of 100 blocks of IDOS are for investors' }));
  scrollHero(s, 0.66); assert.ok(top.querySelector('.hero__rest').classList.contains('is-on')); assert.equal(document.documentElement.dataset.tone, undefined);
});

test('switching to reduced motion halfway through the story brings the headline and its links back', async () => {
  const s = await hero([idos()]), rest = s.at('top').querySelector('.hero__rest');
  scrollHero(s, 0.66); assert.ok(rest.hasAttribute('inert'));
  reduceMotion(true);
  assert.ok(!rest.hasAttribute('inert')); assert.ok(rest.classList.contains('is-on')); assert.equal(s.at('top').querySelectorAll('.hero__caption.is-on').length, 0);
  assert.deepEqual(engines[0].calls.at(-1), ['destroy']); assert.equal(document.documentElement.dataset.tone, undefined);
  reduceMotion(false); await act(async () => { await new Promise(done => setTimeout(done, 5)); }); assert.equal(engines.length, 2);
});

test('without WebGL the drawn picture takes over', async () => {
  noEngine = true; const s = await hero([idos()]);
  assert.ok(s.at('top').classList.contains('hero--flat')); assert.equal(s.at('top').querySelector('canvas'), null); assert.ok(!s.at('top').querySelector('.hero__rest').hasAttribute('inert'));
});

test('the engine rests while the hero is off screen, and leaving the page cleans everything up', async () => {
  const s = await hero([idos()]), [engine] = engines, view = watchers.at(-1);
  act(() => view.seen([{ isIntersecting: true }])); act(() => view.seen([{ isIntersecting: false }])); assert.deepEqual(engine.calls.slice(-2), [['show', true], ['show', false]]);
  scrollHero(s, 0.5); s.view.unmount(); const calls = engine.calls.length;
  assert.deepEqual(engine.calls.at(-1), ['destroy']); fireEvent.scroll(window); assert.equal(engine.calls.length, calls);
  assert.ok([...watchers, ...sizes].every(observer => !observer.nodes.length)); assert.equal(document.documentElement.dataset.tone, undefined); assert.equal(motion.size, 0);
});

test('the sculpture stands beside the words on a wide screen or a phone held sideways, and between them on an upright phone, and a turned screen only measures again', async () => {
  const s = await hero([idos()]), [engine] = engines, [stage, slot, captions] = ['stage', 'slot', 'captions'].map(name => s.at('top').querySelector(`.hero__${name}`));
  const size = (node, of) => { for (const [key, value] of Object.entries(of)) Object.defineProperty(node, key, { value, configurable: true }); };
  scrollHero(s, 0.39);
  for (const [w, h] of [[1440, 900], [390, 844], [820, 1180], [900, 700], [320, 640]]) {
    size(stage, { offsetWidth: w, offsetHeight: h }); size(slot, { offsetTop: 280, offsetHeight: h - 520 }); size(captions, { offsetTop: h - 210 });
    act(() => sizes.at(-1).changed()); const name = `${w} x ${h}`, places = engine.options.layout();
    assert.deepEqual([places.w, places.h], [w, h]); assert.deepEqual(engine.calls.at(-2), ['resize'], name);
    for (const [part, { x, y, w: width, h: height }] of Object.entries({ rest: places.rest, figure: places.figure })) {
      assert.ok(width > 0 && height > 0 && x >= 20 && y > 0 && x + width <= w - 20 && y + height <= h, `${name}: ${part} leaves the screen`);
      if (w >= 900) assert.ok(x >= w * 0.45, `${name}: ${part} covers the words beside it`);
      else assert.ok(part === 'rest' ? y >= 280 && y + height <= h - 240 : y >= 60 && y + height <= h - 210, `${name}: ${part} covers the words around it`);
    }
  }
  // Held sideways, the page keeps a place beside the words. The sculpture fills it, and the room above once the header has gone.
  for (const [w, h] of [[844, 390], [667, 331], [568, 320]]) {
    const x = Math.round(w * 0.57), width = w - x - 20; size(stage, { offsetWidth: w, offsetHeight: h }); size(slot, { offsetLeft: x, offsetTop: 64, offsetWidth: width, offsetHeight: h - 150 }); size(captions, { offsetTop: 24 });
    act(() => sizes.at(-1).changed()); assert.deepEqual(structuredClone(engine.options.layout()), { w, h, rest: { x, y: 64, w: width, h: h - 150 }, figure: { x, y: 16, w: width, h: h - 102 } }, `${w} x ${h}`);
  }
  assert.equal(engines.length, 1); assert.ok([...s.at('top').querySelectorAll('.hero__caption')][2].classList.contains('is-on')); // still at the same stop of the story
});

/** The real engine, on a graphics card that only remembers what it was asked to draw. */
async function sculpture({ sale = 20, sharesPerBlock = 100 } = {}) {
  const card = { drawn: 0, gone: false }, frames = new Map(), timers = new Map(), three = await import('three'); let key = 0, ms = 0;
  class WebGLRenderer { shadowMap = {}; setPixelRatio(ratio) { card.ratio = ratio; } setSize(...size) { card.size = size.slice(0, 2); } render(scene, camera) { card.drawn++; Object.assign(card, { scene, camera }); } dispose() { card.gone = true; } }
  class PMREMGenerator { fromScene() { return { texture: { dispose() {} } }; } dispose() {} }
  const { createSculpture } = clientRenderer({
    three: { ...three, WebGLRenderer, PMREMGenerator }, 'three/examples/jsm/environments/RoomEnvironment.js': { RoomEnvironment: class { dispose() {} } },
    'three/examples/jsm/geometries/RoundedBoxGeometry.js': await import('three/examples/jsm/geometries/RoundedBoxGeometry.js'),
  }, {}, {}, { innerWidth: 1440, devicePixelRatio: 3, performance: { now: () => ms }, requestAnimationFrame: run => { frames.set(++key, run); return key; }, cancelAnimationFrame: id => frames.delete(id), setInterval: run => { timers.set(++key, run); return key; }, clearInterval: id => timers.delete(id) }).load('src/components/site/hero/engine.ts');
  const canvas = document.createElement('canvas'), ground = document.createElement('div'), slot = { x: 600, y: 120, w: 700, h: 600 };
  const engine = createSculpture(canvas, { layout: () => ({ w: 1440, h: 900, rest: slot, figure: slot }), ground, sale, sharesPerBlock });
  /** Lets time pass, picture by picture, until nothing moves any more. */
  const run = (most = 600) => { let n = 0; for (; frames.size && n < most; n++) { ms += 16; const due = [...frames.values()]; frames.clear(); for (const paint of due) paint(ms); } return n; };
  const blocks = () => { const mesh = card.scene.getObjectsByProperty('isInstancedMesh', true).find(item => item.count === 100), at = new three.Matrix4(), color = new three.Color(); return Array.from({ length: 100 }, (_, i) => { mesh.getMatrixAt(i, at); mesh.getColorAt(i, color); return { at: [12, 13, 14].map(n => at.elements[n]), blue: color.b - color.r > 0.5 }; }); };
  return { engine, card, frames, timers, canvas, ground, run, blocks };
}

test('the engine draws only while something moves on a visible page, never twice at once, and lets go of everything', async () => {
  const { engine, card, frames, timers, canvas, run } = await sculpture();
  assert.equal(frames.size + card.drawn, 0); assert.deepEqual([card.size, card.ratio], [[1440, 900], 2]); // sharp enough, and not more than that
  engine.scroll(0, true); engine.show(true); engine.scroll(0.1); engine.resize(); engine.scroll(0); assert.equal(frames.size, 1);
  const first = run(); assert.ok(first > 60 && first < 300, `${first} pictures until the blocks have landed`); assert.equal(frames.size, 0);
  engine.scroll(0.5); assert.equal(frames.size, 1); run(20); assert.equal(frames.size, 1); engine.show(false); assert.ok(run() <= 1); // out of sight in the middle of a move
  const drawn = card.drawn; for (const wake of [() => engine.scroll(0.7), () => engine.resize(), () => { for (const pass of [...timers.values()]) pass(); }]) { wake(); assert.equal(frames.size, 0); }
  assert.equal(card.drawn, drawn); engine.show(true); assert.equal(frames.size, 1); assert.ok(run() < 600);
  // At rest at the top the blocks take one breath, but not in a tab that nobody looks at. They do not go on by themselves, and start again only for a new visit to the top.
  engine.scroll(0); run(); const breathe = hidden => { Object.defineProperty(document, 'hidden', { value: hidden, configurable: true }); for (const pass of [...timers.values()]) pass(); delete document.hidden; return frames.size; };
  assert.equal(breathe(true), 0); assert.equal(breathe(false), 1); assert.ok(run() < 600); assert.equal(breathe(false), 0);
  engine.scroll(0.5); run(); assert.equal(breathe(false), 0); engine.scroll(0); run(); assert.equal(breathe(false), 1); assert.ok(run() < 600);
  engine.scroll(1); engine.destroy(); assert.deepEqual([frames.size, timers.size, card.gone], [0, 0, true]);
  canvas.dispatchEvent(new window.PointerEvent('pointermove', { clientX: 700, clientY: 400 })); engine.scroll(0); assert.equal(frames.size, 0);
});

test('every stop of the 3D story is built from all 100 blocks, and exactly those on sale turn blue and move out', async () => {
  for (const [sale, sharesPerBlock] of [[20, 100], [0, 1], [1, 11], [100, 5000]]) {
    const { engine, card, blocks, ground, run } = await sculpture({ sale, sharesPerBlock }), name = `${sale} on sale, ${sharesPerBlock} shares in a block`; engine.show(true);
    const places = middle.map((p, stop) => {
      engine.scroll(p, true); run(); const all = blocks();
      assert.ok(all.every(({ at }) => at.every(Number.isFinite)) && [card.camera.left, card.camera.right, card.camera.top, card.camera.bottom].every(Number.isFinite), `${name}, stop ${stop}`);
      if (stop < 7) assert.equal(new Set(all.map(({ at }) => at.map(n => n.toFixed(1)).join())).size, 100, `${name}, stop ${stop}: two blocks in one place`);
      assert.equal(all.filter(({ blue }) => blue).length, stop < 6 ? 0 : sale, `${name}, stop ${stop}`);
      return all;
    });
    assert.equal(places[6].filter(({ at }, i) => Math.abs(at[0] - places[5][i].at[0]) > 1).length, sale, name);
    assert.equal(ground.style.clipPath, 'inset(50%)', name);
    engine.destroy();
  }
});

// ---------- Calculator ----------
test('the calculator multiplies the confirmed price, never offers more than is free and hands the same amount to the order', () => {
  const s = site([idos(), infra()], [['sections/Calculator', 'Calculator']]), section = s.at('calculate'), total = () => text(section.querySelector('.calc__total'));
  assert.equal(total(), '100 USDT'); assert.equal(fact(section, 'Your part of IDOS'), '0.04%'); assert.equal(fact(section, 'Price per share'), '25 USDT'); assert.equal(fact(section, 'Funded in the last 30 days'), '$8.00');
  assert.deepEqual([...section.querySelectorAll('.chips button')].map(text), ['1', '10', '100', '500', 'Max']);
  fireEvent.click(within(section).getByRole('button', { name: '10' })); assert.equal(total(), '250 USDT');
  fireEvent.click(within(section).getByRole('button', { name: 'Max' })); assert.equal(total(), '49,800 USDT'); assert.equal(within(section).getByRole('button', { name: 'One share more' }).disabled, true);
  fireEvent.click(within(section).getByRole('button', { name: 'Invest 49,800 USDT' })); assert.equal(text(s.sheet().querySelector('.order__total')), '49,800 USDT');
  s.refresh([idos({}, after(1997)), infra()]); assert.equal(total(), '75 USDT'); // others bought in the meantime
  fireEvent.click(within(section).getByRole('radio', { name: 'INFRA Global' })); assert.equal(total(), '3,000 USDT'); assert.equal(fact(section, 'Your part of INFRA Global'), '0.1%');
  assert.match(text(section), /New shares earn only from future deposits, and no returns are guaranteed\./);
});

test('a product without a price says why, and keeps the way back to the others', () => {
  const none = (rows, state) => { const s = site(rows, [['sections/Calculator', 'Calculator']], state), words = text(s.view.getByRole('status')); assert.equal(s.at('calculate').querySelector('button'), null); cleanup(); return words; };
  const s = site([idos(), infra({ listingStatus: 'COMING_SOON' }, { phases: [] })], [['sections/Calculator', 'Calculator']]);
  s.do(({ choose }) => choose(B)); assert.equal(text(s.view.getByRole('status')), 'INFRA Global has no price yet. It is coming soon.');
  fireEvent.click(s.view.getByRole('radio', { name: 'IDOS' })); assert.equal(text(s.at('calculate').querySelector('.calc__total')), '100 USDT'); cleanup();
  assert.equal(none([idos({}, { phases: [phase({ status: 'CLOSED' })] })]), 'Sales closed. IDOS has no price right now.');
  assert.equal(none(null, { loading: true }), 'Reading the current prices.'); assert.equal(none([]), 'Prices appear here when the first product launches.');
  for (const rows of [null, [row(project(A, 'IDOS'))]]) assert.equal(none(rows), 'The current prices could not be read. Try again in a moment.');
});

test('while a known price is not for sale the calculator still counts, and says that it cannot be bought', () => {
  const s = site([idos({}, { chains: [network(97, 'BNB Smart Chain Testnet', { saleOpen: false })] })], [['sections/Calculator', 'Calculator']]), section = s.at('calculate');
  assert.equal(text(section.querySelector('.calc__total')), '100 USDT'); assert.equal(within(section).queryByRole('button', { name: /^Invest/ }), null); assert.match(text(section), /Sales closed\. IDOS can’t be bought right now\./);
});

test('the ruler is a slider for the keyboard and a native scroll for the thumb', () => {
  const s = site([idos()], [['sections/Calculator', 'Calculator']]), ruler = s.view.getByRole('slider', { name: 'Shares of IDOS' }), value = () => Number(ruler.getAttribute('aria-valuenow'));
  assert.deepEqual(['aria-valuemin', 'aria-valuemax', 'aria-valuetext', 'tabindex'].map(name => ruler.getAttribute(name)), ['1', '1992', '4 shares, 0.04% of IDOS', '0']);
  for (const [key, to] of [['ArrowRight', 5], ['ArrowUp', 6], ['ArrowLeft', 5], ['PageUp', 15], ['PageDown', 5], ['PageDown', 1], ['End', 1992], ['ArrowRight', 1992], ['Home', 1]]) { fireEvent.keyDown(ruler, { key }); assert.equal(value(), to, key); }
  assert.equal(fireEvent.keyDown(ruler, { key: 'Tab' }), true); // Tab leaves the ruler
  time = 1000; ruler.scrollLeft = 246; fireEvent.scroll(ruler); assert.equal(value(), 26); // one tick is 10 px
  assert.equal(ruler.scrollLeft, 246); // it never writes to a ruler that is still moving
  time = 5000; s.do(({ setShares }) => setShares(100)); assert.equal(ruler.scrollLeft, 990); fireEvent.scroll(ruler); assert.equal(value(), 100); // moved by the page, so nothing to report
});

test('a ruler for a very large sale stays short enough to scroll, and still reaches the last share', () => {
  const { Ruler } = load('src/components/site/sections/Calculator.tsx'), seen = [];
  const view = render(el(Ruler, { value: 1, min: 1, max: 1000000, label: 'Shares', text: '', onChange: n => seen.push(n) })), ruler = view.getByRole('slider');
  const length = Number.parseInt(ruler.querySelector('.ruler__ticks').style.getPropertyValue('--len')); assert.ok(length <= 50001, `${length}px`);
  time = 1000; ruler.scrollLeft = length; fireEvent.scroll(ruler); assert.deepEqual(seen, [1000000]);
});

test('a project that does not split evenly into 100 blocks says about how many shares one holds', () => {
  const words = rows => { const s = site(rows, [['sections/Calculator', 'Calculator']]), caption = text(s.view.container.querySelector('figcaption')); cleanup(); return caption; };
  assert.equal(words([idos()]), 'A close look at one block: 1% of IDOS, or 100 shares.');
  assert.equal(words([row(project(A, 'IDOS', { maxFractions: '1050' }), supply(A, { maxFractions: '1050', reservedBlocks: '0' }))]), 'A close look at one block: 1% of IDOS, or about 11 shares.');
});

// ---------- Revenue ----------
test('totals add up only when every product is known, and say so when they are not', () => {
  const s = site([idos(), infra()], [['sections/Revenue', 'Revenue']]), section = s.at('revenue'), figure = () => section.querySelector('.revenue__figure');
  assert.equal(text(figure()), '$12.00'); assert.equal(text(section.querySelector('.lead')), 'Confirmed revenue funded in the last 30 days.');
  assert.deepEqual(['Waiting to be claimed', 'Claimed by holders', 'Shares issued', 'BNB Smart Chain Testnet'].map(name => fact(section, name)), ['$6.00', '$6.00', '8', '$12.00']); assert.match(text(section), /Read from the platform on 25 Dec, 12:00 UTC\./);
  fireEvent.click(within(section).getByRole('radio', { name: 'INFRA Global' })); assert.equal(text(figure()), '$4.00');
  fireEvent.click(within(section).getByRole('radio', { name: 'All time' })); assert.equal(text(section.querySelector('.lead')), 'Confirmed revenue from 1 deposit.');
  s.refresh([idos(), row(project(B, 'INFRA Global', { maxFractions: '1000' }), supply(B, { maxFractions: '1000' }))]); fireEvent.click(within(section).getByRole('radio', { name: 'All' }));
  assert.equal(text(figure()), '—'); assert.equal(figure().getAttribute('aria-label'), 'Unavailable'); assert.match(text(section.querySelector('.lead')), /could not be read right now/); assert.ok(within(section).getByRole('img', { name: 'Daily revenue is unavailable' }));
});

test('no revenue, a quiet month, a product before its launch and a read in progress each have their own words', () => {
  const words = (rows, state, all) => { const s = site(rows, [['sections/Revenue', 'Revenue']], state), section = s.at('revenue'); if (all) fireEvent.click(within(section).getByRole('radio', { name: 'All time' })); const result = [text(section.querySelector('.revenue__figure')), text(section.querySelector('.lead'))]; cleanup(); return result; };
  assert.deepEqual(words([idos({}, {}, 0)]), ['$0.00', 'No revenue has been funded yet. The first confirmed deposit will appear here.']);
  const quiet = revenue(A, 8); quiet.totals.last30DaysUsdtMicros = quiet.totals.todayUsdtMicros = quiet.totals.monthUsdtMicros = '0'; quiet.days.at(-1).usdtMicros = '0';
  assert.deepEqual(words([row(project(A, 'IDOS'), supply(A), quiet)]), ['$0.00', 'No revenue was funded in the last 30 days.']);
  assert.deepEqual(words([idos({ listingStatus: 'COMING_SOON' })]), ['—', 'Revenue appears here when the first product launches.']);
  assert.deepEqual(words(null, { loading: true }), ['—', 'Reading confirmed revenue from the platform.']);
  // The daily picture agrees: it only says that a read failed once it has.
  const daily = (rows, state) => { const s = site(rows, [['sections/Revenue', 'Revenue']], state), result = text(s.at('revenue').querySelector('.days p')); cleanup(); return result; };
  assert.deepEqual([daily(null, { loading: true }), daily([idos({ listingStatus: 'COMING_SOON' })]), daily(null), daily([row(project(A, 'IDOS'))])], ['Each block will be one day of revenue.', 'Each block will be one day of revenue.', 'Daily revenue could not be read right now.', 'Daily revenue could not be read right now.']);
  // A product that has not launched does not hide the revenue of the others.
  assert.equal(words([idos(), row(project(B, 'INFRA Global', { listingStatus: 'COMING_SOON' }))])[0], '$8.00');
});

test('the daily picture shows only days that every product reports, and never a gap as a day without revenue', () => {
  const { dailyRevenue } = load('src/components/site/sections/Revenue.tsx');
  const reports = (...lists) => lists.map(days => ({ revenue: days && { days: days.map(([date, amount]) => ({ date, amount })) } }));
  const read = products => Array.from(dailyRevenue(products), day => [day.date, day.amount]);
  assert.deepEqual(read(reports([['2026-12-01', 1], ['2026-12-02', 2]], [['2026-12-02', 5], ['2026-12-03', 9]])), [['2026-12-02', 7]]);
  assert.equal(dailyRevenue(reports([['2026-12-01', 1]], null)), null); assert.equal(dailyRevenue([]), null);
  const long = Array.from({ length: 40 }, (_, i) => [new Date(Date.parse('2026-11-01') + i * 86400000).toISOString().slice(0, 10), i]); assert.deepEqual(read(reports(long)), long.slice(-30));
});

test('the best day is a stack of five, a small day still shows, and a day without revenue stays flat', () => {
  const { Days } = load('src/components/site/sections/Revenue.tsx');
  const drawn = amounts => { const view = render(el(Days, { days: amounts.map((amount, i) => ({ date: `2026-12-${String(i + 1).padStart(2, '0')}`, amount })) })), html = view.container.innerHTML, count = tone => view.container.querySelectorAll(`g.t-${tone}`).length, result = [count('char'), count('green')]; cleanup(); assert.doesNotMatch(html, /NaN|Infinity/); return result; };
  assert.deepEqual(drawn([0, 0, 0]), [3, 0]); assert.deepEqual(drawn([0, 50]), [1, 6]); // the plain block of a day lies under its stack
  assert.deepEqual(drawn([50, 0.01, 0]), [1, 6 + 2]); assert.deepEqual(drawn([50, 25, 10]), [0, 6 + 4 + 2]); assert.deepEqual(drawn([9e15, 9e15, 1]), [0, 6 + 6 + 2]);
});

test('tapping a day keeps its amount on screen after the finger is lifted', () => {
  const { Days } = load('src/components/site/sections/Revenue.tsx'), days = Array.from({ length: 14 }, (_, i) => ({ date: `2026-12-${String(i + 1).padStart(2, '0')}`, amount: i === 4 ? 50 : 0 }));
  const view = render(el(Days, { days })), box = view.container.querySelector('.days'), words = () => text(box.querySelector('p'));
  assert.ok(view.getByRole('img', { name: 'Daily confirmed deposits, highest $50.00' })); assert.equal(words(), 'Each block is one day, 1 Dec to 14 Dec');
  fireEvent.pointerDown(view.container.querySelector('g.t-green'), { pointerType: 'touch' }); assert.equal(words(), '5 Dec $50.00');
  fireEvent.pointerLeave(box, { pointerType: 'touch' }); assert.equal(words(), '5 Dec $50.00'); fireEvent.pointerLeave(box, { pointerType: 'mouse' }); assert.match(words(), /^Each block is one day/);
  view.rerender(el(Days, { days: days.map(day => ({ ...day, amount: 0 })) })); assert.ok(view.getByRole('img', { name: 'No confirmed deposits on any of the last 14 days' }));
});

test('every day with a deposit can also be read and reached without a pointer', () => {
  const { Days } = load('src/components/site/sections/Revenue.tsx'), days = Array.from({ length: 14 }, (_, i) => ({ date: `2026-12-${String(i + 1).padStart(2, '0')}`, amount: { 4: 50, 9: 0.004, 13: 1234.5 }[i] ?? 0 }));
  const view = render(el(Days, { days })), list = () => view.container.querySelector('details');
  assert.equal(text(list().querySelector('summary')), 'Days with a deposit');
  assert.deepEqual([...list().querySelectorAll('li')].map(li => [text(li.firstChild), text(li.lastChild)]), [['14 Dec', '$1,234.50'], ['10 Dec', '< $0.01'], ['5 Dec', '$50.00']]);
  for (const none of [null, days.map(day => ({ ...day, amount: 0 }))]) { view.rerender(el(Days, { days: none })); assert.equal(list(), null); } // nothing to list
});

test('the worked example is arithmetic with example numbers, and says so', () => {
  const s = site([idos()], [['sections/Revenue', 'Revenue']]), example = s.at('revenue').querySelector('.split'), result = () => text(example.querySelector('.split__result'));
  assert.equal(result(), 'You could claim 50 USDT'); // 25 of 500 shares of a 1,000 USDT deposit
  fireEvent.change(within(example).getByRole('slider', { name: /Example deposit/ }), { target: { value: '2000' } }); fireEvent.change(within(example).getByRole('slider', { name: /Shares you hold/ }), { target: { value: '1' } }); assert.equal(result(), 'You could claim 4 USDT');
  assert.match(text(example), /Example only\. Deposits aren’t scheduled or guaranteed, and your part shrinks as more shares are issued\./); assert.doesNotMatch(text(example), /IDOS/);
});

// ---------- Lowest price, questions and the way in ----------
test('the lowest order is the price times the minimum of what is open, and is not claimed without an open sale', () => {
  const parts = [['sections/Ownership', 'Ownership'], ['sections/Closing', 'Questions'], ['sections/Closing', 'Account']];
  const s = site([infra(), idos({ minBlocks: 4 })], parts), minimum = () => text([...s.at('ownership').querySelectorAll('tbody tr')].find(tr => text(tr.querySelector('th')) === 'Minimum ticket').querySelector('td'));
  assert.equal(minimum(), '100 USDT'); assert.match(text(s.at('questions')), /The lowest order open right now is 100 USDT\./); assert.match(text(s.at('account')), /Shares start at 100 USDT\./);
  s.refresh([idos({}, { phases: [phase({ status: 'PAUSED' })] })]); assert.equal(minimum(), '—'); assert.doesNotMatch(text(s.at('questions')) + text(s.at('account')), /lowest order|Shares start at/);
});

test('Buy shares always opens something that can be bought', () => {
  const closed = idos({ displayOrder: 1 }, { phases: [phase({ status: 'PAUSED' })] }), s = site([closed, infra({ displayOrder: 2 })], [['sections/Closing', 'Account']]);
  s.do(({ choose }) => choose(A)); // the product in hand is closed
  fireEvent.click(s.view.getByRole('button', { name: 'Buy shares' })); assert.equal(text(s.sheet().querySelector('.order__total')), '3,000 USDT'); assert.equal(s.shared.product.name, 'INFRA Global');
  s.refresh([closed]); assert.equal(s.view.queryByRole('button', { name: 'Buy shares' }), null); assert.equal(s.view.getByRole('link', { name: 'See the products' }).getAttribute('href'), '#explore');
});

test('the comparison and the questions work with the keyboard and without JavaScript', () => {
  const s = site([idos()], [['sections/Ownership', 'Ownership'], ['sections/Closing', 'Questions']]), table = s.view.getByRole('table');
  assert.equal(table.querySelectorAll('tbody tr').length, COMPARE.rows.length); assert.ok([...table.querySelectorAll('tbody th')].every(th => th.scope === 'row'));
  fireEvent.click(s.view.getByRole('radio', { name: 'Crypto token' })); assert.deepEqual([...table.querySelectorAll('thead th')].map(text), ['Question', 'Product share', 'Crypto token']);
  const questions = [...s.at('questions').querySelectorAll('details')]; assert.equal(questions.length, QUESTIONS.length); assert.ok(questions.every(q => q.name === 'faq' || q.getAttribute('name') === 'faq')); assert.ok(questions.every(q => q.querySelector('summary') && q.querySelector('p').textContent));
});

// ---------- Choosing shares and signing in ----------
test('the order adds up, and exactly this choice travels through sign-in to checkout', () => {
  const s = site([idos({ minBlocks: 2 }), infra()], []); s.do(({ open }) => open('invest', A)); const sheet = s.sheet(), form = sheet.querySelector('form');
  const next = () => form.elements.next.value;
  assert.equal(text(sheet.querySelector('.order__total')), '100 USDT'); assert.deepEqual(['Price per share', 'Your part of IDOS', 'Left in this phase', 'Minimum order'].map(name => fact(sheet, name)), ['25 USDT', '0.04%', '1,992 shares', '2 shares']);
  assert.equal(form.method, 'get'); assert.equal(form.getAttribute('action'), '/api/auth/reid/start'); assert.equal(next(), `/invest/products/${A}?shares=4&network=97#invest`);
  fireEvent.change(within(sheet).getByRole('textbox', { name: 'Shares of IDOS, from 2 to 1,992' }), { target: { value: '12' } }); fireEvent.click(within(sheet).getByRole('radio', { name: 'Ethereum Sepolia' }));
  assert.equal(text(sheet.querySelector('.order__total')), '300 USDT'); assert.equal(next(), `/invest/products/${A}?shares=12&network=11155111#invest`);
  assert.equal(within(sheet).getByRole('radio', { name: /TRON Nile/ }).disabled, true); assert.match(text(sheet), /TRON NileNot open right now/);
  fireEvent.click(within(sheet).getByRole('radio', { name: 'INFRA Global' })); assert.equal(next(), `/invest/products/${B}?shares=1&network=11155111#invest`);
});

test('a price with more than two decimals reads the same on every page, and the total is made of it', () => {
  const s = site([idos({}, { phases: [phase({ priceUsdtMicros: '12345000', available: '1992' })] })], PAGE);
  assert.equal(fact(s.at('explore'), 'One share'), '12.345 USDT'); assert.equal(fact(s.at('calculate'), 'Price per share'), '12.345 USDT');
  assert.match(text(s.at('account')), /Shares start at 12\.345 USDT\./); assert.match(text(s.at('top')), /costs 12\.345 USDT\./);
  s.do(({ setShares }) => setShares(3)); s.do(({ open }) => open('invest'));
  assert.equal(text(s.sheet().querySelector('.order__total')), '37.035 USDT'); assert.equal(fact(s.sheet(), 'Price per share'), '12.345 USDT');
  cleanup();
  assert.equal(fact(site([idos({}, { sold: '1999', available: '1', issuedOnChains: '1999', phases: [phase({ sold: '1999', available: '1' })] })], [['sections/Products', 'Products']]).at('explore'), 'On sale'), '1 share');
});

test('an order cannot be sent on once the sale has closed', () => {
  const s = site([idos()], []); s.do(({ open }) => open('invest', A)); s.refresh([idos({}, { phases: [phase({ status: 'PAUSED' })] })]); const sheet = s.sheet();
  assert.equal(within(sheet).getByRole('button', { name: 'Continue with reID' }).disabled, true); assert.match(text(sheet), /IDOS can’t be bought right now\. Its price or sale status has just changed\./); assert.equal(sheet.querySelector('.order'), null);
});

test('two pages that are both kept alive never share the network choice', () => {
  landing = { projects: [idos()], fetchedAt: now, loading: false, retry() {} };
  const view = render(el('div', null, el(SiteProvider, { key: 1 }), el(SiteProvider, { key: 2 }))), names = [...view.container.querySelectorAll('.networks')].map(group => new Set([...group.querySelectorAll('input')].map(input => input.name)));
  assert.deepEqual(names.map(set => set.size), [1, 1]); assert.notEqual([...names[0]][0], [...names[1]][0]);
});

test('the order names its risks, and promises neither a fee nor a way out', () => {
  const s = site([idos({}, { phases: [phase({ whitelist: true })] })], []); s.do(({ open }) => open('invest', A)); const words = text(s.sheet());
  assert.equal(fact(s.sheet(), 'Network fee'), 'Extra, in the network’s coin'); assert.match(words, /This phase is for approved investors\. You can check your access after you sign in\./);
  assert.match(words, /including loss of the amount invested\. The resale marketplace is coming soon, and reselling needs a willing buyer\. 8,000 of 10,000 shares are reserved and not for sale\./); assert.match(words, /No funds move until you approve\./);
});

test('phones follow the sign-in form to reID; a computer shows a code first, and only where that is switched on', () => {
  const calls = [], original = globalThis.fetch; globalThis.fetch = async (...args) => { calls.push(args); return new Response('{}', { status: 503 }); };
  /** Whether the form stayed on the page, and how many questions the tap itself asked. */
  const submit = signIn => { const s = site([idos()], [], { signIn }); s.do(({ open }) => open('connect')); const form = s.sheet().querySelector('form'); assert.equal(form.elements.next.value, '/invest/home'); calls.length = 0; const event = new window.Event('submit', { bubbles: true, cancelable: true }); act(() => { form.dispatchEvent(event); }); cleanup(); return [event.defaultPrevented, calls.length]; };
  try {
    assert.deepEqual(submit(undefined), [false, 0]);
    media.add('pointer: coarse'); assert.deepEqual(submit({ mobileConnect: true, linkOrigin: 'https://app.reidentity.net' }), [false, 0]);
    media.clear(); assert.deepEqual(submit({ mobileConnect: true, linkOrigin: 'https://app.reidentity.net' }), [true, 1]);
  } finally { globalThis.fetch = original; }
});

test('someone who is still signed in goes on as soon as they ask to sign in, and nobody is looked up before that', async () => {
  const original = globalThis.fetch, asked = [], went = [], setup = { mobileConnect: true, linkOrigin: 'https://app.reidentity.net' };
  let session = { authenticated: true, kind: 'investor', csrfToken: 'synthetic', user: { id: 'u1', walletAddress: `0x${'a'.repeat(40)}` } };
  const own = clientRenderer({ './LandingData': { useLanding: () => landing } }, {}, { window: new Proxy(window, { get: (target, key) => (key === 'location' ? { assign: to => went.push(to) } : typeof target[key] === 'function' && !/^[A-Z]/.test(key) ? target[key].bind(target) : target[key]) }) }, globals).load('src/components/site/SiteProvider.tsx');
  const visit = async (sheet, signIn) => {
    let shared; const Probe = () => { shared = own.useSite(); return null; };
    landing = { projects: [idos()], fetchedAt: now, loading: false, retry() {} };
    const view = render(el(own.SiteProvider, { signIn }, el(Probe))); assert.equal(asked.length, 0, 'the page itself asks nothing');
    await act(async () => { shared.open(sheet); await new Promise(done => setTimeout(done, 5)); });
    const button = text(view.container.querySelector('dialog[open] form button')); cleanup();
    return [asked.splice(0).join(), went.splice(0).join(), button];
  };
  globalThis.fetch = async path => { asked.push(String(path)); return Response.json(session); };
  try {
    assert.deepEqual(await visit('connect', setup), ['/api/platform/auth/session', '/invest/home', 'Opening your dashboard…']);
    assert.deepEqual(await visit('connect', undefined), ['', '', 'Continue with reID'], 'only where the platform keeps the session');
    assert.deepEqual(await visit('invest', setup), ['', '', 'Continue with reID'], 'choosing shares comes first');
    session = { authenticated: false, kind: null, csrfToken: 'synthetic', user: null };
    assert.deepEqual(await visit('connect', setup), ['/api/platform/auth/session', '', 'Continue with reID']);
    globalThis.fetch = async () => { throw new Error('offline'); }; assert.deepEqual((await visit('connect', setup)).slice(1), ['', 'Continue with reID']);
  } finally { globalThis.fetch = original; }
});

// ---------- What the page may claim ----------
test('no sentence on the page promises a return, a price rise or a quick way out', () => {
  const s = site([idos({ indicativeYieldBps: 1000, indicativeYieldMaxBps: 3000 }), infra()], PAGE); s.do(({ open }) => open('invest', A));
  const all = [visible(renderToStaticMarkup(el(SiteProvider, null, ...PAGE.map(([file, name], i) => el('div', { key: i }, part(file, name)))))), text(s.sheet()), JSON.stringify([SCENES, COMPARE, HOW, QUESTIONS])].join(' ');
  assert.doesNotMatch(all, /risk[- ]free|passive income|fixed (return|income)|guaranteed (profit|yield|income|return)s? of|get rich|double your|price will (rise|grow)|instant(ly)? sell|sell (at )?any ?time/i);
  for (const sentence of all.split(/(?<=[.?!"])\s+/)) {
    if (/guarantee/i.test(sentence)) assert.match(sentence, /\b(no|not|aren’t|isn’t|are returns)\b/i, sentence);
    if (/\d%? a year/.test(sentence)) assert.match(sentence, /indicative yield/i, sentence);
  }
  assert.match(QUESTIONS.find(({ q }) => q === 'Are returns guaranteed?').a, /^No\./);
});

test('the footer names the risk, the test networks and what INFRA cannot do yet', () => {
  const { Footer } = clientRenderer({ 'next/cache': { cacheLife() {} } }).load('src/components/site/Footer.tsx');
  const [, , ...rest] = Footer().props.children.props.children, words = JSON.stringify([Footer().props.children.props.children[1], ...rest]);
  assert.match(words, /including loss of the amount invested/); assert.match(words, /not a guaranteed return/); assert.match(words, /test networks/); assert.match(words, /INFRA network is coming soon/);
});

// ---------- Touch, size and motion in the styles ----------
const css = ['base', 'chrome', 'hero', 'sections'].map(name => readFileSync(new URL(`../src/styles/${name}.css`, import.meta.url), 'utf8')).join('\n');
const rule = selector => [...css.matchAll(new RegExp(`(?:^|\\n|[{},]) *${selector.replace(/[.*]/g, '\\$&')} *\\{([^}]*)\\}`, 'g'))].map(match => match[1]).join(';');

test('no text on the public pages and in the dashboard is smaller than 12 pixels', () => {
  const folder = new URL('../src/styles/', import.meta.url), files = readdirSync(folder, { recursive: true }).filter(name => name.endsWith('.css')); assert.ok(files.length > 14, files.join());
  const sizes = files.flatMap(name => [...readFileSync(new URL(name, folder), 'utf8').matchAll(/font(?:-size)?:\s*([^;}]+)/g)].map(match => [name, match[1]])).filter(([, value]) => /rem|px/.test(value));
  assert.ok(sizes.length > 160, `${sizes.length} sizes`);
  for (const [name, value] of sizes) { const smallest = Number(/([\d.]+)rem/.exec(value)?.[1] ?? 0) * 16 || Number.parseFloat(/([\d.]+)px/.exec(value)?.[1]); assert.ok(smallest >= 12, `${name}: ${value}`); }
});

test('controls are at least 44 pixels tall for a thumb', () => {
  for (const selector of ['.btn', '.btn--small', '.btn--text', '.chip', '.logo', '.back', '.networks label', '.faq summary', '.foot nav a', '.allocation button', '.segmented label span', '.hero__caption .btn'].filter(name => rule(name).includes('min-height')))
    for (const [, height] of rule(selector).matchAll(/min-height:\s*(\d+)px/g)) assert.ok(Number(height) >= 44, `${selector}: ${height}px`);
  for (const selector of ['.btn', '.chip', '.networks label', '.segmented label span', '.faq summary']) assert.match(rule(selector), /min-height:\s*\d+px/, selector);
  assert.match(rule('.dock nav a, .dock nav button'), /height: 60px/); assert.match(rule('.range input'), /height: 44px/);
  const close = [...rule('.cell').matchAll(/(?:width|height):\s*(\d+)px/g)].map(match => Number(match[1])); assert.ok(close.length >= 2 && close.every(size => size >= 44), `the close button of a sheet: ${close}`);
});

test('on a low screen a step of How it works is read to its end before the next one covers it', () => {
  const [, rem] = rule('.how li').match(/position: sticky; top: min\(0px, 100svh - ([\d.]+)rem\)/); // 634px is the tallest step, at 320 pixels wide
  assert.ok(Number(rem) * 16 >= 634, `${rem}rem`);
});

test('the page ends above the dock, also when that shows an offer', () => {
  const dashboard = readFileSync(new URL('../src/styles/invest/shell.css', import.meta.url), 'utf8');
  for (const [selector, media] of [[':root:has(.dock[data-offer]) .foot', '899px'], [':root:has(.dock--app[data-offer]) .iv-page', '1119px']])
    assert.ok(css.includes(`@media (max-width: ${media}) { ${selector} { --dock: calc(134px + max(12px, env(safe-area-inset-bottom))); } }`), selector);
  assert.match(rule('.dock nav a, .dock nav button'), /height: 60px/); // and 62 more for the offer, with 12 below
  assert.match(rule('.foot'), /var\(--dock\)/); assert.match(dashboard, /\.iv-page \{[^}]*var\(--dock\)/);
});

test('a finger on a picture still scrolls the page, and the head of a sheet can be pulled', () => {
  for (const selector of ['.hero__canvas', '.days', '.range input']) assert.match(rule(selector), /touch-action: pan-y/, selector);
  assert.match(rule('.sheet__head'), /touch-action: none/); assert.match(rule('.sheet__body'), /overscroll-behavior: contain/);
});

test('reduced motion switches off every transition and animation, and smooth scrolling', () => {
  const block = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
  assert.match(block, /scroll-behavior: auto/); assert.match(block, /\*, \*::before, \*::after \{[^}]*transition-duration: 0\.01ms !important; animation-duration: 0\.01ms !important/);
});
